import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCACertificates } from 'node:tls';
import { parseEnv } from 'node:util';
import { databaseEnvironment, databaseRoles, validateDatabaseSettings } from './supabase.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(directory, 'runtime/platform');
const readEnv = async path => parseEnv(await readFile(path, 'utf8'));
// Only the deployment settings are authoritative. Never copy unrelated .env
// values (especially other database credentials) into the payment container.
function paymentEnvironment(settings) {
  const enabled = settings.PAYMENT_ENABLED || 'false';
  if (!['true', 'false'].includes(enabled)) throw new Error('Invalid PAYMENT_ENABLED');
  if (enabled === 'true') {
    if (!/^\d{6}$/.test(settings.PAYMENT_BANK_BIN ?? '') ||
        !/^[A-Za-z0-9]{4,19}$/.test(settings.PAYMENT_ACCOUNT_NUMBER ?? '') ||
        ![settings.PAYMENT_BANK_NAME, settings.PAYMENT_ACCOUNT_NAME].every(v => v?.trim() && v.length <= 100))
      throw new Error('Check PAYMENT_BANK_BIN, PAYMENT_BANK_NAME, PAYMENT_ACCOUNT_NUMBER and PAYMENT_ACCOUNT_NAME');
    if ((settings.SEPAY_WEBHOOK_SECRET?.trim().length ?? 0) < 32)
      throw new Error('Set SEPAY_WEBHOOK_SECRET to the matching SePay HMAC secret (32+ characters)');
  }
  const values = { PAYMENT_ENABLED: enabled };
  for (const key of ['PAYMENT_BANK_BIN', 'PAYMENT_BANK_NAME', 'PAYMENT_ACCOUNT_NUMBER', 'PAYMENT_ACCOUNT_NAME',
    'DEPOSIT_PER_GUEST_VND', 'DEPOSIT_TTL_MINUTES', 'SEPAY_WEBHOOK_SECRET']) {
    const value = settings[key];
    if (value === undefined || (!value && !key.startsWith('PAYMENT_'))) continue;
    if (/[\r\n']/.test(value)) throw new Error(`Unsupported newline or quote in ${key}`);
    values[key] = value;
  }
  return values;
}
const writeEnv = async (path, values) => {
  const text = Object.entries(values).map(([key, value]) => {
    if (/[\r\n']/.test(String(value))) throw new Error(`Unsupported newline or quote in ${key}`);
    return `${key}='${value}'`;
  }).join('\n') + '\n';
  await writeFile(path, text, { mode: 0o600 });
};

try {
  const settings = await readEnv(resolve(directory, 'settings.env'));
  validateDatabaseSettings(settings);
  const payment = paymentEnvironment(settings);
  // Read and validate all CA inputs before touching generated configuration.
  const bundle = [...new Set([...getCACertificates('default'), ...getCACertificates('system')])].join('\n');
  const certificates = {};
  for (const role of databaseRoles) {
    const path = settings[`${role.toUpperCase()}_DB_SSL_CA_PATH`];
    certificates[role] = path ? await readFile(resolve(directory, path), 'utf8') : bundle;
    if (!certificates[role].includes('-----BEGIN CERTIFICATE-----')) throw new Error(`Invalid CA certificate for ${role}`);
  }
  if (process.argv[2] === 'validate') {
    console.log('All six Supabase settings and observer migration connections are valid.');
  } else if (process.argv[2] === 'apply') {
    const configs = {};
    for (const role of databaseRoles) {
      configs[role] = { ...await readEnv(resolve(runtime, `${role}.env`)), ...databaseEnvironment(settings, role) };
      delete configs[role].MIGRATION_DATABASE_URL;
    }
    const gateway = await readEnv(resolve(runtime, 'gateway.env'));
    Object.assign(configs.payment, payment);
    gateway.PAYMENT_SERVICE_URL = 'http://payment:3006';
    configs.booking.PORT = '3002';
    configs.tracking.PORT = '3004';
    gateway.BOOKING_SERVICE_URL = 'http://booking:3002';
    gateway.TRACKING_SERVICE_URL = 'http://tracking:3004';
    await mkdir(runtime, { recursive: true, mode: 0o700 });
    for (const role of databaseRoles) {
      await writeFile(resolve(runtime, `${role}-ca.pem`), certificates[role], { mode: 0o600 });
      await writeEnv(resolve(runtime, `${role}.env`), configs[role]);
      if (['tracking', 'notification'].includes(role)) {
        await writeEnv(resolve(runtime, `${role}-migrate.env`), databaseEnvironment(settings, role, { migration: true }));
      }
    }
    await writeEnv(resolve(runtime, 'gateway.env'), gateway);
    console.log('All six services now use Supabase; Booking 3002, Tracking 3004; no local PostgreSQL service.');
  } else throw new Error('Use configure-supabase.mjs validate|apply');
} catch (error) {
  // File paths and validation messages are safe; never print parsed envs or driver errors.
  console.error(error.code ? `Supabase configuration failed (${error.code}); check settings and certificate files.` : error.message);
  process.exitCode = 1;
}
