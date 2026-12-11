import { createPrivateKey, createPublicKey, randomBytes, X509Certificate } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createCaBundles } from './ca-bundles.mjs';
import { connectionUrl, isMainModule, root } from './config.mjs';
import { prepareEnvironment } from './setup.mjs';

export const platformDirectory = fileURLToPath(new URL('generated/platform/', root));
export const workspace = fileURLToPath(new URL('../', root));
const secret = () => randomBytes(32).toString('base64url');
const exists = async path => access(path).then(() => true, () => false);

function openssl() {
  const choices = [process.env.OPENSSL_BIN, 'openssl', 'C:/Program Files/Git/usr/bin/openssl.exe'].filter(Boolean);
  for (const command of choices) {
    const result = spawnSync(command, ['version'], { encoding: 'utf8', windowsHide: true });
    if (!result.error && result.status === 0) return command;
  }
  throw new Error('OpenSSL is needed to provision verified local PostgreSQL TLS; install it or set OPENSSL_BIN');
}

async function prepareDatabaseTls(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const ca = join(directory, 'ca.crt');
  const certificate = join(directory, 'server.crt');
  const key = join(directory, 'server.key');
  const present = await Promise.all([ca, certificate, key].map(exists));
  if (present.some(Boolean) && !present.every(Boolean)) throw new Error('Database TLS files are incomplete; refusing to overwrite existing keys');
  if (!present.every(Boolean)) {
    const command = openssl();
    const config = join(directory, 'openssl.cnf');
    await writeFile(config, '[req]\nprompt=no\ndistinguished_name=dn\n[dn]\nCN=TableBooking Local Database CA\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n[server]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:postgres,DNS:localhost,IP:127.0.0.1\n');
    const run = args => {
      const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true });
      if (result.error || result.status !== 0) throw new Error('OpenSSL database TLS provisioning failed; existing files were preserved');
    };
    run(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-keyout', join(directory, 'ca.key'), '-out', ca, '-config', config, '-extensions', 'ca']);
    run(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', join(directory, 'server.csr'), '-subj', '/CN=postgres']);
    run(['x509', '-req', '-in', join(directory, 'server.csr'), '-CA', ca, '-CAkey', join(directory, 'ca.key'), '-CAcreateserial', '-days', '825', '-out', certificate, '-extfile', config, '-extensions', 'server']);
  }
  const trusted = new X509Certificate(await readFile(ca));
  const server = new X509Certificate(await readFile(certificate));
  const publicKey = createPublicKey(createPrivateKey(await readFile(key)));
  if (!server.verify(trusted.publicKey) || !server.checkHost('postgres')
    || !server.publicKey.export({ type: 'spki', format: 'der' }).equals(publicKey.export({ type: 'spki', format: 'der' }))
    || Date.parse(server.validTo) < Date.now() || Date.parse(trusted.validTo) < Date.now()) {
    throw new Error('Database TLS certificate/key/CA do not match or have expired');
  }
  return { ca, certificate, key };
}

async function prepareAuthKeys() {
  const directory = join(workspace, 'auth-service', 'keys');
  const privatePath = join(directory, 'auth-private.pem');
  const publicPath = join(directory, 'auth-public.pem');
  if (!await exists(privatePath)) {
    if (await exists(publicPath)) throw new Error('Auth public key exists without its private key; refusing to replace it');
    const result = spawnSync(process.execPath, ['scripts/generate-keys.mjs'], {
      cwd: dirname(directory), encoding: 'utf8', windowsHide: true,
    });
    if (result.status !== 0) throw new Error('Auth key provisioning failed');
  }
  const privatePem = await readFile(privatePath, 'utf8');
  if (!privatePem.includes('BEGIN PRIVATE KEY')) throw new Error('Auth requires an existing RSA PKCS8 private key');
  const privateKey = createPrivateKey(privatePem);
  if (privateKey.asymmetricKeyType !== 'rsa' || privateKey.asymmetricKeyDetails.modulusLength < 2048) throw new Error('Auth key must be RSA, at least 2048 bits');
  const publicKey = createPublicKey(privateKey);
  if (!await exists(publicPath)) await writeFile(publicPath, publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx', mode: 0o644 });
  const exported = createPublicKey(await readFile(publicPath));
  if (!exported.export({ type: 'spki', format: 'der' }).equals(publicKey.export({ type: 'spki', format: 'der' }))) {
    throw new Error('Auth public/private key mismatch; refusing to overwrite existing keys');
  }
  return { privatePath, publicPath };
}

export function serviceDatabaseEnvironment(settings, role, localDatabases = false) {
  if (localDatabases) {
    return { DATABASE_URL: `postgresql://${role}:${encodeURIComponent(settings[`${role.toUpperCase()}_DB_PASSWORD`])}@postgres:5432/${role}_db` };
  }
  const key = `${role.toUpperCase()}_DATABASE_URL`;
  let url;
  try { url = new URL(settings[key]); } catch { throw new Error(`Set ${key} in generated/platform/settings.env to your Supabase PostgreSQL URI`); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/\.(supabase\.co|supabase\.com)$/.test(url.hostname)
    || !url.username || !url.password || !url.pathname || url.pathname === '/') {
    throw new Error(`${key} must be a Supabase PostgreSQL URI with database credentials`);
  }
  if (url.port === '6543') throw new Error(`${key}: use Direct or Session pooler on port 5432, not Transaction pooler`);
  const schema = settings[`${role.toUpperCase()}_DB_SCHEMA`] || (role === 'auth' ? 'public' : role);
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error(`Invalid ${role.toUpperCase()}_DB_SCHEMA`);
  if (role === 'operations') {
    if (schema !== 'operations') throw new Error('OPERATIONS_DB_SCHEMA must be operations');
    for (const key of [...url.searchParams.keys()]) if (/^ssl/i.test(key)) url.searchParams.delete(key);
    return { DATABASE_URL: url.toString(), DB_SCHEMA: schema, DB_SSL: 'true', DB_SSL_CA_PATH: '/run/secrets/operations_db_ca' };
  }
  url.searchParams.set('sslmode', 'verify-full');
  if (role === 'auth') {
    url.searchParams.set('sslrootcert', '/run/secrets/auth_db_ca');
    if (schema !== 'public') throw new Error('AUTH_DB_SCHEMA must be public for the current Auth entities');
  }
  return { DATABASE_URL: url.toString(), DB_SCHEMA: schema, DB_SSL_CA_PATH: `/run/secrets/${role}_db_ca` };
}

export async function preparePlatform({ localDatabases = false } = {}) {
  for (const repo of ['auth-service', 'booking-service', 'operations-service', 'tracking-service', 'notification-service', 'payment-service', 'Api-gateway', 'web-client']) {
    if (!existsSync(join(workspace, repo, 'package.json'))) throw new Error(`Missing sibling repository: ${repo}`);
  }
  const broker = await prepareEnvironment();
  await mkdir(platformDirectory, { recursive: true, mode: 0o700 });
  const settingsPath = join(platformDirectory, 'settings.env');
  const settings = parseEnv(await readFile(settingsPath, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  }));
  // Validate remote connections before replacing any generated runtime configuration.
  if (!localDatabases) {
    serviceDatabaseEnvironment(settings, 'booking');
    serviceDatabaseEnvironment(settings, 'payment');
    for (const role of ['auth', 'operations']) {
      if (settings[`${role.toUpperCase()}_DATABASE_URL`]) serviceDatabaseEnvironment(settings, role);
    }
  }
  for (const key of ['POSTGRES_PASSWORD', 'AUTH_DB_PASSWORD', 'BOOKING_DB_PASSWORD', 'OPERATIONS_DB_PASSWORD', 'PAYMENT_DB_PASSWORD',
    'TRACKING_APP_DB_PASSWORD', 'TRACKING_MIGRATOR_DB_PASSWORD', 'NOTIFICATION_APP_DB_PASSWORD', 'NOTIFICATION_MIGRATOR_DB_PASSWORD', 'BOOTSTRAP_MANAGER_PASSWORD']) {
    settings[key] ||= secret();
    if (!/^[A-Za-z0-9_-]{20,}$/.test(settings[key])) throw new Error(`Invalid local integration secret: ${key}`);
  }
  settings.PLATFORM_GATEWAY_PORT ||= '8081';
  settings.PLATFORM_WEB_PORT ||= '5174';
  settings.PLATFORM_MAILPIT_PORT ||= '8025';
  settings.PAYMENT_ENABLED ||= 'false';
  settings.DEPOSIT_PER_GUEST_VND ||= '50000';
  settings.DEPOSIT_TTL_MINUTES ||= '15';
  settings.SEPAY_WEBHOOK_SECRET ||= secret();
  if (!/^\d+$/.test(settings.PLATFORM_MAILPIT_PORT) || Number(settings.PLATFORM_MAILPIT_PORT) < 1 || Number(settings.PLATFORM_MAILPIT_PORT) > 65535
    || [Number(settings.PLATFORM_WEB_PORT), Number(settings.PLATFORM_GATEWAY_PORT)].includes(Number(settings.PLATFORM_MAILPIT_PORT))) throw new Error('Invalid PLATFORM_MAILPIT_PORT');
  if (!/^\d+$/.test(settings.PLATFORM_WEB_PORT) || Number(settings.PLATFORM_WEB_PORT) < 1 || Number(settings.PLATFORM_WEB_PORT) > 65535
    || Number(settings.PLATFORM_WEB_PORT) === Number(settings.PLATFORM_GATEWAY_PORT)) throw new Error('Invalid PLATFORM_WEB_PORT');
  if (!/^\d+$/.test(settings.PLATFORM_GATEWAY_PORT) || Number(settings.PLATFORM_GATEWAY_PORT) < 1 || Number(settings.PLATFORM_GATEWAY_PORT) > 65535) throw new Error('Invalid PLATFORM_GATEWAY_PORT');
  settings.BOOTSTRAP_MANAGER_EMAIL ||= 'manager@restaurant.test';
  settings.BOOTSTRAP_MANAGER_NAME ||= 'Local Manager';
  const writeEnv = async (name, values) => {
    const content = Object.entries(values).map(([key, value]) => {
      if (/[\r\n']/.test(String(value))) throw new Error(`Unsupported newline/quote in ${name} ${key}`);
      return `${key}='${value}'`;
    }).join('\n') + '\n';
    await writeFile(join(platformDirectory, name), content, { mode: 0o600 });
  };
  await writeEnv('settings.env', settings);
  const keys = await prepareAuthKeys();
  const tls = await prepareDatabaseTls(join(platformDirectory, 'pki'));
  const { databaseCa, npmCa } = createCaBundles();
  await writeFile(join(platformDirectory, 'build-ca.pem'), databaseCa);
  await writeFile(join(platformDirectory, 'npm-ca.pem'), npmCa);
  const databaseUrl = role => `postgresql://${role}:${encodeURIComponent(settings[`${role.toUpperCase()}_DB_PASSWORD`])}@postgres:5432/${role}_db`;
  const jwt = { JWT_ISSUER: 'restaurant-auth', JWT_AUDIENCE: 'restaurant-api' };
  const origins = [...new Set([5173, 5174, settings.PLATFORM_WEB_PORT, settings.PLATFORM_GATEWAY_PORT])]
    .flatMap(port => [`http://localhost:${port}`, `http://127.0.0.1:${port}`]).join(',');
  await writeEnv('postgres.env', {
    POSTGRES_USER: 'platform_admin', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: settings.POSTGRES_PASSWORD,
    AUTH_DB_PASSWORD: settings.AUTH_DB_PASSWORD, BOOKING_DB_PASSWORD: settings.BOOKING_DB_PASSWORD, OPERATIONS_DB_PASSWORD: settings.OPERATIONS_DB_PASSWORD,
    PAYMENT_DB_PASSWORD: settings.PAYMENT_DB_PASSWORD,
    TRACKING_APP_DB_PASSWORD: settings.TRACKING_APP_DB_PASSWORD, TRACKING_MIGRATOR_DB_PASSWORD: settings.TRACKING_MIGRATOR_DB_PASSWORD,
    NOTIFICATION_APP_DB_PASSWORD: settings.NOTIFICATION_APP_DB_PASSWORD, NOTIFICATION_MIGRATOR_DB_PASSWORD: settings.NOTIFICATION_MIGRATOR_DB_PASSWORD,
  });
  const remote = role => !localDatabases && !!settings[`${role.toUpperCase()}_DATABASE_URL`];
  await writeEnv('auth.env', { NODE_ENV: 'development', HOST: '0.0.0.0', PORT: '3001',
    ...(remote('auth') ? serviceDatabaseEnvironment(settings, 'auth') : { DATABASE_URL: databaseUrl('auth') }),
    JWT_PRIVATE_KEY_PATH: '/run/secrets/auth_private_key', ...jwt, COOKIE_SECURE: 'false', CORS_ORIGINS: origins,
    BOOTSTRAP_MANAGER_EMAIL: settings.BOOTSTRAP_MANAGER_EMAIL, BOOTSTRAP_MANAGER_PASSWORD: settings.BOOTSTRAP_MANAGER_PASSWORD,
    BOOTSTRAP_MANAGER_NAME: settings.BOOTSTRAP_MANAGER_NAME,
  });
  await writeEnv('booking.env', { NODE_ENV: 'development', PORT: '3004', ...serviceDatabaseEnvironment(settings, 'booking', localDatabases),
    RABBITMQ_URL: connectionUrl(broker, 'booking', true), JWT_PUBLIC_KEY_PATH: '/run/secrets/auth_public_key', ...jwt,
    RABBIT_RETRY_DELAY_MS: '5000',
  });
  await writeEnv('operations.env', { NODE_ENV: 'development', HOST: '0.0.0.0', PORT: '3003',
    ...(remote('operations') ? serviceDatabaseEnvironment(settings, 'operations') : {
      DATABASE_URL: databaseUrl('operations'), DB_SCHEMA: 'operations', DB_SSL: 'true', DB_SSL_CA_PATH: '/run/secrets/platform_db_ca',
    }),
    RABBITMQ_URL: connectionUrl(broker, 'operations', true), RABBITMQ_EXCHANGE: 'restaurant.events', RABBITMQ_QUEUE: 'operations.requests.q',
    JWT_PUBLIC_KEY_PATH: '/run/secrets/auth_public_key', ...jwt,
  });
  await writeEnv('payment.env', { NODE_ENV: 'development', PORT: '3006', ...serviceDatabaseEnvironment(settings, 'payment', localDatabases),
    RABBITMQ_URL: connectionUrl(broker, 'payment', true), JWT_PUBLIC_KEY_PATH: '/run/secrets/auth_public_key', ...jwt,
    PAYMENT_ENABLED: settings.PAYMENT_ENABLED, DEPOSIT_PER_GUEST_VND: settings.DEPOSIT_PER_GUEST_VND,
    DEPOSIT_TTL_MINUTES: settings.DEPOSIT_TTL_MINUTES, SEPAY_WEBHOOK_SECRET: settings.SEPAY_WEBHOOK_SECRET,
    ...Object.fromEntries(['PAYMENT_BANK_BIN', 'PAYMENT_BANK_NAME', 'PAYMENT_ACCOUNT_NUMBER', 'PAYMENT_ACCOUNT_NAME'].map(key => [key, settings[key] ?? ''])),
  });
  for (const [role, port] of [['tracking', '3004'], ['notification', '3005']]) {
    const connection = type => `postgresql://${role}_${type}:${encodeURIComponent(settings[`${role.toUpperCase()}_${type.toUpperCase()}_DB_PASSWORD`])}@postgres:5432/${role}_db`;
    const databaseTls = { DB_SSL_ENABLED: 'true', DB_SSL_CA_PATH: '/run/secrets/platform_db_ca' };
    await writeEnv(`${role}-migrate.env`, { MIGRATION_DATABASE_URL: connection('migrator'), ...databaseTls });
    await writeEnv(`${role}.env`, { NODE_ENV: 'development', HOST: '0.0.0.0', PORT: port,
      DATABASE_URL: connection('app'), ...databaseTls,
      JWT_PUBLIC_KEY_PATH: '/run/secrets/auth_public_key', ...jwt,
      RABBITMQ_URL: connectionUrl(broker, role, true), MQ_TOPOLOGY_MODE: 'shared', MQ_RETRY_DELAYS_MS: '5000,5000,5000', MQ_MAX_RETRIES: '3',
      ...(role === 'notification' ? { DELIVERY_WORKER_ENABLED: 'true', SMTP_HOST: 'mailpit', SMTP_PORT: '1025', SMTP_SECURE: 'false', SMTP_REQUIRE_TLS: 'false' } : {}),
    });
  }
  await writeEnv('gateway.env', { NODE_ENV: 'development', HOST: '0.0.0.0', PORT: '8080', CORS_ORIGINS: origins,
    AUTH_SERVICE_URL: 'http://auth:3001', BOOKING_SERVICE_URL: 'http://booking:3004', OPERATIONS_SERVICE_URL: 'http://operations:3003',
    TRACKING_SERVICE_URL: 'http://tracking:3004', NOTIFICATION_SERVICE_URL: 'http://notification:3005',
    PAYMENT_SERVICE_URL: 'http://payment:3006',
    JWT_PUBLIC_KEY_PATH: '/run/secrets/auth_public_key', ...jwt,
  });
  await writeEnv('compose.env', { PLATFORM_GATEWAY_PORT: settings.PLATFORM_GATEWAY_PORT, PLATFORM_WEB_PORT: settings.PLATFORM_WEB_PORT, PLATFORM_MAILPIT_PORT: settings.PLATFORM_MAILPIT_PORT,
    AUTH_PRIVATE_KEY_FILE: resolve(keys.privatePath).replaceAll('\\', '/'), AUTH_PUBLIC_KEY_FILE: resolve(keys.publicPath).replaceAll('\\', '/'),
    AUTH_DB_SSL_CA_FILE: resolve(fileURLToPath(root), settings.AUTH_DB_SSL_CA_PATH || join(platformDirectory, 'build-ca.pem')).replaceAll('\\', '/'),
    OPERATIONS_DB_SSL_CA_FILE: resolve(fileURLToPath(root), settings.OPERATIONS_DB_SSL_CA_PATH || (remote('operations') ? join(platformDirectory, 'build-ca.pem') : tls.ca)).replaceAll('\\', '/'),
    BOOKING_DB_SSL_CA_FILE: resolve(fileURLToPath(root), settings.BOOKING_DB_SSL_CA_PATH || join(platformDirectory, 'build-ca.pem')).replaceAll('\\', '/'),
    PAYMENT_DB_SSL_CA_FILE: resolve(fileURLToPath(root), settings.PAYMENT_DB_SSL_CA_PATH || join(platformDirectory, 'build-ca.pem')).replaceAll('\\', '/'),
  });
  return { broker, settings, keys, tls };
}

if (isMainModule(import.meta)) preparePlatform().then(() => console.log('Local platform settings, Auth public key bindings and verified database TLS prepared; existing service .env files were preserved.'))
  .catch(error => { console.error(error.message); process.exitCode = 1; });
