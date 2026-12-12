import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { preparePlatform } from './platform-setup.mjs';

const directory = 'generated/payment-e2e';
const command = process.argv[2];
assert.ok(['up', 'test', 'stop', 'status'].includes(command), 'Use payment-test-stack.mjs up|test|stop|status');
const project = 'restaurant-payment-e2e';
let config;
try { config = JSON.parse(await readFile(`${directory}/test.env`, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT' || command !== 'up') throw error;
  config = { project, gatewayPort: 18089, webPort: 15179, pgPort: 15549, secret: randomBytes(32).toString('hex') };
}
assert.equal(config.project, project);
for (const port of [config.gatewayPort, config.webPort, config.pgPort]) assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535);
assert.ok(config.secret.length >= 32);
const environment = { ...process.env, PLATFORM_GATEWAY_PORT: String(config.gatewayPort),
  PLATFORM_WEB_PORT: String(config.webPort), PLATFORM_MAILPIT_PORT: '18029', PLATFORM_ENV_DIRECTORY: `./${directory}/platform` };
const compose = ['compose', '-p', project, '--env-file', '.env', '--env-file', `${directory}/platform/compose.env`,
  '-f', 'compose.yaml', '-f', 'compose.platform.yaml', '-f', 'compose.test-databases.yaml', '-f', `${directory}/override.yaml`];
function docker(args) {
  const result = spawnSync('docker', [...compose, ...args], { stdio: 'inherit', env: environment, windowsHide: true });
  if (result.status !== 0) throw new Error(`Isolated payment stack ${args[0]} failed`);
}
if (command === 'up') {
  await preparePlatform({ localDatabases: true, environmentDirectory: resolve(directory, 'platform') });
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/test.env`, JSON.stringify(config), { mode: 0o600 });
  const origins = `http://127.0.0.1:${config.webPort},http://127.0.0.1:${config.gatewayPort}`;
  const override = { networks: { backend: { name: project } }, services: {
    postgres: { ports: [`127.0.0.1:${config.pgPort}:5432`] },
    auth: { environment: { CORS_ORIGINS: origins } },
    gateway: { environment: { RATE_LIMIT_MAX: '10000', AUTH_RATE_LIMIT_MAX: '1000', CORS_ORIGINS: origins } },
    payment: { environment: { PAYMENT_ENABLED: 'true', DEPOSIT_PER_GUEST_VND: '50000', PAYMENT_BANK_BIN: '970422', PAYMENT_BANK_NAME: 'Sandbox',
      PAYMENT_ACCOUNT_NUMBER: '000000000', PAYMENT_ACCOUNT_NAME: 'LOCAL TEST ONLY', SEPAY_WEBHOOK_SECRET: config.secret } },
    'payment-migrate': { environment: { PAYMENT_ENABLED: 'false' }, depends_on: { 'postgres-databases': { condition: 'service_completed_successfully' } } },
    'booking-migrate': { depends_on: { postgres: { condition: 'service_healthy' } } },
  } };
  // JSON is valid YAML and avoids adding a YAML package solely for test setup.
  await writeFile(`${directory}/override.yaml`, JSON.stringify(override, null, 2), { mode: 0o600 });
  docker(['config', '--quiet']);
  docker(['build', 'auth', 'booking', 'operations', 'tracking', 'notification', 'payment', 'gateway', 'web']);
  docker(['up', '-d', '--no-build', '--wait', '--wait-timeout', '180']);
} else if (command === 'test') {
  const result = spawnSync(process.execPath, ['scripts/payment-flow-test.mjs'], {
    stdio: 'inherit', windowsHide: true, env: { ...environment, PAYMENT_E2E_CONFIRM: 'local-sandbox' },
  });
  process.exitCode = result.status ?? 1;
} else if (command === 'stop') docker(['stop']);
else docker(['ps', '-a']);
