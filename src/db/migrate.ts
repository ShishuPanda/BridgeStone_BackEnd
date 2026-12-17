import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createDatabase } from './database';

async function main(): Promise<void> {
  const shouldSeed = process.argv.includes('--seed');
  const migrationsDir = path.resolve(process.cwd(), 'migrations');
  const db = createDatabase();

  try {
    const initSql = await fs.readFile(
      path.join(migrationsDir, '001_init.sql'),
      'utf-8',
    );
    console.log('Running migration: 001_init.sql');
    db.exec(initSql);
    console.log('Migration complete.');

    if (shouldSeed) {
      const seedSql = await fs.readFile(
        path.join(migrationsDir, 'seed.sql'),
        'utf-8',
      );
      console.log('Running seed: seed.sql');
      db.exec(seedSql);
      console.log('Seed complete.');
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Database migration failed:', err);
  process.exit(1);
});
