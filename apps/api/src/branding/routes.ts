import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { inArray } from 'drizzle-orm';
import type { Branding } from '@qlbs/contracts';
import type { Db } from '../db/client.ts';
import { settings } from '../db/schema.ts';

const defaultLogo = readFileSync(resolve(import.meta.dirname, '../../assets/logo.png'));
export const version = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../package.json'), 'utf8')) as { version: string }).version;

/** Tên và logo lấy từ cấu hình đã chuyển sang; chưa có thì dùng mặc định của bệnh viện. */
export function registerBranding(app: FastifyInstance, db: Db) {
  const read = async (keys: string[]) => {
    const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, keys));
    return (k: string, d = '') => { const v = rows.find((r) => r.key === k)?.value; return typeof v === 'string' && v.trim() ? v.trim() : d; };
  };
  const logo = async () => {
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec((await read(['hospital.logo']))('hospital.logo'));
    return m ? { type: m[1]!, data: Buffer.from(m[2]!, 'base64') } : { type: 'image/png', data: defaultLogo };
  };
  app.get('/api/branding', { config: { public: true } }, async (): Promise<Branding> => {
    const get = await read(['hospital.name', 'hospital.shortName', 'hospital.address', 'hospital.phone', 'hospital.website', 'app.brandSubtitle']);
    const rev = createHash('sha256').update((await logo()).data).digest('hex').slice(0, 10);
    return {
      hospitalName: get('hospital.name', 'BỆNH VIỆN QUÂN Y 4'), shortName: get('hospital.shortName', 'BVQY4'), appName: get('app.brandSubtitle', 'Quản lý bệnh viện'),
      address: get('hospital.address'), phone: get('hospital.phone'), website: get('hospital.website'), logoUrl: `/api/branding/logo?v=${rev}`, version,
    };
  });
  app.get('/api/branding/logo', { config: { public: true } }, async (_req, reply) => {
    const { type, data } = await logo();
    return reply.type(type).header('cache-control', 'public, max-age=86400').send(data);
  });
}
