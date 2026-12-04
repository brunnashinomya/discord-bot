import type { Server } from 'node:http';
import { createClient } from './bot/client.js';
import { currentSeason } from './cards/service.js';
import { env, turnstileEnabled } from './config/env.js';
import { loadGameConfig } from './config/game.js';
import { db, initDb } from './db/prisma.js';
import { flushVoiceSessions } from './stats/tracker.js';
import { logger } from './util/logger.js';
import { startVerificationServer } from './verification/turnstile/server.js';

async function main(): Promise<void> {
  const e = env();
  loadGameConfig(e.GAME_CONFIG_PATH);
  initDb(e.DATABASE_URL);
  const season = await currentSeason(); // also checks the database is reachable and migrated
  logger.info(`Database ready · Season ${season.number} · verification: ${e.VERIFICATION_PROVIDER}`);

  const client = createClient();
  let server: Server | undefined;
  if (turnstileEnabled(e)) server = startVerificationServer(client);

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server?.close();
    await flushVoiceSessions().catch(() => undefined);
    await client.destroy();
    await db().$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled promise rejection'));

  await client.login(e.DISCORD_TOKEN);
}

main().catch((err: unknown) => {
  logger.fatal(err instanceof Error ? err.message : err);
  if (err instanceof Error && /no such table|does not exist/i.test(err.message)) {
    logger.fatal('The database is not migrated. Run: npm run db:deploy');
  }
  // Give the log transport a moment to flush before exiting.
  logger.flush();
  setTimeout(() => process.exit(1), 300);
});
