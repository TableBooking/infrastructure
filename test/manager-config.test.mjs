import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { databaseRoles } from '../scripts/supabase.mjs';
import { preparePlatform } from '../scripts/platform-setup.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'manager-supabase-'));
  t.after(async () => {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith('manager-supabase-'));
    await rm(directory, { recursive: true, force: true });
  });
  for (const name of ['configure-supabase.mjs', 'compose.supabase.yaml']) {
    await copyFile(new URL(`../deploy/manager/${name}`, import.meta.url), join(directory, name));
  }
  await copyFile(new URL('../scripts/supabase.mjs', import.meta.url), join(directory, 'supabase.mjs'));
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
  const compose = JSON.parse(await readFile(join(directory, 'compose.yaml'), 'utf8'));
  assert.equal(compose.services.postgres, undefined);
  assert.equal(compose.services['postgres-databases'], undefined);
  assert.equal(compose.volumes.platform_postgres_data, undefined);
  for (const service of Object.values(compose.services)) {
    assert.equal(service.depends_on?.postgres, undefined);
    assert.equal(service.depends_on?.['postgres-databases'], undefined);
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
