import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/client.ts';

const cfg = loadConfig();
const { db, close } = await openDb(cfg.databaseUrl);
const app = await buildApp(db, cfg, true);
await app.listen({ port: cfg.port, host: cfg.host });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, async () => { await app.close(); await close(); process.exit(0); });
