import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { parseEnv } from 'node:util';

// Runs only against the separate, disposable local payment test stack.
const config = JSON.parse(await readFile('generated/payment-e2e/test.env', 'utf8'));
assert.equal(process.env.PAYMENT_E2E_CONFIRM, 'local-sandbox');
assert.equal(config.project, 'restaurant-payment-e2e');
const settings = parseEnv(await readFile('generated/payment-e2e/platform/settings.env', 'utf8'));
const base = `http://127.0.0.1:${config.webPort}`;
const report = { startedAt: new Date().toISOString(), scope: 'Real HTTP services, PostgreSQL, RabbitMQ and SMTP; simulated signed bank callbacks', scenarios: [] };
let currentScenario = '';

async function scenario(name, work) {
  currentScenario = name;
  const evidence = await work();
  report.scenarios.push({ name, result: 'passed', ...(evidence ? { evidence } : {}) });
  console.log(`PASS ${name}`);
}
async function api(method, path, token, body, statuses = [200], extraHeaders = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(10000),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  assert.ok(statuses.includes(response.status), `${method} ${path}: HTTP ${response.status}, code ${value.code ?? 'none'}`);
  return { status: response.status, body: value };
}
async function until(name, work, timeout = 35000) {
  const end = Date.now() + timeout;
  do {
    const result = await work();
    if (result) return result;
    await setTimeout(350);
  } while (Date.now() < end);
  throw new Error(`Timed out: ${name}`);
}
function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, `Docker ${args[0]} failed`);
  return result.stdout.trim();
}
function paymentSql(sql, values = []) {
  const code = "const{Client}=require('pg');const c=new Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query(process.argv[1],JSON.parse(process.argv[2]))).then(r=>console.log(JSON.stringify(r.rows))).catch(e=>{console.error(e.code);process.exitCode=1}).finally(()=>c.end());";
  return JSON.parse(docker(['exec', `${config.project}-payment-1`, 'node', '-e', code, sql, JSON.stringify(values)]));
}
let owner, other, employee, ownerUser, booking, tableId;
const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const slotId = `${day}-dinner`;
async function login(user) {
  const result = await api('POST', '/api/auth/login', null, { email: user.email, password: user.password });
  return result.body;
}
async function newCustomer() {
  const user = { email: `payment-${randomUUID()}@restaurant.test`, password: randomBytes(24).toString('base64url'), fullName: 'Payment Flow Test' };
  await api('POST', '/api/auth/register', null, user, [201]);
  return { ...user, ...await login(user) };
}
const detail = id => api('GET', `/api/bookings/${id}`, owner).then(r => r.body);
const deposit = id => api('GET', `/api/payments/bookings/${id}/deposit`, owner, undefined, [200, 404]).then(r => r.status === 200 ? r.body : null);
async function createBooking(partySize = 4, key = randomUUID()) {
  const body = { slotId, partySize, note: 'Isolated payment E2E' };
  const receipt = (await api('POST', '/api/bookings', owner, body, [202], { 'idempotency-key': key })).body;
  await until('REQUESTED booking', async () => (await detail(receipt.bookingId)).state === 'REQUESTED');
  const payment = await until('VietQR and accepted slot', async () => {
    const row = await deposit(receipt.bookingId);
    return row?.qrDataUrl && row;
  });
  assert.equal(payment.bankName, 'Sandbox');
  assert.equal(payment.amountVnd, partySize * 50000);
  assert.match(payment.qrDataUrl, /^data:image\/png;base64,/);
  return { id: receipt.bookingId, payment, key, body };
}
function transfer(payment, changes = {}) {
  return { id: randomInt(1, 2147483647), gateway: 'Sandbox', accountNumber: payment.accountNumber,
    transferType: 'in', transferAmount: payment.amountVnd, content: payment.transferContent, referenceCode: `TEST${randomUUID()}`,
    transactionDate: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' '), ...changes };
}
async function callback(value, validSignature = true) {
  const raw = JSON.stringify(value); const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', config.secret).update(timestamp + '.' + raw).digest('hex');
  const response = await fetch(base + '/api/payments/webhooks/sepay', { method: 'POST', body: raw, signal: AbortSignal.timeout(10000),
    headers: { 'content-type': 'application/json', 'x-sepay-timestamp': timestamp,
      'x-sepay-signature': 'sha256=' + (validSignature ? signature : '0'.repeat(64)) } });
  assert.equal(response.status, validSignature ? 201 : 401, 'Bank callback response');
  if (validSignature) assert.deepEqual(await response.json(), { success: true });
}
async function blocked(id) {
  const response = await api('POST', `/api/operations/reservations/${id}/confirm`, employee,
    { expectedVersion: 1, tableId }, [409]);
  assert.equal(response.body.code, 'DEPOSIT_REQUIRED');
}
async function confirm(id) {
  await until('PAID projected to Operations', async () => {
    const result = await api('POST', `/api/operations/reservations/${id}/confirm`, employee, { expectedVersion: 1, tableId }, [200, 409]);
    if (result.body.code === 'DEPOSIT_REQUIRED') return false;
    assert.equal(result.body.state, 'CONFIRMED'); return true;
  });
  return until('CONFIRMED projected to Booking', async () => {
    const row = await detail(id); return row.state === 'CONFIRMED' && row;
  });
}
async function cancel(id) {
  const receipt = (await api('POST', `/api/bookings/${id}/cancellation-requests`, owner, { reason: 'Payment test cancellation' }, [202])).body;
  await until('Cancellation accepted', async () => (await api('GET', `/api/bookings/commands/${receipt.commandId}`, owner)).body.status === 'ACCEPTED');
  await until('Cancellation projected', async () => (await detail(id)).state === 'CANCELLED');
}

try {
  await scenario('Real Auth, policy and staff permissions', async () => {
    const policy = (await api('GET', '/api/payments/policy')).body;
    assert.equal(policy.enabled, true); assert.equal(policy.perGuestVnd, 50000);
    ownerUser = await newCustomer(); owner = ownerUser.accessToken; other = (await newCustomer()).accessToken;
    const manager = (await login({ email: settings.BOOTSTRAP_MANAGER_EMAIL, password: settings.BOOTSTRAP_MANAGER_PASSWORD })).accessToken;
    const staff = { email: `payment-staff-${randomUUID()}@restaurant.test`, password: randomBytes(24).toString('base64url'), fullName: 'Payment Test Staff' };
    await api('POST', '/api/users/staff', manager, staff, [201]); employee = (await login(staff)).accessToken;
    await api('GET', '/api/payments/reviews', owner, undefined, [403]);
    const availability = (await api('GET', `/api/availability?date=${day}&slotCode=dinner&partySize=4`)).body;
    tableId = availability.tables.find(t => t.available && t.active && t.capacity >= 4)?.id;
    assert.ok(tableId, 'A suitable unallocated table must be available');
  });
  await scenario('Booking, exact deposit QR, idempotency and ownership', async () => {
    booking = await createBooking();
    const repeats = await Promise.all(Array.from({ length: 3 }, () => api('POST', '/api/bookings', owner, booking.body, [202], { 'idempotency-key': booking.key })));
    assert.ok(repeats.every(r => r.body.bookingId === booking.id));
    await api('POST', '/api/bookings', owner, { ...booking.body, partySize: 5 }, [409], { 'idempotency-key': booking.key });
    await api('GET', `/api/payments/bookings/${booking.id}/deposit`, other, undefined, [404]);
    await blocked(booking.id);
    await writeFile('generated/payment-e2e/browser-session.json', JSON.stringify({ user: ownerUser.user, token: owner, bookingId: booking.id }), { mode: 0o600 });
  });
  await scenario('Forged callback cannot acknowledge a deposit', async () => {
    await callback(transfer(booking.payment), false); assert.equal((await deposit(booking.id)).status, 'PENDING');
  });
  await scenario('Concurrent replay credits exactly once', async () => {
    const value = transfer(booking.payment);
    await Promise.all(Array.from({ length: 3 }, () => callback(value)));
    await callback({ ...value, id: randomInt(1, 2147483647) });
    const row = await deposit(booking.id); assert.equal(row.status, 'PAID'); assert.equal(row.version, 2); assert.equal(row.qrDataUrl, null);
    const [count] = paymentSql('SELECT count(*)::int AS count FROM bank_transactions WHERE booking_id=$1', [booking.id]); assert.equal(count.count, 1);
  });
  await scenario('Paid confirmation, table allocation, tracking and notifications', async () => {
    const confirmed = await confirm(booking.id); assert.equal(confirmed.tableId, tableId);
    await until('Tracking confirmed', async () => (await api('GET', `/api/tracking/bookings/${booking.id}/status`, owner, undefined, [200, 404])).body.state === 'CONFIRMED');
    await until('SMTP notification sent', async () => (await api('GET', '/api/notifications/mine?limit=100', owner)).body.data
      .some(n => n.bookingId === booking.id && n.type === 'BOOKING_CONFIRMED' && n.deliveryStatus === 'SENT'));
  });
  await scenario('Paid cancellation requires refund and releases the table', async () => {
    await cancel(booking.id);
    await until('Refund review recorded', async () => (await deposit(booking.id)).resolution === 'REFUND_REQUIRED');
    const review = (await api('GET', '/api/payments/reviews?limit=100', employee)).body;
    assert.ok(review.data.deposits.some(d => d.bookingId === booking.id && d.resolution === 'REFUND_REQUIRED'));
    await callback(transfer(booking.payment)); assert.equal((await deposit(booking.id)).resolution, 'REFUND_REQUIRED');
  });
  await scenario('Notification crash does not block bookings, payment, confirmation or tracking; backlog recovers', async () => {
    const notification = `${config.project}-notification-1`;
    const broker = `${config.project}-rabbitmq-1`;
    const brokerEnv = parseEnv(await readFile('.env', 'utf8'));
    const vhost = brokerEnv.RABBITMQ_VHOST || 'restaurant';
    const originalPolicy = JSON.parse(docker(['inspect', '--format', '{{json .HostConfig.RestartPolicy}}', notification]));
    const queueState = () => {
      const output = docker(['exec', broker, 'rabbitmqctl', 'list_queues', '-p', vhost, 'name', 'messages_ready', 'consumers', '--formatter', 'json']);
      const queues = JSON.parse(output.slice(output.indexOf('[')));
      const queue = queues.find(q => q.name === 'notification.lifecycle.q');
      assert.ok(queue, 'Notification queue must exist independently of its process');
      return queue;
    };
    let row, duringOutage;
    // Only the isolated stack is affected. Disable auto-restart to hold a real SIGKILL outage.
    docker(['update', '--restart=no', notification]);
    try {
      docker(['kill', '--signal=SIGKILL', notification]);
      assert.equal(docker(['inspect', '--format', '{{.State.Running}}', notification]), 'false');
      await until('Notification consumer disconnected', async () => queueState().consumers === 0);
      const before = queueState().messages_ready;
      row = await createBooking();
      await callback(transfer(row.payment));
      assert.equal((await deposit(row.id)).status, 'PAID');
      const confirmed = await confirm(row.id);
      assert.equal(confirmed.state, 'CONFIRMED');
      await until('Tracking keeps working during Notification outage', async () =>
        (await api('GET', `/api/tracking/bookings/${row.id}/status`, owner, undefined, [200, 404])).body.state === 'CONFIRMED');
      duringOutage = await until('Notification durable queue retains new events', async () => {
        const queue = queueState(); return queue.consumers === 0 && queue.messages_ready >= before + 2 && queue;
      });
      assert.equal(docker(['inspect', '--format', '{{.State.Running}}', notification]), 'false');
    } finally {
      docker(['start', notification]);
      const policy = originalPolicy.Name === 'on-failure' && originalPolicy.MaximumRetryCount
        ? `on-failure:${originalPolicy.MaximumRetryCount}` : originalPolicy.Name || 'no';
      docker(['update', `--restart=${policy}`, notification]);
    }
    const received = await until('Notification catches up and sends confirmation after restart', async () => {
      let response;
      try { response = await api('GET', '/api/notifications/mine?limit=100', owner, undefined, [200, 502, 503]); }
      catch { return false; }
      if (response.status !== 200) return false;
      const notifications = response.body.data.filter(n => n.bookingId === row.id);
      return notifications.some(n => n.type === 'BOOKING_CONFIRMED' && n.deliveryStatus === 'SENT') && notifications;
    }, 60000);
    for (const type of ['BOOKING_REQUESTED', 'BOOKING_CONFIRMED']) {
      assert.equal(received.filter(n => n.type === type).length, 1, `One persisted ${type} notification`);
    }
    await until('Notification queue is drained', async () => {
      const queue = queueState(); return queue.messages_ready === 0 && queue.consumers === 1;
    });
    const recovered = queueState();
    await cancel(row.id);
    return { fault: 'SIGKILL with auto-restart temporarily disabled', bookingId: row.id,
      duringOutage: { notificationRunning: false, booking: 'CONFIRMED', payment: 'PAID', tracking: 'CONFIRMED', queue: duringOutage },
      afterRestart: { queue: recovered, requestedNotifications: 1, confirmedNotifications: 1, confirmationEmail: 'SENT' } };
  });
  await scenario('Underpayment and multiple transfers never silently confirm', async () => {
    const row = await createBooking(); await callback(transfer(row.payment, { transferAmount: 100000 }));
    let payment = await deposit(row.id); assert.equal(payment.status, 'PENDING'); assert.equal(payment.resolution, 'REVIEW_REQUIRED'); assert.equal(payment.qrDataUrl, null);
    await callback(transfer(row.payment)); await blocked(row.id); assert.equal((await deposit(row.id)).status, 'PENDING');
    await cancel(row.id);
    await until('Partial-payment refund review', async () => (await deposit(row.id)).resolution === 'REFUND_REQUIRED');
  });
  await scenario('Overpayment, wrong account and outgoing transaction stay unconfirmed', async () => {
    const overpaid = await createBooking(); await callback(transfer(overpaid.payment, { transferAmount: 250000 }));
    assert.equal((await deposit(overpaid.id)).resolution, 'REVIEW_REQUIRED'); await blocked(overpaid.id); await cancel(overpaid.id);
    const wrong = await createBooking(); await callback(transfer(wrong.payment, { accountNumber: '999999999' }));
    await callback(transfer(wrong.payment, { transferType: 'out' }));
    const payment = await deposit(wrong.id); assert.equal(payment.status, 'PENDING'); assert.equal(payment.resolution, 'NONE'); await blocked(wrong.id); await cancel(wrong.id);
  });
  await scenario('Expiry rejects the reservation; late money cannot reopen it', async () => {
    const row = await createBooking();
    // Advance only this disposable booking's deadline; workers and messaging remain real.
    paymentSql("UPDATE deposits SET created_at=now()-interval '20 minutes',expires_at=now()-interval '1 second' WHERE booking_id=$1 RETURNING booking_id", [row.id]);
    await until('Expired reservation rejected', async () => (await detail(row.id)).state === 'REJECTED');
    assert.equal((await deposit(row.id)).status, 'EXPIRED'); await callback(transfer(row.payment));
    assert.equal((await deposit(row.id)).resolution, 'REFUND_REQUIRED'); assert.equal((await detail(row.id)).state, 'REJECTED');
  });
  await scenario('Broker outage preserves the payment and outbox; recovery permits confirmation', async () => {
    const row = await createBooking(); const broker = `${config.project}-rabbitmq-1`;
    docker(['stop', broker]);
    try {
      await callback(transfer(row.payment)); assert.equal((await deposit(row.id)).status, 'PAID'); await blocked(row.id);
      const [outbox] = paymentSql('SELECT count(*)::int AS count FROM outbox_events WHERE aggregate_id=$1 AND published_at IS NULL', [row.id]);
      assert.ok(outbox.count > 0);
    } finally { docker(['start', broker]); }
    await confirm(row.id); await cancel(row.id);
  });
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.scenarios.push({ name: currentScenario, result: 'failed', error: error.message });
  console.error(`FAIL ${currentScenario}: ${error.message}`); process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await mkdir('reports', { recursive: true });
  await writeFile('reports/payment-flow-test.json', JSON.stringify(report, null, 2) + '\n');
}
