import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { join } from 'node:path';
import { isMainModule } from './config.mjs';
import { platformDirectory } from './platform-setup.mjs';
import { dockerPlatform } from './platform.mjs';

export async function checkPlatform() {
  const settings = parseEnv(await readFile(join(platformDirectory, 'settings.env'), 'utf8'));
  const base = `http://127.0.0.1:${settings.PLATFORM_GATEWAY_PORT}`;
  const result = dockerPlatform(['ps', '--all', '--format', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const text = result.stdout.trim();
  const rows = text.startsWith('[') ? JSON.parse(text) : text.split('\n').filter(Boolean).map(line => JSON.parse(line));
  for (const service of ['rabbitmq', 'postgres', 'auth', 'booking', 'operations', 'tracking', 'notification', 'payment', 'mailpit', 'gateway', 'web']) {
    assert.equal(rows.find(row => row.Service === service)?.Health, 'healthy', `${service} must be healthy`);
  }
  for (const path of ['/api/health', '/api/restaurants/current', '/health/ready']) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200, `${path} must be available through Gateway`);
  }
  const web = `http://127.0.0.1:${settings.PLATFORM_WEB_PORT}`;
  for (const path of ['/', '/bookings/new', '/api/health', '/api/restaurants/current']) {
    const response = await fetch(web + path, { signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200, `Web ${path} must be available`);
    if (!path.startsWith('/api')) assert.match(await response.text(), /<div id="root"><\/div>/, 'Web must serve the built React app');
  }
  const mailpit = `http://127.0.0.1:${settings.PLATFORM_MAILPIT_PORT}`;
  assert.equal((await fetch(mailpit + '/readyz', { signal: AbortSignal.timeout(5000) })).status, 200, 'Mailpit must be ready');
  console.log(`Platform ready: Web ${web}; Gateway ${base}; Mailpit ${mailpit}; all seven platform services healthy.`);
  return { base, web, settings };
}

if (isMainModule(import.meta)) checkPlatform().catch(error => {
  console.error(error.message); process.exitCode = 1;
});
