import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { isMainModule } from './config.mjs';

export function managerCompose(source) {
  const model = structuredClone(source);
  for (const key of Object.keys(model)) if (key.startsWith('x-')) delete model[key];
  model.name = 'dinnerdeserve';
  const image = role => '${DINNER_IMAGE_REPOSITORY:-tientran05/dinnerdeserve}:' + role + '-${DINNER_IMAGE_VERSION:-20261212.1}';
  const roleFor = name => name === 'platform-manager' ? 'auth' : name === 'rabbitmq-init' ? 'setup'
    : name === 'postgres-databases' ? 'postgres' : name.split('-')[0];
  for (const [name, service] of Object.entries(model.services)) {
    delete service.build;
    service.image = image(roleFor(name));
    service.networks = { backend: null };
    if (service.env_file) service.env_file = service.env_file.map(file => {
      const path = typeof file === 'string' ? file : file.path;
      return { path: path === '.env' || path === './.env' ? './runtime/broker.env'
        : `./runtime/platform/${path.split('/').pop()}`, required: true };
    });
    if (service.volumes) {
      service.volumes = service.volumes.filter(volume => volume.type === 'volume');
      if (!service.volumes.length) delete service.volumes;
    }
  }
  model.services.rabbitmq.env_file = [{ path: './runtime/rabbitmq.env', required: true }];
  delete model.services.rabbitmq.environment;
  model.services.rabbitmq.ports = [{ target: 15672, published: '15672', host_ip: '127.0.0.1', protocol: 'tcp' }];
  Object.assign(model.services['rabbitmq-init'], {
    working_dir: '/bundle/infrastructure', entrypoint: ['node'], command: ['scripts/bootstrap.mjs'],
  });
  delete model.services['auth-migrate'].depends_on;
  delete model.services['operations-provision'].depends_on;
  // Existing remote restaurants must not receive demo tables automatically.
  delete model.services['operations-seed'];
  delete model.services.operations.depends_on['operations-seed'];
  model.services.operations.depends_on['operations-migrate'] = { condition: 'service_completed_successfully' };
  delete model.secrets.npm_ca;
  const files = {
    auth_private_key: './runtime/auth-keys/auth-private.pem', auth_public_key: './runtime/auth-keys/auth-public.pem',
    auth_db_ca: './runtime/platform/auth-ca.pem', operations_db_ca: './runtime/platform/operations-ca.pem',
    booking_db_ca: './runtime/platform/booking-ca.pem', payment_db_ca: './runtime/platform/payment-ca.pem',
    tracking_db_ca: './runtime/platform/tracking-ca.pem', notification_db_ca: './runtime/platform/notification-ca.pem',
  };
  for (const [name, file] of Object.entries(files)) model.secrets[name] = { file };
  model.networks = { backend: { driver: 'bridge' } };
  for (const name of Object.keys(model.volumes)) model.volumes[name] = {};
  return model;
}

if (isMainModule(import.meta)) {
  const result = spawnSync('docker', ['compose', '-f', 'compose.yaml', '-f', 'compose.platform.yaml',
    'config', '--no-interpolate', '--no-env-resolution', '--no-path-resolution', '--format', 'json'],
  { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) { console.error(result.stderr); process.exitCode = 1; }
  else await writeFile('manager/compose.yaml', JSON.stringify(managerCompose(JSON.parse(result.stdout)), null, 2) + '\n');
}
