import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { ChangePasswordInput, LoginInput } from '@qlbs/contracts';
import { writeAudit } from '../audit/log.ts';
import type { Config } from '../config.ts';
import { AppError, parse } from '../lib/errors.ts';
import type { AuthService, Session } from './service.ts';

declare module 'fastify' {
  interface FastifyRequest { session: Session | null }
  interface FastifyContextConfig { public?: boolean }
}
export const COOKIE = 'qlbs_phien';
export const sessionOf = (req: FastifyRequest): Session => { if (!req.session) throw new AppError(401, 'Bạn chưa đăng nhập'); return req.session; };
const client = (req: FastifyRequest) => ({ ip: req.ip, userAgent: req.headers['user-agent'] ?? '' });

/** Có một trong các quyền là được vào. */
export const need = (...codes: string[]): preHandlerAsyncHookHandler => async (req) => {
  const { me } = sessionOf(req);
  if (!me.isSuperAdmin && !codes.some((c) => me.permissions.includes(c))) throw new AppError(403, 'Bạn chưa được cấp quyền dùng chức năng này');
};

export function registerAuth(app: FastifyInstance, auth: AuthService, cfg: Config) {
  app.decorateRequest('session', null);
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: cfg.secureCookie };

  // Mặc định mọi đường dẫn /api đều cần đăng nhập; chỉ mở khi khai rõ `public`.
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const site = req.headers['sec-fetch-site'], origin = req.headers.origin;
      const other = site ? !['same-origin', 'none'].includes(String(site)) : !!origin && URL.parse(origin)?.host !== req.host;
      if (other) throw new AppError(403, 'Yêu cầu đến từ trang khác nên bị chặn');
    }
    if (req.routeOptions.config.public) return;
    req.session = await auth.resolve(req.cookies[COOKIE]);
    const { me } = sessionOf(req);
    if (me.mustChangePassword && !req.url.startsWith('/api/auth/')) throw new AppError(403, 'Bạn cần đổi mật khẩu trước khi làm việc');
  });

  app.post('/api/auth/login', { config: { public: true } }, async (req, reply) => {
    const { token, expiresAt } = await auth.login(parse(LoginInput, req.body), client(req));
    reply.setCookie(COOKIE, token, { ...cookie, expires: expiresAt });
    return (await auth.resolve(token))!.me;
  });
  app.get('/api/auth/me', async (req) => sessionOf(req).me);
  app.post('/api/auth/logout', async (req, reply) => { await auth.logout(sessionOf(req).id); reply.clearCookie(COOKIE, cookie); return { ok: true }; });
  app.get('/api/auth/sessions', async (req) => { const s = sessionOf(req); return auth.sessions(s.me.id, s.id); });
  app.post('/api/auth/logout-others', async (req) => { const s = sessionOf(req); await auth.logoutOthers(s.me.id, s.id); return { ok: true }; });
  app.post('/api/auth/password', async (req) => { const s = sessionOf(req); await auth.changePassword(s.me.id, s.id, parse(ChangePasswordInput, req.body), (tx) => writeAudit(tx, req, { action: 'UPDATE', module: 'AUTH', entity: 'user', entityId: s.me.id, description: 'Đổi mật khẩu của mình' })); return { ok: true }; });
}
