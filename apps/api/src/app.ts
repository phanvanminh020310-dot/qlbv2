import { existsSync } from 'node:fs';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import serveStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuth } from './auth/plugin.ts';
import { AuthService } from './auth/service.ts';
import { registerBranding, version } from './branding/routes.ts';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import { AppError } from './lib/errors.ts';
import { registerOrg } from './org/routes.ts';

export async function buildApp(db: Db, cfg: Config, logger = false): Promise<FastifyInstance> {
  const app = Fastify({ logger, trustProxy: cfg.trustProxy, bodyLimit: 1_048_576 });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], upgradeInsecureRequests: cfg.secureCookie ? [] : null } },
    strictTransportSecurity: cfg.secureCookie,
  });
  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ message: err.message, fields: err.fields });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.status(status).send({ message: 'Yêu cầu chưa đúng' });
    req.log.error(err);
    return reply.status(500).send({ message: 'Máy chủ gặp lỗi. Hãy thử lại, nếu vẫn lỗi thì báo phòng Công nghệ thông tin.' });
  });

  app.get('/api/health', { config: { public: true } }, async () => { await db.execute(sql`select 1`); return { ok: true, version }; });
  registerAuth(app, new AuthService(db, cfg), cfg);
  registerBranding(app, db);
  registerOrg(app, db);

  const web = existsSync(cfg.webDist);
  if (web) await app.register(serveStatic, { root: cfg.webDist, setHeaders: (res, path) => { res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
  app.setNotFoundHandler((req, reply) => web && req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/assets/')
    ? reply.sendFile('index.html') : reply.status(404).send({ message: 'Không tìm thấy' }));
  return app;
}
