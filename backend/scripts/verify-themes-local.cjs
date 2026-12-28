'use strict';

// Uses an existing database only. Load the approved local environment with Node --env-file.
const { Pool } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function main() {
  if (process.env.THEME_DB_TEST_ALLOWED !== 'true') throw new Error('THEME_DB_TEST_ALLOWED=true required');
  const target = new URL(process.env.DATABASE_URL || '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/gap_test') {
    throw new Error('Only the existing local gap_test database is allowed');
  }
  for (const name of ['SESSION_HMAC_SECRET', 'CURSOR_SIGNING_SECRET']) {
    if (Buffer.byteLength(process.env[name] || '') < 32) throw new Error(`${name} must contain at least 32 bytes`);
  }
  console.log(JSON.stringify({ host: target.hostname, port: target.port || '5432', database: 'gap_test' }));
  const pool = new Pool({ connectionString: target.toString(), connectionTimeoutMillis: 10000 });
  pool.on('error', error => console.error(`Idle database connection ended: ${error.code || 'CONNECTION_ERROR'}`));
  let client;
  try {
    client = await pool.connect();
    const identity = (await client.query('SELECT current_database() AS database,inet_server_addr() AS address,version() AS version')).rows[0];
    if (identity.database !== 'gap_test') throw new Error('Database identity mismatch');
    console.log(JSON.stringify(identity));
    const baseline = async () => (await pool.query(`SELECT
      (SELECT count(*) FROM users) AS users,(SELECT count(*) FROM cards) AS cards,
      (SELECT count(*) FROM sessions) AS sessions,(SELECT count(*) FROM operations) AS operations`)).rows[0];
    const before = await baseline();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query('SELECT pg_advisory_xact_lock(7100101)');
    const applied = (await client.query('SELECT name FROM schema_migrations')).rows.map(row => row.name);
    if (!['001_base', '002_sessions'].every(name => applied.includes(name))) throw new Error('Existing baseline migrations required');
    const sql = direction => fs.readFileSync(path.join(__dirname, '..', 'migrations', `037_themes.${direction}.sql`), 'utf8');
    if (!applied.includes('037_themes')) {
      if ((await client.query("SELECT to_regclass('theme_releases') AS existing")).rows[0].existing) throw new Error('Untracked theme schema: inspect before migration');
      await client.query(sql('up'));
      await client.query(sql('down'));
      await client.query(sql('up'));
      await client.query("INSERT INTO schema_migrations(name) VALUES('037_themes')");
      console.log('037 up/down/up passed on empty theme tables; applied only 037');
    } else {
      const empty = (await client.query(`SELECT
        NOT EXISTS(SELECT 1 FROM user_theme_preferences) AND
        NOT EXISTS(SELECT 1 FROM user_theme_switch_events) AND
        NOT EXISTS(SELECT 1 FROM operations WHERE path='/me/theme') AND
        NOT EXISTS(SELECT 1 FROM theme_releases WHERE (theme_id,version)<>('default',1)) AS safe`)).rows[0].safe;
      if (empty) {
        await client.query('SAVEPOINT theme_roundtrip');
        await client.query(sql('down'));
        await client.query(sql('up'));
        await client.query('ROLLBACK TO SAVEPOINT theme_roundtrip');
        console.log('037 already recorded; empty-theme down/up passed and reverted to original schema/data');
      } else console.log('037 already recorded; existing theme data retained, destructive roundtrip skipped');
    }
    if (!applied.includes('038_bundled_themes')) {
      for (const direction of ['up', 'down', 'up']) {
        await client.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', `038_bundled_themes.${direction}.sql`), 'utf8'));
      }
      await client.query("INSERT INTO schema_migrations(name) VALUES('038_bundled_themes')");
      console.log('038 up/down/up passed');
    }
    if (!applied.includes('039_sea_default')) {
      for (const direction of ['up', 'down', 'up']) {
        await client.query(fs.readFileSync(path.join(__dirname, '..', 'migrations', `039_sea_default.${direction}.sql`), 'utf8'));
      }
      await client.query("INSERT INTO schema_migrations(name) VALUES('039_sea_default')");
      console.log('039 up/down/up passed');
    }
    await client.query('COMMIT');
    client.release();
    client = undefined;
    const themeCounts = async () => (await pool.query(`SELECT
      (SELECT count(*) FROM theme_releases) AS releases,
      (SELECT count(*) FROM user_theme_preferences) AS preferences,
      (SELECT count(*) FROM user_theme_switch_events) AS events`)).rows[0];
    const themesBefore = await themeCounts();
    const status = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [require.resolve('jest/bin/jest'), '--runInBand', '--runTestsByPath',
        'test/themes.spec.ts', 'test/themes.integration.spec.ts', 'test/themes.acceptance.spec.ts'], {
        cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'test' }, stdio: 'inherit',
      });
      child.on('error', reject);
      child.on('exit', code => resolve(code ?? 1));
    });
    const after = await baseline(), themesAfter = await themeCounts();
    console.log(JSON.stringify({ before, after, themesBefore, themesAfter }));
    if (JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(themesBefore) !== JSON.stringify(themesAfter)) {
      throw new Error('Row counts changed: inspect fixture cleanup before further runs');
    }
    console.log('Fixture cleanup counts match baseline');
    if (status !== 0) throw new Error(`Theme tests failed (exit ${status})`);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

main().catch(error => {
  // PostgreSQL errors may include credentials or row values. Keep this entry point's output bounded.
  console.error(error.code ? `Database verification failed: ${error.code}` : error.message);
  process.exitCode = 1;
});
