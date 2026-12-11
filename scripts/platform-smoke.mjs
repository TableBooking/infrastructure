import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID, randomInt } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { loadConfig } from './config.mjs';
import { encode, managementClient } from './management.mjs';
import { checkPlatform } from './platform-check.mjs';
import { dockerPlatform } from './platform.mjs';
import { platformDirectory } from './platform-setup.mjs';

// This exercises the real services and their own JWTs; no synthetic domain events.
// Fixtures remain in the dedicated local integration databases for inspection.
async function smoke() {
  const { web: base, settings } = await checkPlatform();
  assert.ok(process.env.PLATFORM_PAYMENT_SMOKE === 'true' && settings.PAYMENT_ENABLED === 'true' && settings.PAYMENT_BANK_NAME === 'Sandbox',
    'Payment smoke requires explicit PLATFORM_PAYMENT_SMOKE=true and an isolated local setup with PAYMENT_ENABLED=true and PAYMENT_BANK_NAME=Sandbox; never use a live receiving account');
  const broker = loadConfig();
  const management = managementClient(broker);
  const queue = name => management(`queues/${encode(broker.vhost)}/${encode(name)}`);
  const downstream = ['tracking.lifecycle.q', 'notification.lifecycle.q'];
  const consumers = await Promise.all(downstream.map(queue));
  assert.ok(consumers.every(item => item.consumers > 0), 'Tracking and Notification must have active consumers');

  async function api(method, path, { token, body, headers = {}, status = 200 } = {}) {
    const response = await fetch(base + path, {
      method, signal: AbortSignal.timeout(10000),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    assert.ok((Array.isArray(status) ? status : [status]).includes(response.status), `${method} ${path}: expected ${status}, got ${response.status}`);
    return { data: await response.json(), headers: response.headers };
  }
  async function until(label, work) {
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const value = await work();
      if (value) return value;
      await setTimeout(750);
    }
    throw new Error(`Timed out: ${label}`);
  }
  const fixture = fullName => ({ email: `smoke-${randomUUID()}@restaurant.test`,
    password: randomBytes(24).toString('base64url'), fullName });
  const customer = fixture('Smoke Customer');
  const outsider = fixture('Smoke Other Customer');
  const staff = fixture('Smoke Staff');
  for (const user of [customer, outsider]) await api('POST', '/api/auth/register', { body: user, status: 201 });
  async function login(user, role) {
    const result = await api('POST', '/api/auth/login', { body: { email: user.email, password: user.password } });
    assert.equal(result.data.user.role, role, `Auth must issue the ${role} role`);
    assert.equal(typeof result.data.accessToken, 'string');
    return result;
  }
  const ownerSession = await login(customer, 'CUSTOMER');
  const owner = ownerSession.data.accessToken;
  const other = (await login(outsider, 'CUSTOMER')).data.accessToken;
  const manager = (await login({ email: settings.BOOTSTRAP_MANAGER_EMAIL, password: settings.BOOTSTRAP_MANAGER_PASSWORD }, 'MANAGER')).data.accessToken;
  await api('POST', '/api/users/staff', { token: manager, body: staff, status: 201 });
  const employee = (await login(staff, 'STAFF')).data.accessToken;

  await api('GET', '/api/bookings/mine', { status: 401 });
  await api('GET', '/api/operations/reservations', { token: owner, status: 403 });
  await api('POST', '/api/users/staff', { token: employee, body: fixture('Forbidden'), status: 403 });
  const day = new Date(Date.now() + randomInt(7, 45) * 86400000).toISOString().slice(0, 10);
  const payload = { slotId: `${day}-dinner`, partySize: 4, note: 'Local platform smoke' };
  const idempotency = { 'Idempotency-Key': randomUUID() };
  const created = await api('POST', '/api/bookings', { token: owner, body: payload, headers: idempotency, status: 202 });
  assert.equal(created.data.processingStatus, 'QUEUED');
  assert.ok(created.headers.get('x-request-id'), 'Gateway must provide a request ID');
  assert.equal(created.headers.get('x-correlation-id'), created.headers.get('x-request-id'), 'Booking must preserve the Gateway request ID');
  const bookingId = created.data.bookingId;
  const detailPath = `/api/bookings/${bookingId}`;
  const timelinePath = `/api/tracking/bookings/${bookingId}/timeline`;
  const notices = () => api('GET', '/api/notifications/mine?limit=100', { token: owner }).then(result => result.data.data);
  async function observed(state, version) {
    const timeline = await until(`Tracking ${state} v${version}`, async () => {
      const { data } = await api('GET', timelinePath, { token: owner, status: [200, 404] });
      return data.currentState === state && data.version === version && data;
    });
    assert.equal(timeline.gapDetected, false, 'Normal lifecycle must have no history gaps');
    assert.deepEqual(timeline.events.map(event => event.aggregateVersion), Array.from({ length: version }, (_, index) => index + 1));
    const notification = await until(`Notification and SMTP ${state}`, async () =>
      (await notices()).find(item => item.bookingId === bookingId && item.type === `BOOKING_${state}` && item.deliveryStatus === 'SENT'));
    const mailpit = `http://127.0.0.1:${settings.PLATFORM_MAILPIT_PORT}`;
    await until(`Mailpit message ${state}`, async () => {
      const response = await fetch(mailpit + '/api/v1/messages?limit=1000', { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      const mailbox = await response.json();
      return mailbox.messages.some(message => message.Subject === notification.title
        && message.To.some(recipient => recipient.Address === customer.email) && message.Snippet.includes(bookingId));
    });
    return timeline;
  }
  const replays = await Promise.all(Array.from({ length: 3 }, () =>
    api('POST', '/api/bookings', { token: owner, body: payload, headers: idempotency, status: 202 })));
  assert.ok(replays.every(result => result.data.bookingId === bookingId), 'Concurrent retries must keep one booking');
  await api('POST', '/api/bookings', { token: owner, body: { ...payload, partySize: 5 }, headers: idempotency, status: 409 });
  await api('GET', detailPath, { token: other, status: 404 });
  await api('POST', `${detailPath}/cancellation-requests`, { token: other, body: {}, status: 404 });
  async function projected(state, version) {
    return until(`Booking projection ${state} v${version}`, async () => {
      const { data } = await api('GET', detailPath, { token: owner });
      return data.state === state && data.version === version && data;
    });
  }
  await projected('REQUESTED', 1);
  await observed('REQUESTED', 1);
  await api('GET', timelinePath, { token: other, status: 404 });
  await api('GET', `/api/tracking/bookings/${bookingId}/status`, { token: other, status: 404 });
  const tables = (await api('GET', '/api/operations/tables', { token: employee })).data;
  assert.ok(tables.some(table => table.id === 'T02' && table.capacity >= payload.partySize), 'Seeded table T02 must exist');
  const confirmPath = `/api/operations/reservations/${bookingId}/confirm`;
  const confirmation = { expectedVersion: 1, tableId: 'T02' };
  assert.equal((await api('POST', confirmPath, { token: employee, body: confirmation, status: 409 })).data.code, 'DEPOSIT_REQUIRED');
  const depositPath = `/api/payments/bookings/${bookingId}/deposit`;
  await api('GET', depositPath, { token: other, status: 404 });
  const deposit = await until('Deposit and Operations acceptance', async () => {
    const result = await api('GET', depositPath, { token: owner, status: [200,404] });
    return result.data.qrDataUrl && result.data;
  });
  assert.equal(deposit.amountVnd, payload.partySize * Number(settings.DEPOSIT_PER_GUEST_VND));
  const transfer = { id: randomInt(1, 2147483647), gateway: 'Sandbox', accountNumber: deposit.accountNumber, transferType: 'in',
    transferAmount: deposit.amountVnd, content: deposit.transferContent, referenceCode: `SMOKE${randomUUID()}`,
    transactionDate: new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ') };
  const raw = JSON.stringify(transfer); const timestamp = String(Math.floor(Date.now()/1000));
  const callback = () => fetch(base+'/api/payments/webhooks/sepay', { method:'POST', signal:AbortSignal.timeout(10000),
    headers:{'content-type':'application/json','x-sepay-timestamp':timestamp,
      'x-sepay-signature':'sha256='+createHmac('sha256',settings.SEPAY_WEBHOOK_SECRET).update(timestamp+'.'+raw).digest('hex')},body:raw });
  for (let retry=0;retry<2;retry++) {
    const result=await callback(); assert.equal(result.status,201); assert.deepEqual(await result.json(),{success:true});
  }
  assert.equal((await api('GET',depositPath,{token:owner})).data.status,'PAID');
  const confirmed = await until('Paid deposit projected before confirmation', async () => {
    const result=await api('POST',confirmPath,{token:employee,body:confirmation,status:[200,409]});
    if(result.data.code==='DEPOSIT_REQUIRED')return undefined;
    assert.equal(result.data.state,'CONFIRMED'); return result;
  });
  assert.equal(confirmed.data.state, 'CONFIRMED');
  assert.equal((await projected('CONFIRMED', 2)).tableId, 'T02');
  await observed('CONFIRMED', 2);
  async function cancel(expected) {
    const receipt = await api('POST', `${detailPath}/cancellation-requests`, { token: owner,
      body: { reason: 'Local platform smoke' }, status: 202 });
    assert.equal(receipt.data.status, 'PENDING');
    return until(`Cancellation ${expected}`, async () => {
      const { data } = await api('GET', `/api/bookings/commands/${receipt.data.commandId}`, { token: owner });
      return data.status === expected && data;
    });
  }
  await cancel('ACCEPTED');
  await projected('CANCELLED', 3);
  const history = await observed('CANCELLED', 3);
  assert.deepEqual(history.events.map(event => event.state), ['REQUESTED', 'CONFIRMED', 'CANCELLED']);
  await cancel('REJECTED');
  await projected('CANCELLED', 3);
  const reservation = (await api('GET', `/api/operations/reservations/${bookingId}`, { token: employee })).data;
  assert.equal(reservation.state, 'CANCELLED');
  assert.equal(reservation.version, 3);
  const tracking = (await api('GET', `/api/tracking/bookings/${bookingId}/status`, { token: employee })).data;
  assert.equal(tracking.state, 'CANCELLED');
  assert.equal(tracking.version, 3);
  const mainNotices = (await notices()).filter(item => item.bookingId === bookingId);
  assert.equal(mainNotices.length, 3, 'Idempotent creation and cancellation rejection must not create extra lifecycle notices');
  await api('POST', `/api/notifications/${mainNotices[0].id}/read`, { token: other, status: 404 });
  await api('POST', `/api/notifications/${mainNotices[0].id}/read`, { token: owner });
  assert.equal((await api('GET', '/api/notifications/unread-count', { token: owner })).data.unreadCount, 2);
  await api('POST', '/api/notifications/read-all', { token: owner });
  assert.equal((await api('GET', '/api/notifications/unread-count', { token: owner })).data.unreadCount, 0);
  assert.deepEqual((await api('GET', '/api/notifications/preferences', { token: owner })).data, { emailEnabled: true, inAppEnabled: true });
  await api('PATCH', '/api/notifications/preferences', { token: owner, body: { emailEnabled: false, inAppEnabled: true } });
  const silent = (await api('POST', '/api/bookings', { token: owner, body: { ...payload, partySize: 2 },
    headers: { 'Idempotency-Key': randomUUID() }, status: 202 })).data.bookingId;
  await until('Email preference snapshot', async () =>
    (await notices()).some(item => item.bookingId === silent && item.deliveryStatus === 'SKIPPED'));
  await api('PATCH', '/api/notifications/preferences', { token: owner, body: { emailEnabled: false, inAppEnabled: false } });
  await api('POST', `/api/bookings/${silent}/cancellation-requests`, { token: owner, body: { reason: 'Preference smoke' }, status: 202 });
  await until('Tracking remains active when notifications are disabled', async () => {
    const { data } = await api('GET', `/api/tracking/bookings/${silent}/timeline`, { token: owner, status: [200, 404] });
    return data.currentState === 'CANCELLED' && data.version === 2;
  });
  const snapshots = await until('Notification persists the disabled in-app snapshot', async () => {
    const preferenceCheck = dockerPlatform(['exec', '-T', 'notification', 'node', '--input-type=module', '-e',
    "import pg from 'pg';import{readFileSync}from'node:fs';const c=new pg.Client({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:true,ca:readFileSync(process.env.DB_SSL_CA_PATH,'utf8')}});await c.connect();const r=await c.query('SELECT email_enabled,in_app_enabled,delivery_status,skip_reason FROM notification.notification_jobs WHERE booking_id=$1 ORDER BY aggregate_version',[process.argv[1]]);console.log(JSON.stringify(r.rows));await c.end();", silent],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const rows = JSON.parse(preferenceCheck.stdout.trim());
    return rows.length === 2 && rows;
  });
  assert.equal(snapshots.length, 2, 'Both preference snapshots must be persisted');
  assert.ok(snapshots.every(row => row.email_enabled === false && row.delivery_status === 'SKIPPED' && row.skip_reason === 'EMAIL_DISABLED'));
  assert.deepEqual(snapshots.map(row => row.in_app_enabled), [true, false]);
  assert.equal((await notices()).filter(item => item.bookingId === silent).length, 1, 'Disabled in-app events must stay hidden');
  await api('PATCH', '/api/notifications/preferences', { token: owner, body: { emailEnabled: true, inAppEnabled: true } });

  const cookie = ownerSession.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'Auth refresh cookie must survive the Gateway proxy');
  const refreshed = await api('POST', '/api/auth/refresh', { headers: { Cookie: cookie, Origin: base } });
  assert.equal(refreshed.data.user.role, 'CUSTOMER');
  const rotated = refreshed.headers.get('set-cookie')?.split(';')[0];
  assert.ok(rotated && rotated !== cookie, 'Refresh must rotate the cookie');
  await api('POST', '/api/auth/logout', { headers: { Cookie: rotated, Origin: base } });

  const connections = await management('connections');
  for (const role of ['booking', 'operations', 'tracking', 'notification', 'payment']) assert.ok(connections.some(item =>
    item.user === broker.users[role].username && item.vhost === broker.vhost), `${role} must use its dedicated broker account`);
  const tls = dockerPlatform(['exec', '-T', 'operations', 'node', 'dist/database/cli.js', 'check'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const database = JSON.parse(tls.stdout.trim());
  assert.equal(database.clientTls, true, 'Operations database transport must use TLS');
  assert.equal(database.certificateVerified, true, 'Operations must verify the database certificate');
  for (const role of ['booking', 'payment']) {
    const result = dockerPlatform(['exec', '-T', role, 'node', '-e',
      "const{Client}=require('pg');const{databaseConnection}=require('./dist/database/connection');const c=new Client({connectionString:databaseConnection().url});c.connect().then(()=>c.query('SELECT current_schema() AS schema')).then(r=>console.log(JSON.stringify({...r.rows[0],tls:c.connection.stream.encrypted===true,verified:c.connection.stream.authorized===true}))).catch(()=>{console.error('Database connection check failed');process.exitCode=1}).finally(()=>c.end());"],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const database = JSON.parse(result.stdout.trim());
    const runtime = parseEnv(await readFile(join(platformDirectory, `${role}.env`), 'utf8'));
    assert.equal(database.schema, runtime.DB_SCHEMA || 'public');
    if (runtime.DB_SCHEMA) assert.ok(database.tls && database.verified, `${role} must verify Supabase TLS`);
  }
  if (!settings.BOOKING_DATABASE_URL) {
    const isolation = dockerPlatform(['exec', '-T', 'booking', 'node', '-e',
      "const {Client}=require('pg');const u=new URL(process.env.DATABASE_URL);u.pathname='/auth_db';const c=new Client({connectionString:u.href});c.connect().then(()=>{process.exitCode=1}).catch(e=>{if(e.code!=='42501')process.exitCode=1}).finally(()=>c.end());"],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(isolation.status, 0, 'Booking database credentials must not access Auth database');
  }
  for (const role of ['tracking', 'notification']) {
    const result = dockerPlatform(['exec', '-T', role, 'node', '--input-type=module', '-e',
      "import pg from'pg';import{readFileSync}from'node:fs';const role=process.argv[1];const c=new pg.Client({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:true,ca:readFileSync(process.env.DB_SSL_CA_PATH,'utf8')}});await c.connect();const{rows:[r]}=await c.query(\"SELECT current_user AS name,has_database_privilege(current_user,'auth_db','CONNECT') AS foreign_database,has_table_privilege(current_user,$1,'INSERT') AS migration_write\",[role+'.schema_migrations']);const s=c.connection.stream;console.log(JSON.stringify({...r,tls:s.encrypted===true,verified:s.authorized===true,migratorCredentials:!!process.env.MIGRATION_DATABASE_URL}));await c.end();", role],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const access = JSON.parse(result.stdout.trim());
    assert.equal(access.name, `${role}_app`);
    assert.equal(access.foreign_database, false);
    assert.equal(access.migration_write, false);
    assert.equal(access.migratorCredentials, false);
    assert.ok(access.tls && access.verified, `${role} must verify PostgreSQL TLS`);
  }
  console.log(`Platform smoke passed: all seven services, real Auth/cookie proxy, RBAC/ownership, idempotency, REQUESTED -> CONFIRMED -> CANCELLED, ordered Tracking timeline, in-app read/read-all, preference snapshots, three actual Mailpit emails, dedicated AMQP accounts, verified TLS and isolated runtime/migrator database access. Booking ${bookingId}.`);
}

smoke().catch(error => {
  // Do not print response payloads, user credentials, tokens or connection URLs.
  console.error(`Platform smoke failed: ${error.message}`); process.exitCode = 1;
});
