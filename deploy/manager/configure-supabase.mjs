import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCACertificates } from 'node:tls';
import { parseEnv } from 'node:util';
import { databaseEnvironment, databaseRoles, validateDatabaseSettings } from './supabase.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(directory, 'runtime/platform');
const readEnv = async path => parseEnv(await readFile(path, 'utf8'));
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
    configs.booking.PORT = '3002';
    configs.tracking.PORT = '3004';
    gateway.BOOKING_SERVICE_URL = 'http://booking:3002';
    gateway.TRACKING_SERVICE_URL = 'http://tracking:3004';
    const compose = await readFile(resolve(directory, 'compose.supabase.yaml'));
    await mkdir(runtime, { recursive: true, mode: 0o700 });
    for (const role of databaseRoles) {
      await writeFile(resolve(runtime, `${role}-ca.pem`), certificates[role], { mode: 0o600 });
      await writeEnv(resolve(runtime, `${role}.env`), configs[role]);
      if (['tracking', 'notification'].includes(role)) {
        await writeEnv(resolve(runtime, `${role}-migrate.env`), databaseEnvironment(settings, role, { migration: true }));
      }
    }
    await writeEnv(resolve(runtime, 'gateway.env'), gateway);
    await writeFile(resolve(directory, 'compose.yaml'), compose);
    console.log('All six services now use Supabase; Booking 3002, Tracking 3004; no local PostgreSQL service.');
  } else throw new Error('Use configure-supabase.mjs validate|apply');
} catch (error) {
  // File paths and validation messages are safe; never print parsed envs or driver errors.
  console.error(error.code ? `Supabase configuration failed (${error.code}); check settings and certificate files.` : error.message);
  process.exitCode = 1;
}
