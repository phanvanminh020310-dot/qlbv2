import { existsSync } from 'node:fs';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import serveStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerActivity } from './activity/routes.ts';
import { registerAssets } from './asset/assets.ts';
import { registerAssetPrint } from './asset/print.ts';
import { registerAssetReports } from './asset/reports.ts';
import { registerAssetSetup } from './asset/setup.ts';
import { registerStocktakes } from './asset/stocktakes.ts';
import { registerVouchers } from './asset/vouchers.ts';
import { registerWear } from './asset/wear.ts';
import { registerAuth } from './auth/plugin.ts';
import { AuthService } from './auth/service.ts';
import { registerBackup } from './backup/routes.ts';
import { Cleaner } from './backup/clean.ts';
import { Backups } from './backup/service.ts';
import { registerClaims } from './claim/claims.ts';
import { registerIcd } from './claim/icd.ts';
import { registerClaimImport } from './claim/import.ts';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import { registerStudy } from './duty/study.ts';
import { registerDutyChanges } from './duty/changes.ts';
import { registerDutyPrint } from './duty/print.ts';
import { registerDutySetup } from './duty/setup.ts';
import { registerDutyWeeks } from './duty/weeks.ts';
import { registerKioskBoard } from './kiosk/board.ts';
import { FaceEngine } from './kiosk/engine.ts';
import { registerGate } from './kiosk/gate.ts';
import { Scans, Wire } from './kiosk/live.ts';
import { registerCompress } from './lib/compress.ts';
import { AppError } from './lib/errors.ts';
import { registerNotices } from './lib/notices.ts';
import { registerTalk } from './lib/talk.ts';
import { registerCatalogs } from './org/catalogs.ts';
import { registerRoles, seedRoles } from './org/roles.ts';
import { registerUnits } from './org/units.ts';
import { registerAccounts } from './people/account.ts';
import { registerFaces } from './people/faces.ts';
import { registerPeople } from './people/routes.ts';
import { FaceVault } from './people/vault.ts';
import { registerStaff } from './people/staff.ts';
import { registerPrintFonts } from './print/fonts.ts';
import { registerDocTemplates } from './print/templates.ts';
import { registerPtttBook } from './pttt/book.ts';
import { ptttTalk, registerPttt } from './pttt/cases.ts';
import { registerPtttPay } from './pttt/pay.ts';
import { registerPtttReview } from './pttt/review.ts';
import { registerPtttRules, seedPtttRules } from './pttt/rules.ts';
import { registerPtttServices } from './pttt/services.ts';
import { registerPtttSheets } from './pttt/sheets.ts';
import { registerPtttSummary } from './pttt/summary.ts';
import { registerRecordFlows } from './record/flows.ts';
import { recordTalk, registerRecords } from './record/requests.ts';
import { registerHeadcount } from './report/headcount.ts';
import { registerReports } from './report/reports.ts';
import { registerTaskReport } from './task/report.ts';
import { registerTasks, taskTalk } from './task/tasks.ts';
import { registerLayouts } from './settings/layouts.ts';
import { registerSettings } from './settings/routes.ts';
import { Settings } from './settings/service.ts';
import { registerTimeMarks } from './time/marks.ts';
import { registerTimeMonths } from './time/months.ts';
import { registerTimePrint } from './time/print.ts';
import { registerTimeSetup } from './time/setup.ts';

export type App = FastifyInstance & { backups: Backups; cleaner: Cleaner; /** Mọi đường dẫn chỉ đọc không cần tham số, để diễn tập cập nhật gọi thử. */ reads: string[] };
const startedAt = new Date().toISOString();
export async function buildApp(db: Db, cfg: Config, opt: { logger?: boolean; restart?: () => Promise<void> } = {}): Promise<App> {
  const app = Fastify({ logger: opt.logger ?? false, trustProxy: cfg.trustProxy, bodyLimit: 1_048_576 });
  const reads: string[] = [];
  app.addHook('onRoute', (r) => { if (r.url.startsWith('/api/') && !r.url.includes(':') && (r.method === 'GET' || (Array.isArray(r.method) && r.method.includes('GET')))) reads.push(r.url); });
  await app.register(cookie);
  registerCompress(app);
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], upgradeInsecureRequests: cfg.secureCookie ? [] : null } },
    strictTransportSecurity: cfg.secureCookie,
  });
  // Tệp Excel người dùng nhập vào, dùng chung cho mọi phân hệ.
  app.addContentTypeParser('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { parseAs: 'buffer', bodyLimit: 12 * 1_048_576 }, (_req, body, done) => done(null, body));
  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ message: err.message, fields: err.fields });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.status(status).send({ message: 'Yêu cầu chưa đúng' });
    req.log.error(err);
    return reply.status(500).send({ message: 'Máy chủ gặp lỗi. Hãy thử lại, nếu vẫn lỗi thì báo phòng Công nghệ thông tin.' });
  });

  app.get('/api/health', { config: { public: true }, logLevel: 'warn' }, async () => { await db.execute(sql`select 1`); return { ok: true, version: cfg.version, startedAt }; });
  const conf = new Settings(db), auth = new AuthService(db, cfg, conf);
  const backups = new Backups(cfg, conf, { info: (m) => app.log.info(m), error: (e, m) => app.log.error(e, m) }, opt.restart ?? (async () => undefined));
  const cleaner = new Cleaner(db, conf, backups, cfg.databaseUrl, cfg.dataDir);
  registerBackup(app, db, auth, backups, cleaner); // đứng trước để chặn được mọi yêu cầu trong lúc phục hồi
  registerAuth(app, auth, cfg);
  registerSettings(app, db, conf, cfg.version); registerLayouts(app, db);
  await seedRoles(db); await seedPtttRules(db);
  registerPeople(app, db, auth); registerStaff(app, db, auth); registerAccounts(app, db, auth); const vault = new FaceVault(cfg.faceKey), engine = new FaceEngine(cfg.engineUrl, cfg.engineKey), scans = new Scans(), wire = new Wire(); registerFaces(app, db, vault, engine);
  registerRoles(app, db); registerUnits(app, db); registerCatalogs(app, db); registerActivity(app, db); registerNotices(app, db);
  registerDutySetup(app, db); registerDutyWeeks(app, db, conf); registerDutyChanges(app, db, conf); registerStudy(app, db); registerDutyPrint(app, db, conf);
  registerGate(app, db, conf, vault, engine, scans, wire); registerKioskBoard(app, db, conf, engine, scans, wire);
  registerTimeMonths(app, db, conf); registerTimeMarks(app, db, conf); registerTimeSetup(app, db); registerTimePrint(app, db, conf);
  registerClaims(app, db, conf); registerClaimImport(app, db); registerIcd(app, db);
  registerPtttRules(app, db); registerPtttServices(app, db); registerPttt(app, db); registerPtttBook(app, db); registerPtttSummary(app, db, conf); registerPtttSheets(app, db); registerPtttReview(app, db); registerPtttPay(app, db, conf);
  registerDocTemplates(app, db, conf); registerPrintFonts(app, db); registerRecordFlows(app, db); registerRecords(app, db, conf); registerReports(app, db, conf); registerHeadcount(app, db, conf); registerTaskReport(app, db, conf); registerTasks(app, db, conf); registerTalk(app, db, { record: recordTalk, task: taskTalk, pttt: ptttTalk });
  registerAssetSetup(app, db); registerAssetReports(app, db, conf); registerAssets(app, db); registerVouchers(app, db, conf); registerStocktakes(app, db, conf); registerWear(app, db); registerAssetPrint(app, db, conf);

  const web = existsSync(cfg.webDist);
  if (web) await app.register(serveStatic, { root: cfg.webDist, preCompressed: true, setHeaders: (res, path) => { res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
  app.setNotFoundHandler((req, reply) => web && req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/assets/')
    ? reply.sendFile('index.html') : reply.status(404).send({ message: 'Không tìm thấy' }));
  return Object.assign(app as FastifyInstance, { backups, cleaner, reads });
}
