import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire('/app/package.json');
const { Client } = require('pg');
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: true,
    ...(process.env.DB_SSL_CA_PATH ? { ca: readFileSync(process.env.DB_SSL_CA_PATH, 'utf8') } : {}),
  },
});
try {
  await client.connect();
  const { rows: [schema] } = await client.query("SELECT nspowner = (SELECT oid FROM pg_roles WHERE rolname=current_user) AS owned FROM pg_namespace WHERE nspname='operations'");
  if (schema && !schema.owned) throw new Error('Existing operations schema belongs to a different login');
  if (!schema) await client.query('CREATE SCHEMA operations AUTHORIZATION CURRENT_USER');
  console.log('Operations schema ownership verified.');
} catch {
  console.error('Operations schema provisioning failed; check Supabase TLS, credentials and schema ownership.');
  process.exitCode = 1;
} finally { await client.end(); }
