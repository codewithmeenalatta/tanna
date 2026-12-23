import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env, setupSummary } from './config/env';
import { expireUnpaidOrders } from './controllers/order.controller';
import { Dress } from './models/Dress';
import { User } from './models/User';
import { restoreCatalogFiles, runSeed } from './seed/runSeed';
import { checkRazorpayKeys } from './services/payments';
import { ensureUploadDirs } from './services/storage';
import { effectiveEngine, getEngineSettings } from './services/tryon/engine';
import { spaceChain } from './services/tryon/hfSpaces';
import { recoverStaleLooks } from './services/tryon/jobs';

async function main(): Promise<void> {
  await connectDatabase();
  await ensureUploadDirs();
  // Accounts made before email verification existed are trusted as they are.
  await User.updateMany({ emailVerified: { $exists: false } }, { $set: { emailVerified: true } });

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
  const engine = effectiveEngine(settings.mode);
  console.log(setupSummary(engine));
  void checkRazorpayKeys();
  console.log(`[tryon] Engine mode "${settings.mode}" -> photo try-ons use ${engine}${engine === 'huggingface' ? ` (Spaces: ${spaceChain().join(' > ')})` : ''}`);
  const recovered = await recoverStaleLooks();
  if (recovered > 0) console.log(`[tryon] Closed ${recovered} unfinished render(s) from a previous run and returned the credits.`);

  setInterval(() => {
    expireUnpaidOrders()
      .then((n) => n > 0 && console.log(`[orders] Cancelled ${n} online order(s) left unpaid for 30 minutes.`))
      .catch((err: unknown) => console.error('[orders] Unpaid order check failed:', err instanceof Error ? err.message : err));
  }, 5 * 60_000).unref();

  if ((await Dress.estimatedDocumentCount()) === 0) {
    console.log('[seed] The catalog is empty, so the demo collection is being added in the background.');
    runSeed({ log: (line) => console.log(`[seed] ${line}`) }).catch((err: unknown) => {
      console.error('[seed] Automatic seeding failed:', err instanceof Error ? err.message : err);
    });
  } else {
    restoreCatalogFiles((line) => console.log(`[seed] ${line}`)).catch((err: unknown) => {
      console.error('[seed] Restoring catalog photos failed:', err instanceof Error ? err.message : err);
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

// Requests report their own errors. This is for background work: log it and keep serving, because
// Node would otherwise stop the whole API for one forgotten promise.
process.on('unhandledRejection', (reason) => console.error('[server] Unhandled error in background work:', reason));

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
