import 'reflect-metadata';
import { Database } from './database';
import { ThemeService } from './themes';

async function main(): Promise<void> {
  // Explicit operator gate: no scheduled mutation or environment file loading.
  if (process.env.THEME_MAINTENANCE_ENABLED !== 'true') throw new Error('Set THEME_MAINTENANCE_ENABLED=true after approving target database');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  if (process.env.RECOVERY_MODE === 'true') throw new Error('Theme maintenance disabled during recovery');
  const db = new Database();
  try {
    const themes = new ThemeService(db);
    const [command,id,version] = process.argv.slice(2);
    if (command === 'retire' && id && version && /^[1-9][0-9]*$/.test(version)) {
      await themes.retire(id,Number(version));
      process.stdout.write('Release retired; run repair in bounded batches\n');
    } else if (command === 'repair' && !id) {
      process.stdout.write(`Repaired ${await themes.repair()} preferences\n`);
    } else throw new Error('Use retire <theme_id> <version> or repair');
  } finally { await db.onModuleDestroy(); }
}
main().catch(() => { process.stderr.write('Theme maintenance failed; check target, gate and arguments\n'); process.exitCode=1; });
