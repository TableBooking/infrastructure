import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { databaseRoles } from '../scripts/supabase.mjs';
import { fillSettings, preparePlatform } from '../scripts/platform-setup.mjs';

test('the standalone deploy bundle validates the same Supabase settings as source', async () => {
  const moduleSource = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(await moduleSource('../deploy/manager/supabase.mjs'), await moduleSource('../scripts/supabase.mjs'));
});

test('platform setup keeps original settings, comments and CRLF on repeated builds', () => {
  const original = "# custom\r\nDATABASE_URL='postgresql://test:p%40ss@host/db'\r\nSEPAY_WEBHOOK_SECRET=  # generated\r\n";
  const settings = { ...parseEnv(original), SEPAY_WEBHOOK_SECRET: 'preserved-secret', PLATFORM_WEB_PORT: '5174' };
  const filled = fillSettings(original, settings);
  assert.equal(filled, original.replace('=  #', "='preserved-secret'  #") + "PLATFORM_WEB_PORT='5174'\r\n");
  assert.equal(fillSettings(filled, settings), filled);
});

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'manager-supabase-'));
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('manager-supabase-'));
    await rm(directory, { recursive: true, force: true });
  });
  for (const name of ['configure-supabase.mjs', 'compose.yaml', 'supabase.mjs']) {
    await copyFile(new URL(`../deploy/manager/${name}`, import.meta.url), join(directory, name));
  }
  const settings = {};
  const runtime = join(directory, 'runtime/platform');
  await mkdir(runtime, { recursive: true });
  for (const [index, role] of databaseRoles.entries()) {
    settings[`${role.toUpperCase()}_DATABASE_URL`] = `postgresql://${role}.project:test-password@aws-0-region.pooler.supabase.com:5432/postgres`;
    await writeFile(join(runtime, `${role}.env`), `PORT=${3001 + index}\nDATABASE_URL=postgresql://old:secret@postgres/old\nRABBITMQ_URL=amqp://existing-broker\n`);
    if (['tracking', 'notification'].includes(role)) settings[`${role.toUpperCase()}_MIGRATION_DATABASE_URL`] = settings[`${role.toUpperCase()}_DATABASE_URL`].replace(`${role}.project:`, `${role}_migrator.project:`);
  }
  await writeFile(join(runtime, 'gateway.env'), 'BOOKING_SERVICE_URL=http://booking:3004\nTRACKING_SERVICE_URL=http://tracking:3004\n');
  await writeFile(join(directory, 'settings.env'), Object.entries(settings).map(([k, v]) => `${k}=${v}`).join('\n'));
  const run = action => spawnSync(process.execPath, [join(directory, 'configure-supabase.mjs'), action], { encoding: 'utf8', windowsHide: true });
  return { directory, runtime, settings, run };
}

test('manager configuration replaces every local database and preserves broker settings', async t => {
  const { directory, runtime, run } = await fixture(t);
  const validation = run('validate');
  assert.equal(validation.status, 0, validation.stderr);
  const result = run('apply');
  assert.equal(result.status, 0, result.stderr);
  for (const role of databaseRoles) {
    const env = parseEnv(await readFile(join(runtime, `${role}.env`), 'utf8'));
    assert.ok(new URL(env.DATABASE_URL).hostname.endsWith('.supabase.com'));
    assert.equal(env.RABBITMQ_URL, 'amqp://existing-broker');
    assert.equal(env.MIGRATION_DATABASE_URL, undefined);
    assert.match(await readFile(join(runtime, `${role}-ca.pem`), 'utf8'), /BEGIN CERTIFICATE/);
    if (['tracking', 'notification'].includes(role)) {
      const migration = parseEnv(await readFile(join(runtime, `${role}-migrate.env`), 'utf8'));
      assert.ok(new URL(migration.MIGRATION_DATABASE_URL).username.includes('migrator'));
      assert.equal(migration.DATABASE_URL, undefined);
    }
  }
  const booking = parseEnv(await readFile(join(runtime, 'booking.env'), 'utf8'));
  const tracking = parseEnv(await readFile(join(runtime, 'tracking.env'), 'utf8'));
  assert.equal(booking.PORT, '3002');
  assert.equal(tracking.PORT, '3004');
  const gateway = parseEnv(await readFile(join(runtime, 'gateway.env'), 'utf8'));
  assert.equal(gateway.BOOKING_SERVICE_URL, 'http://booking:3002');
});

test('manager applies only payment settings to Payment and uses the Gateway DNS route', async t => {
  const { directory, runtime, run } = await fixture(t);
  const path = join(directory, 'settings.env');
  const original = await readFile(path, 'utf8');
  const payment = ['PAYMENT_ENABLED=true', 'PAYMENT_BANK_BIN=970422', 'PAYMENT_BANK_NAME=Sandbox',
    'PAYMENT_ACCOUNT_NUMBER=000000000', 'PAYMENT_ACCOUNT_NAME=Test User',
    'DEPOSIT_PER_GUEST_VND=10000', 'DEPOSIT_TTL_MINUTES=10'].join('\n');
  const secret = 'test-only-'.repeat(4);
  await writeFile(path, original + '\n' + payment + '\nSEPAY_WEBHOOK_SECRET=' + secret);
  const result = run('apply');
  assert.equal(result.status, 0, result.stderr);
  const env = parseEnv(await readFile(join(runtime, 'payment.env'), 'utf8'));
  for (const [key, value] of Object.entries(parseEnv(payment))) assert.equal(env[key], value);
  assert.equal(env.SEPAY_WEBHOOK_SECRET, secret);
  assert.equal(env.AUTH_DATABASE_URL, undefined);
  const gateway = parseEnv(await readFile(join(runtime, 'gateway.env'), 'utf8'));
  assert.equal(gateway.PAYMENT_SERVICE_URL, 'http://payment:3006');
  assert.equal(gateway.SEPAY_WEBHOOK_SECRET, undefined);
  await writeFile(path, original + '\n' + payment + '\nSEPAY_WEBHOOK_SECRET=short');
  for (const action of ['validate', 'apply']) {
    const check = run(action);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /SEPAY_WEBHOOK_SECRET/);
    assert.doesNotMatch(check.stderr, /short/);
  }
  assert.equal(parseEnv(await readFile(join(runtime, 'payment.env'), 'utf8')).SEPAY_WEBHOOK_SECRET, secret);
});

test('repeated setup preserves custom services, image pins and private settings', async t => {
  const { directory, run } = await fixture(t);
  const composePath = join(directory, 'compose.yaml');
  const settingsPath = join(directory, 'settings.env');
  const settings = await readFile(settingsPath, 'utf8');
  const compose = await readFile(composePath, 'utf8');
  assert.doesNotMatch(compose, /^  postgres(?:-databases)?:|platform_postgres_data|generated\/platform/m);
  const custom = compose.replace(/^services:\r?\n/m, 'services:\n  reviews:\n    image: example/reviews:2\n    networks: [backend]\n');
  assert.notEqual(custom, compose);
  await writeFile(composePath, custom);
  for (let i = 0; i < 2; i++) {
    const result = run('apply');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(composePath, 'utf8'), custom);
    assert.equal(await readFile(settingsPath, 'utf8'), settings);
  }
});

test('missing Auth stops manager and source setup before replacing any runtime files', async t => {
  const { directory, runtime, settings, run } = await fixture(t);
  delete settings.AUTH_DATABASE_URL;
  await writeFile(join(directory, 'settings.env'), Object.entries(settings).map(([k, v]) => `${k}=${v}`).join('\n'));
  const before = await readFile(join(runtime, 'tracking.env'), 'utf8');
  const result = run('apply');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AUTH_DATABASE_URL/);
  assert.equal(await readFile(join(runtime, 'tracking.env'), 'utf8'), before);
  await assert.rejects(preparePlatform({ environmentDirectory: directory }), /AUTH_DATABASE_URL/);
  assert.equal(await readFile(join(runtime, 'tracking.env'), 'utf8'), before);
  await assert.rejects(preparePlatform({ localDatabases: true }), /separate environment directory/);
});
