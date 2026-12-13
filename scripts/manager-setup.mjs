import { access, chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { preparePlatform, platformDirectory } from './platform-setup.mjs';
import { isMainModule } from './config.mjs';
import { databaseRoles, validateDatabaseSettings } from './supabase.mjs';

export const managerRoles = databaseRoles;
export function validateManagerSettings(settings) {
  validateDatabaseSettings(settings);
}

async function configure() {
  const directory = '/deploy';
  const inputPath = join(directory, 'settings.env');
  const source = parseEnv(await readFile(inputPath, 'utf8'));
  validateManagerSettings(source);
  await mkdir(join(directory, 'runtime', 'platform'), { recursive: true, mode: 0o700 });
  await mkdir(join(directory, 'runtime', 'auth-keys'), { recursive: true, mode: 0o700 });
  const persistedPath = join(platformDirectory, 'settings.env');
  const persisted = parseEnv(await readFile(persistedPath, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  }));
  const settings = { ...persisted };
  // Blank generated passwords preserve the first install. Blank optional bank
  // and CA fields clear the previous user value rather than reviving stale input.
  for (const [key, value] of Object.entries(source)) {
    if (value || !/(?:_PASSWORD|_SECRET)$/.test(key)) settings[key] = value;
  }
  for (const role of managerRoles) {
    const key = `${role.toUpperCase()}_DB_SSL_CA_PATH`;
    if (settings[key]) {
      settings[key] = isAbsolute(settings[key]) ? settings[key] : resolve(directory, settings[key]);
      await access(settings[key]);
    }
  }
  // Validate all connections before producing any runtime env or changing keys.
  const { serviceDatabaseEnvironment } = await import('./platform-setup.mjs');
  for (const role of managerRoles) serviceDatabaseEnvironment(settings, role);
  const encode = values => Object.entries(values).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n') + '\n';
  await writeFile(persistedPath, encode(settings), { mode: 0o600 });
  const result = await preparePlatform();
  await writeFile(join(directory, 'runtime', 'rabbitmq.env'), encode({
    RABBITMQ_NODENAME: 'rabbit@rabbitmq',
    RABBITMQ_DEFAULT_USER: result.broker.users.admin.username,
    RABBITMQ_DEFAULT_PASS: result.broker.users.admin.password,
    RABBITMQ_DEFAULT_VHOST: result.broker.vhost,
  }), { mode: 0o600 });
  for (const role of managerRoles) {
    await copyFile(result.settings[`${role.toUpperCase()}_DB_SSL_CA_PATH`] || join(platformDirectory, 'build-ca.pem'),
      join(platformDirectory, `${role}-ca.pem`));
  }
  // The containing directory remains private on the host. Individual secret
  // mounts must be readable by the service images' non-root node user.
  for (const name of ['auth-private.pem', 'auth-public.pem']) await chmod(join(directory, 'runtime', 'auth-keys', name), 0o644);
  await writeFile(join(directory, '.env'), encode({
    DINNER_IMAGE_REPOSITORY: process.env.DINNER_IMAGE_REPOSITORY || 'tientran05/dinnerdeserve',
    DINNER_IMAGE_VERSION: process.env.DINNER_IMAGE_VERSION || (await readFile(new URL('../deploy/manager/VERSION', import.meta.url), 'utf8')).trim(),
    PLATFORM_WEB_PORT: result.settings.PLATFORM_WEB_PORT,
    PLATFORM_GATEWAY_PORT: result.settings.PLATFORM_GATEWAY_PORT,
    PLATFORM_MAILPIT_PORT: result.settings.PLATFORM_MAILPIT_PORT,
  }));
  console.log('Manager configured: all six service databases use Supabase. Input settings.env was preserved.');
  console.log('Generated passwords: runtime/platform/settings.env. Start with docker compose pull, then docker compose up -d --no-build --wait.');
}

async function init() {
  const source = fileURLToPath(new URL('../deploy/manager/', import.meta.url));
  await mkdir('/deploy', { recursive: true });
  for (const name of ['VERSION', 'compose.yaml', 'settings.env.example', 'run.ps1', 'run.sh', 'README.md',
    'configure-supabase.mjs', 'supabase.mjs', '.gitignore']) {
    await copyFile(join(source, name), join('/deploy', name), 1).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
  }
  await copyFile(join(source, 'settings.env.example'), '/deploy/settings.env', 1).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  console.log('Manager bundle extracted. Fill six Supabase service URLs and two observer migration URLs in settings.env, then run run.ps1 or sh run.sh.');
}

if (isMainModule(import.meta)) {
  const command = process.argv[2];
  (command === 'init' ? init() : command === 'configure' ? configure() : Promise.reject(new Error('Use init|configure')))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
