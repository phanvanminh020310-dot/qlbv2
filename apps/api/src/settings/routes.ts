import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SettingsInput, type Branding, type SettingItem } from '@qlbs/contracts';
import { diff, writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { settings } from '../db/schema.ts';
import { AppError, parse } from '../lib/errors.ts';
import { DEFS, problem, readImage, type Settings } from './service.ts';

const defaultLogo = readFileSync(resolve(import.meta.dirname, '../../assets/logo.png'));

export function registerSettings(app: FastifyInstance, db: Db, conf: Settings, version: string) {
  const logo = async () => readImage(await conf.get<string>('hospital.logo')) ?? { type: 'image/png', data: defaultLogo };
  app.get('/api/branding', { config: { public: true } }, async (): Promise<Branding> => {
    const all = await conf.all(), get = (k: string) => String(all.find((s) => s.key === k)!.value);
    const rev = createHash('sha256').update((await logo()).data).digest('hex').slice(0, 10);
    return { hospitalName: get('hospital.name'), shortName: get('hospital.shortName'), appName: get('app.brandSubtitle'), address: get('hospital.address'), phone: get('hospital.phone'), website: get('hospital.website'), logoUrl: `/api/branding/logo?v=${rev}`, version };
  });
  app.get('/api/branding/logo', { config: { public: true } }, async (_req, reply) => {
    const { type, data } = await logo();
    return reply.type(type).header('cache-control', 'public, max-age=86400').send(data);
  });

  app.get('/api/settings', { preHandler: need('setting.view') }, async (): Promise<SettingItem[]> => conf.all());
  app.put('/api/settings', { preHandler: need('setting.update') }, async (req) => {
    const { values } = parse(SettingsInput, req.body), fields: Record<string, string> = {}, put: { d: (typeof DEFS)[number]; v: string | number | boolean }[] = [];
    for (const [k, raw] of Object.entries(values)) {
      const d = DEFS.find((x) => x.key === k); if (!d) throw new AppError(400, `Không có cấu hình ${k}`);
      const v = typeof raw === 'string' ? raw.trim() : raw, bad = problem(d, v);
      if (bad) fields[k] = bad; else put.push({ d, v });
    }
    if (Object.keys(fields).length) throw new AppError(400, Object.values(fields)[0]!, fields);
    conf.clear();
    const old = Object.fromEntries((await conf.all()).map((s) => [s.key, s.value])), d = diff(old, Object.fromEntries(put.map((p) => [p.d.key, p.v])));
    if (!d.changed) return { message: 'Không có gì thay đổi' };
    const by = sessionOf(req).me.id;
    await db.transaction(async (tx) => {
      for (const { d: x, v } of put) if (x.key in d.after) await tx.insert(settings).values({ key: x.key, value: v, group: x.key.split('.')[0]!, label: x.label, valueType: x.type, updatedBy: by }).onConflictDoUpdate({ target: settings.key, set: { value: v, updatedBy: by, updatedAt: new Date() } });
      await writeAudit(tx, req, { action: 'UPDATE', module: 'SYSTEM', entity: 'setting', description: `Sửa cấu hình: ${put.filter((p) => p.d.key in d.after).map((p) => p.d.label).join(', ')}`, before: d.before, after: d.after });
    });
    conf.clear();
    return { message: 'Đã lưu cấu hình' };
  });
}
