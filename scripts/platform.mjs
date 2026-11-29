import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMainModule, root } from './config.mjs';
import { preparePlatform } from './platform-setup.mjs';

export const platformCompose = ['compose', '--env-file', '.env', '--env-file', 'generated/platform/compose.env',
  '-f', 'compose.yaml', '-f', 'compose.dev.yaml', '-f', 'compose.platform.yaml'];

export function dockerPlatform(args, options = {}) {
  const result = spawnSync('docker', [...platformCompose, ...args], {
    cwd: fileURLToPath(root), windowsHide: true, stdio: 'inherit', ...options,
  });
  if (result.error || result.status !== 0) throw new Error(`Platform Docker ${args[0]} failed; inspect the output above`);
  return result;
}

async function run(command) {
  if (!['setup', 'build', 'up', 'stop', 'status'].includes(command)) throw new Error('Use platform.mjs setup|build|up|stop|status');
  if (['setup', 'build', 'up'].includes(command)) await preparePlatform();
  if (command === 'setup') { console.log('Platform configuration prepared; service .env files and existing keys were preserved.'); return; }
  if (command === 'stop') { dockerPlatform(['stop', 'web', 'gateway', 'auth', 'booking', 'operations', 'tracking', 'notification', 'payment', 'mailpit', 'postgres']); return; }
  if (command === 'status') { dockerPlatform(['ps', '-a']); return; }
  dockerPlatform(['config', '--quiet']);
  dockerPlatform(['build', 'auth', 'booking', 'operations', 'tracking', 'notification', 'payment', 'gateway', 'web']);
  if (command === 'up') {
    dockerPlatform(['up', '-d', '--no-build', '--wait', '--wait-timeout', '180']);
    const { checkPlatform } = await import('./platform-check.mjs');
    await checkPlatform();
  }
}

if (isMainModule(import.meta)) run(process.argv[2]).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
