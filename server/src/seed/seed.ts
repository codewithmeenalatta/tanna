/**
 * npm run seed            -> adds or refreshes the demo collection, demo accounts and demo activity
 * npm run seed -- --photos -> also re-downloads every product photo
 */
import { connectDatabase, disconnectDatabase } from '../config/db';
import { runSeed } from './runSeed';

async function main(): Promise<void> {
  await connectDatabase();
  await runSeed({ refreshPhotos: process.argv.includes('--photos'), log: (line) => console.log(`[seed] ${line}`) });
}

main()
  .catch((err: unknown) => {
    console.error('[seed] failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => {
    void disconnectDatabase();
  });
