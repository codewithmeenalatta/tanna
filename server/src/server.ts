import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env } from './config/env';
import { Dress } from './models/Dress';
import { runSeed } from './seed/runSeed';
import { ensureUploadDirs } from './services/storage';
import { effectiveEngine, getEngineSettings } from './services/tryon/engine';

async function main(): Promise<void> {
  await connectDatabase();
  await ensureUploadDirs();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[server] Taana API on http://localhost:${env.port} (${env.nodeEnv})`);
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[server] Port ${env.port} is already in use. Stop the other process or set PORT in server/.env.`);
    } else {
      console.error('[server] Failed to start:', err.message);
    }
    process.exit(1);
  });

  const settings = await getEngineSettings();
  console.log(`[tryon] Engine mode "${settings.mode}" -> photo try-ons use ${effectiveEngine(settings.mode)}`);

  if ((await Dress.estimatedDocumentCount()) === 0) {
    console.log('[seed] The catalog is empty, so the demo collection is being added in the background.');
    runSeed({ log: (line) => console.log(`[seed] ${line}`) }).catch((err: unknown) => {
      console.error('[seed] Automatic seeding failed:', err instanceof Error ? err.message : err);
    });
  }

  const shutdown = (signal: string) => {
    console.log(`[server] ${signal} received, shutting down.`);
    server.close(() => {
      void disconnectDatabase().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
