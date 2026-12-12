import assert from 'node:assert/strict';
import { test } from 'node:test';
import { databaseEnvironment, databaseRoles, validateDatabaseSettings } from '../scripts/supabase.mjs';

const uri = name => `postgresql://${name}.project:encoded%40password@aws-0-region.pooler.supabase.com:5432/postgres`;
const settings = Object.fromEntries(['auth', 'booking', 'operations', 'payment', 'tracking', 'notification']
  .map(role => [`${role.toUpperCase()}_DATABASE_URL`, uri(role)]));
for (const role of ['tracking', 'notification']) settings[`${role.toUpperCase()}_MIGRATION_DATABASE_URL`] = uri(`${role}_migrator`);

test('all six services require Supabase and keep their own schema and verified CA mount', () => {
  validateDatabaseSettings(settings);
  assert.equal(databaseRoles.length, 6);
  for (const role of databaseRoles) {
    const env = databaseEnvironment(settings, role);
    const url = new URL(env.DATABASE_URL);
    assert.ok(url.hostname.endsWith('.supabase.com'));
    assert.equal(env.DB_SSL_CA_PATH, `/run/secrets/${role}_db_ca`);
    assert.equal(env.DB_SCHEMA, role === 'auth' ? 'public' : role);
    assert.equal(decodeURIComponent(url.password), 'encoded@password');
    if (['operations', 'tracking', 'notification'].includes(role)) {
      assert.equal([...url.searchParams.keys()].some(key => /^ssl/i.test(key)), false);
      assert.ok(env.DB_SSL === 'true' || env.DB_SSL_ENABLED === 'true');
    } else {
      assert.equal(url.searchParams.get('sslmode'), 'verify-full');
      if (role === 'auth') assert.equal(url.searchParams.get('sslrootcert'), env.DB_SSL_CA_PATH);
    }
  }
});

test('observer migration connections are separate and use the same Supabase database', () => {
  for (const role of ['tracking', 'notification']) {
    const env = databaseEnvironment(settings, role, { migration: true });
    assert.equal(env.DATABASE_URL, undefined);
    assert.ok(new URL(env.MIGRATION_DATABASE_URL).username.startsWith(`${role}_migrator`));
    const key = `${role.toUpperCase()}_MIGRATION_DATABASE_URL`;
    assert.throws(() => validateDatabaseSettings({ ...settings, [key]: uri(role) }), /separate.*login/);
    assert.throws(() => validateDatabaseSettings({ ...settings, [key]: uri(`${role}_migrator`).replace('/postgres', '/other') }), /same Supabase database/);
  }
});

test('missing, local, placeholder and transaction-pooler URLs fail without leaking secrets', () => {
  for (const role of databaseRoles) {
    const key = `${role.toUpperCase()}_DATABASE_URL`;
    for (const value of ['', 'postgresql://user:private-password@postgres:5432/local_db', uri(role).replace(':5432', ':6543'), uri(role).replace('encoded%40password', 'URL_ENCODED_PASSWORD')]) {
      assert.throws(() => validateDatabaseSettings({ ...settings, [key]: value }), error => {
        assert.ok(!error.message.includes('private-password'));
        assert.ok(!error.message.includes('encoded%40password'));
        return true;
      });
    }
  }
});

test('SSL URL options cannot override the explicit verified TLS settings', () => {
  for (const role of ['operations', 'tracking', 'notification']) {
    const env = databaseEnvironment({ ...settings, [`${role.toUpperCase()}_DATABASE_URL`]: `${uri(role)}?sslmode=no-verify&sslrootcert=untrusted&application_name=demo` }, role);
    assert.equal(new URL(env.DATABASE_URL).searchParams.get('application_name'), 'demo');
    assert.equal([...new URL(env.DATABASE_URL).searchParams.keys()].some(key => /^ssl/i.test(key)), false);
  }
});
