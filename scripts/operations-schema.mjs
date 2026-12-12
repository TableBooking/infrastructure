import { readFileSync } from 'node:fs';
import pg from '/app/node_modules/pg/lib/index.js';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true, ca: readFileSync(process.env.DB_SSL_CA_PATH, 'utf8') },
  connectionTimeoutMillis: 10000, statement_timeout: 10000 });
try {
  await client.connect();
  const result = await client.query("SELECT nspowner = (SELECT oid FROM pg_roles WHERE rolname=current_user) AS owned FROM pg_namespace WHERE nspname='operations'");
  if (result.rowCount && !result.rows[0].owned) throw new Error('SCHEMA_OWNER_MISMATCH');
  if (!result.rowCount) await client.query('CREATE SCHEMA operations AUTHORIZATION CURRENT_USER');
  console.log('Operations schema ready; existing data preserved.');
} catch (error) {
  console.error(`Operations schema preparation failed (${error.code || 'SCHEMA_OR_CONNECTION_ERROR'}). Check database credentials, CA and schema ownership.`);
  process.exitCode = 1;
} finally { await client.end().catch(() => {}); }
