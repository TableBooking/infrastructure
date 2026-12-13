export const databaseRoles = ['auth', 'booking', 'operations', 'tracking', 'notification', 'payment'];
const observers = ['tracking', 'notification'];

function connection(settings, role, migration = false) {
  const key = `${role.toUpperCase()}_${migration ? 'MIGRATION_' : ''}DATABASE_URL`;
  let url;
  try { url = new URL(settings[key]); }
  catch { throw new Error(`Set ${key} to a Supabase PostgreSQL URI from Connect`); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !/\.(supabase\.co|supabase\.com)$/.test(url.hostname)
    || !url.username || !url.password || !url.pathname || url.pathname === '/') {
    throw new Error(`${key} must be a Supabase PostgreSQL URI with database credentials`);
  }
  if (/PROJECT_REF|URL_ENCODED_PASSWORD|YOUR_(?:APP_|MIGRATOR_)?PASSWORD|ENCODED_PASSWORD/i.test(url.href)) {
    throw new Error(`Replace the placeholders in ${key} with your Supabase connection details`);
  }
  if (url.port && url.port !== '5432') throw new Error(`${key}: use Direct or Session pooler on port 5432, not Transaction pooler`);
  return url;
}

export function databaseEnvironment(settings, role, { migration = false, caPath = `/run/secrets/${role}_db_ca` } = {}) {
  if (!databaseRoles.includes(role) || (migration && !observers.includes(role))) throw new Error('Unsupported database service or migration connection');
  const url = connection(settings, role, migration);
  const schema = settings[`${role.toUpperCase()}_DB_SCHEMA`] || (role === 'auth' ? 'public' : role);
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error(`Invalid ${role.toUpperCase()}_DB_SCHEMA`);
  if (['auth', 'operations', ...observers].includes(role) && schema !== (role === 'auth' ? 'public' : role)) {
    throw new Error(`${role.toUpperCase()}_DB_SCHEMA must be ${role === 'auth' ? 'public' : role}`);
  }
  const explicitTls = ['operations', ...observers].includes(role);
  for (const key of [...url.searchParams.keys()]) {
    if (/^ssl/i.test(key) || key === 'uselibpqcompat') url.searchParams.delete(key);
  }
  if (!explicitTls) {
    url.searchParams.set('sslmode', 'verify-full');
    if (role === 'auth') url.searchParams.set('sslrootcert', caPath);
  }
  return {
    [migration ? 'MIGRATION_DATABASE_URL' : 'DATABASE_URL']: url.toString(),
    ...(!migration ? { DB_SCHEMA: schema } : {}),
    ...(role === 'operations' ? { DB_SSL: 'true' } : {}),
    ...(observers.includes(role) ? { DB_SSL_ENABLED: 'true' } : {}),
    DB_SSL_CA_PATH: caPath,
  };
}

export function validateDatabaseSettings(settings) {
  const required = databaseRoles.map(role => `${role.toUpperCase()}_DATABASE_URL`)
    .concat(observers.map(role => `${role.toUpperCase()}_MIGRATION_DATABASE_URL`));
  const missing = required.filter(key => !settings[key]);
  if (missing.length) throw new Error(`Missing Supabase settings: ${missing.join(', ')}`);
  for (const role of databaseRoles) databaseEnvironment(settings, role);
  for (const role of observers) {
    databaseEnvironment(settings, role, { migration: true });
    const runtime = connection(settings, role);
    const migration = connection(settings, role, true);
    if (runtime.hostname !== migration.hostname || (runtime.port || '5432') !== (migration.port || '5432') || runtime.pathname !== migration.pathname) {
      throw new Error(`${role}: runtime and migration connections must use the same Supabase database`);
    }
    if (runtime.username === migration.username) throw new Error(`${role}: use a separate migration login from the runtime login`);
  }
}
