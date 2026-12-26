import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export interface Config {
  port: number; host: string; databaseUrl: string; production: boolean; trustProxy: string | false; webDist: string; dataDir: string; version: string;
  maxFailedLogins: number; lockMinutes: number; secureCookie: boolean;
  /** Khoá mã hoá khuôn mặt. Mất khoá này là mất toàn bộ khuôn mặt, phải chụp lại. */
  faceKey: string;
  /** Khoá mã hoá kho sao lưu. Mất khoá này là không mở được bản sao lưu nào. */
  backupKey: string;
  /** Nơi dịch vụ sao lưu liên tục bật dữ liệu dựng lại, dạng máy:cổng. */
  liveHost: string;
  /** Dịch vụ nhận diện khuôn mặt chạy cạnh phần mềm. */
  engineUrl: string; engineKey: string;
}
const root = resolve(import.meta.dirname, '../../..');
const version = (JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string }).version;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  if (production && !env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL');
  if (production && !env.KHOA_KHUON_MAT) throw new Error('Thiếu KHOA_KHUON_MAT');
  return {
    faceKey: env.KHOA_KHUON_MAT ?? 'khoa-khuon-mat-chi-dung-tren-may-lap-trinh',
    backupKey: env.KHOA_SAO_LUU ?? '', liveHost: env.SAO_LUU_LIEN_TUC ?? '',
    engineUrl: (env.NHAN_DIEN_URL ?? '').replace(/\/+$/, ''), engineKey: env.NHAN_DIEN_KHOA ?? '',
    port: num(env.PORT, 4100), host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    databaseUrl: env.DATABASE_URL ?? `pglite:${resolve(root, 'data/dev')}`,
    production, version,
    // Địa chỉ của máy đứng trước (nginx). Không đặt thì không tin tiêu đề X-Forwarded-For.
    trustProxy: env.TRUST_PROXY || false,
    webDist: env.WEB_DIST ?? resolve(root, 'apps/web/dist'),
    maxFailedLogins: num(env.MAX_FAILED_LOGINS, 8), lockMinutes: num(env.LOCK_MINUTES, 15),
    // Chứa bản sao lưu (`sao-luu`) và tệp người dùng gửi lên (`tep`).
    dataDir: env.DATA_DIR ?? resolve(root, 'data'),
    secureCookie: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  };
}
