import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceDatabaseEnvironment } from '../scripts/platform-setup.mjs';

const uri = 'postgresql://postgres.project:encoded%40password@aws-0-region.pooler.supabase.com:5432/postgres';

test('Booking and Payment use independent schemas and CA mounts on a shared Supabase project', () => {
  const settings = { BOOKING_DATABASE_URL: uri, PAYMENT_DATABASE_URL: uri };
  for (const role of ['booking', 'payment']) {
    const env = serviceDatabaseEnvironment(settings, role);
    assert.equal(env.DB_SCHEMA, role);
    assert.equal(env.DB_SSL_CA_PATH, `/run/secrets/${role}_db_ca`);
    const url = new URL(env.DATABASE_URL);
    assert.equal(url.searchParams.get('sslmode'), 'verify-full');
    assert.equal(decodeURIComponent(url.password), 'encoded@password');
  }
});

test('platform setup refuses missing credentials and never falls back to local databases', () => {
  assert.throws(() => serviceDatabaseEnvironment({}, 'booking'), /BOOKING_DATABASE_URL/);
  assert.throws(() => serviceDatabaseEnvironment({ PAYMENT_DATABASE_URL: 'postgresql://payment:secret@postgres/payment_db' }, 'payment'), /Supabase PostgreSQL/);
  assert.throws(() => serviceDatabaseEnvironment({ PAYMENT_DATABASE_URL: uri.replace(':5432', ':6543') }, 'payment'), /Session pooler/);
  assert.throws(() => serviceDatabaseEnvironment({ BOOKING_DATABASE_URL: uri, BOOKING_DB_SCHEMA: 'booking; DROP SCHEMA public' }, 'booking'), /Invalid BOOKING_DB_SCHEMA/);
});

test('only the explicitly isolated test stack requests local Booking and Payment databases', () => {
  const settings = { BOOKING_DATABASE_URL: uri, PAYMENT_DATABASE_URL: uri, BOOKING_DB_PASSWORD: 'test@password', PAYMENT_DB_PASSWORD: 'different/password' };
  for (const role of ['booking', 'payment']) {
    const env = serviceDatabaseEnvironment(settings, role, true);
    assert.deepEqual(Object.keys(env), ['DATABASE_URL']);
    const url = new URL(env.DATABASE_URL);
    assert.equal(url.hostname, 'postgres');
    assert.equal(url.pathname, `/${role}_db`);
    assert.equal(decodeURIComponent(url.password), settings[`${role.toUpperCase()}_DB_PASSWORD`]);
  }
});
