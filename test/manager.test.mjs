import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { validateManagerSettings } from '../scripts/manager-setup.mjs';
import { serviceDatabaseEnvironment } from '../scripts/platform-setup.mjs';
import { databaseRoles } from '../scripts/supabase.mjs';

const uri = 'postgresql://postgres.project:encoded%40password@aws-0-region.pooler.supabase.com:5432/postgres';
test('manager requires all six Supabase URLs and separate observer migration URLs', () => {
  const settings = Object.fromEntries(databaseRoles.map(role => [`${role.toUpperCase()}_DATABASE_URL`, uri]));
  for (const role of ['TRACKING', 'NOTIFICATION']) settings[`${role}_MIGRATION_DATABASE_URL`] = uri.replace('postgres.project:', `${role.toLowerCase()}_migrator.project:`);
  assert.doesNotThrow(() => validateManagerSettings(settings));
  for (const role of databaseRoles) {
    const key = `${role.toUpperCase()}_DATABASE_URL`;
    assert.throws(() => validateManagerSettings({ ...settings, [key]: '' }), new RegExp(key));
  }
  delete settings.AUTH_DATABASE_URL;
  assert.throws(() => validateManagerSettings(settings), /AUTH_DATABASE_URL/);
});

test('Auth verifies TLS through its URI; Operations uses its explicit TLS settings', () => {
  const settings = { AUTH_DATABASE_URL: uri, OPERATIONS_DATABASE_URL: `${uri}?sslmode=disable` };
  const auth = serviceDatabaseEnvironment(settings, 'auth');
  const authUri = new URL(auth.DATABASE_URL);
  assert.equal(authUri.searchParams.get('sslmode'), 'verify-full');
  assert.equal(authUri.searchParams.get('sslrootcert'), '/run/secrets/auth_db_ca');
  assert.equal(auth.DB_SCHEMA, 'public');
  const operations = serviceDatabaseEnvironment(settings, 'operations');
  assert.equal(new URL(operations.DATABASE_URL).searchParams.has('sslmode'), false);
  assert.equal(operations.DB_SSL, 'true');
  assert.equal(operations.DB_SSL_CA_PATH, '/run/secrets/operations_db_ca');
});

test('manager Compose contains only images, portable config paths and one network', async () => {
  const model = JSON.parse(await readFile(new URL('../manager/compose.yaml', import.meta.url), 'utf8'));
  for (const service of Object.values(model.services)) {
    assert.equal(service.build, undefined);
    assert.match(service.image, /tientran05\/dinnerdeserve/);
    assert.deepEqual(Object.keys(service.networks), ['backend']);
    for (const mount of service.volumes ?? []) assert.equal(mount.type, 'volume');
    for (const file of service.env_file ?? []) assert.match(file.path, /^\.\/runtime\//);
  }
  assert.equal(model.services['operations-seed'], undefined);
  assert.equal(model.services.postgres, undefined);
  assert.equal(model.services['postgres-databases'], undefined);
  assert.equal(model.volumes.platform_postgres_data, undefined);
  assert.equal(model.services['auth-migrate'].depends_on, undefined);
  assert.equal(model.secrets.npm_ca, undefined);
  for (const secret of Object.values(model.secrets)) assert.match(secret.file, /^\.\/runtime\//);
  const authPrivateConsumers = Object.entries(model.services).filter(([, service]) => service.secrets?.some(secret => secret.source === 'auth_private_key')).map(([name]) => name);
  assert.deepEqual(authPrivateConsumers, ['auth']);
  const settings = parseEnv(await readFile(new URL('../manager/settings.env.example', import.meta.url), 'utf8'));
  for (const key of [...databaseRoles.map(role => `${role.toUpperCase()}_DATABASE_URL`), 'TRACKING_MIGRATION_DATABASE_URL', 'NOTIFICATION_MIGRATION_DATABASE_URL']) assert.equal(settings[key], '');
});
