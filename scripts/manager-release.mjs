import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createCaBundles } from './ca-bundles.mjs';

const command = process.argv[2];
if (!['build', 'push'].includes(command)) throw new Error('Use manager-release.mjs build|push');
const repository = process.env.DINNER_IMAGE_REPOSITORY || 'tientran05/dinnerdeserve';
const version = process.env.DINNER_IMAGE_VERSION || (await readFile(new URL('../deploy/manager/VERSION', import.meta.url), 'utf8')).trim();
if (!/^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/.test(repository) || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,70}$/.test(version)) {
  throw new Error('Invalid image repository or release version');
}
const services = {};
const directories = { auth: 'auth-service', operations: 'operations-service', booking: 'booking-service', payment: 'payment-service',
  tracking: 'tracking-service', notification: 'notification-service', gateway: 'Api-gateway', web: 'web-client' };
for (const [role, directory] of Object.entries(directories)) {
  services[role] = { image: `${repository}:${role}-${version}`, build: { context: '..',
    dockerfile: `infrastructure/docker/${role === 'web' ? 'web' : 'service'}.Dockerfile`,
    args: { SERVICE_DIRECTORY: directory }, secrets: ['npm_ca'] } };
}
for (const role of ['setup', 'postgres', 'rabbitmq', 'mailpit']) {
  services[role] = { image: `${repository}:${role}-${version}`, build: { context: '..',
    dockerfile: `infrastructure/docker/manager-${role}.Dockerfile` } };
}
services.setup.build.args = { RELEASE_VERSION: version };
const spec = { name: 'dinnerdeserve-release', services, secrets: { npm_ca: { file: './generated/platform/npm-ca.pem' } } };
await mkdir('generated/platform', { recursive: true });
if (command === 'build') {
  const { npmCa } = createCaBundles();
  await writeFile('generated/platform/npm-ca.pem', npmCa);
}
await writeFile('compose.release.yaml', JSON.stringify(spec, null, 2) + '\n');
const result = spawnSync('docker', ['compose', '-f', 'compose.release.yaml', command], { stdio: 'inherit', windowsHide: true });
process.exitCode = result.status ?? 1;
