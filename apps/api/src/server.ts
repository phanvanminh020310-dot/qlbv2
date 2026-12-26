import { Backups } from './backup/service.ts';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/client.ts';
import { Settings } from './settings/service.ts';

const cfg = loadConfig();
const log = { info: (m: string) => console.log(m), error: (e: unknown, m: string) => console.error(m, e) };
// Lần phục hồi trước bị ngắt giữa chừng (mất điện) thì hoàn tất hoặc trả lại nguyên trạng trước khi mở cơ sở dữ liệu.
await new Backups(cfg, new Settings(null as never), log, async () => undefined).finish();
const { db, close } = await openDb(cfg.databaseUrl);
let stopping = false;
const stop = async (code: number) => {
  if (stopping) return; stopping = true;
  app.backups.stop(); setTimeout(() => process.exit(code), 10_000).unref();
  await app.close().catch(() => undefined); await close().catch(() => undefined); process.exit(code);
};
// Phục hồi xong thì thoát; Docker bật lại với cơ sở dữ liệu mới.
const app = await buildApp(db, cfg, { logger: true, restart: async () => { setTimeout(() => void stop(0), 500); } });
await app.listen({ port: cfg.port, host: cfg.host });
await app.backups.boot();
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void stop(0));
