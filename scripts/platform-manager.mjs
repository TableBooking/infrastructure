import { spawnSync } from 'node:child_process';

// Runs inside the Auth image and delegates account creation to Auth's own CLI.
// Existing users are checked, never promoted or overwritten by integration setup.
const { createDataSource } = await import('/app/dist/config/database.config.js');
const source = createDataSource(process.env.DATABASE_URL);
try {
  await source.initialize();
  const rows = await source.query('SELECT role FROM users WHERE lower(email)=lower($1)', [process.env.BOOTSTRAP_MANAGER_EMAIL]);
  if (rows.length) {
    if (rows[0].role !== 'MANAGER') throw new Error('The configured manager email belongs to another role');
    console.log('Existing local manager preserved');
  } else {
    const result = spawnSync(process.execPath, ['dist/cli/bootstrap-manager.js'], { cwd: '/app', env: process.env, stdio: 'inherit' });
    if (result.status !== 0) throw new Error('Local manager bootstrap failed');
  }
} catch {
  console.error('Local manager provisioning failed; check settings, Auth schema and email ownership');
  process.exitCode = 1;
} finally { if (source.isInitialized) await source.destroy(); }
