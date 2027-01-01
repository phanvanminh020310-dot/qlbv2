import { remindDues } from './asset/reports.ts';
import { Backups } from './backup/service.ts';
import { buildApp } from './app.ts';
import { applyDue } from './people/periods.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/client.ts';
import { Settings } from './settings/service.ts';
import { remindTasks } from './task/tasks.ts';

const cfg = loadConfig();
const log = { info: (m: string) => console.log(m), error: (e: unknown, m: string) => console.error(m, e) };
// Lần phục hồi trước bị ngắt giữa chừng (mất điện) thì hoàn tất hoặc trả lại nguyên trạng trước khi mở cơ sở dữ liệu.
await new Backups(cfg, new Settings(null as never), log, async () => undefined).finish();
const { db, close } = await openDb(cfg.databaseUrl);
let stopping = false;
const stop = async (code: number) => {
  if (stopping) return; stopping = true;
  app.backups.stop(); app.cleaner.stop(); setTimeout(() => process.exit(code), 10_000).unref();
  await app.close().catch(() => undefined); await close().catch(() => undefined); process.exit(code);
};
// Phục hồi xong thì thoát; Docker bật lại với cơ sở dữ liệu mới.
const app = await buildApp(db, cfg, { logger: true, restart: async () => { setTimeout(() => void stop(0), 500); } });
await app.listen({ port: cfg.port, host: cfg.host });
await app.backups.boot(); app.cleaner.start(log.error);
// Nhắc hạn bảo dưỡng, kiểm định: xem lại mỗi giờ, từ 7 giờ sáng; mỗi hạn chỉ nhắc khi tới lúc.
const conf = new Settings(db), remind = async () => { if (new Date(Date.now() + 7 * 3_600_000).getUTCHours() >= 7) await remindDues(db, await conf.get<number>('asset.remindDays')).catch((e: unknown) => log.error(e, 'Nhắc hạn tài sản gặp lỗi')); };
setInterval(() => void remind(), 3_600_000).unref(); setTimeout(() => void remind(), 60_000).unref();
// Chuyển khoa, nghỉ việc báo trước: đến ngày thì áp dụng.
const staffDue = async () => { await applyDue(db).catch((e: unknown) => log.error(e, 'Áp dụng biến động nhân sự gặp lỗi')); };
setInterval(() => void staffDue(), 600_000).unref(); setTimeout(() => void staffDue(), 30_000).unref();
// Nhắc việc sắp đến hạn, quá hạn: xem lại mỗi 10 phút.
const due = async () => { await remindTasks(db, await conf.get<number>('task.remindHours'), await conf.get<boolean>('task.lateNotice')).catch((e: unknown) => log.error(e, 'Nhắc hạn công việc gặp lỗi')); };
setInterval(() => void due(), 600_000).unref(); setTimeout(() => void due(), 90_000).unref();
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void stop(0));
