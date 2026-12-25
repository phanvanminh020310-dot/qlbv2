import { resolve } from 'node:path';
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export interface Config {
  port: number; host: string; databaseUrl: string; production: boolean; trustProxy: string | false; webDist: string;
  sessionHours: number; maxFailedLogins: number; lockMinutes: number; secureCookie: boolean; forcePasswordChange: boolean;
}
const root = resolve(import.meta.dirname, '../../..');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  if (production && !env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL');
  return {
    port: num(env.PORT, 4100), host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    databaseUrl: env.DATABASE_URL ?? `pglite:${resolve(root, 'data/dev')}`,
    production,
    // Địa chỉ của máy đứng trước (nginx). Không đặt thì không tin tiêu đề X-Forwarded-For.
    trustProxy: env.TRUST_PROXY || false,
    webDist: env.WEB_DIST ?? resolve(root, 'apps/web/dist'),
    sessionHours: num(env.SESSION_HOURS, 12), maxFailedLogins: num(env.MAX_FAILED_LOGINS, 8), lockMinutes: num(env.LOCK_MINUTES, 15),
    // Phần mềm cũ đánh dấu gần hết tài khoản là 'phải đổi mật khẩu' nhưng không áp dụng, nên mặc định tắt.
    forcePasswordChange: env.FORCE_PASSWORD_CHANGE === 'true',
    secureCookie: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  };
}
