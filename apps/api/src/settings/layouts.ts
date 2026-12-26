/** Cách bày bảng theo từng người, và cách bày chung do người giữ quyền cấu hình đặt. */
import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { GridLayout, GridName, type GridLayouts } from '@qlbs/contracts';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { gridLayouts as g } from '../db/schema/index.ts';
import { parse } from '../lib/errors.ts';

export function registerLayouts(app: FastifyInstance, db: Db) {
  const save = (name: string, personId: number | null, layout: GridLayout) => db.execute(sql`insert into grid_layouts (name, person_id, layout) values (${name}, ${personId}, ${JSON.stringify(layout)}::jsonb) on conflict (name, (coalesce(person_id, 0))) do update set layout = excluded.layout, updated_at = now()`);
  const nameOf = (x: unknown) => parse(GridName, (x as { name?: unknown }).name);
  app.get('/api/layouts', async (req): Promise<GridLayouts> => {
    const l = await db.select().from(g).where(or(eq(g.personId, sessionOf(req).me.id), isNull(g.personId)));
    const of = (mine: boolean) => Object.fromEntries(l.filter((x) => (x.personId !== null) === mine).map((x) => [x.name, x.layout])); return { mine: of(true), shared: of(false) };
  });
  app.put('/api/layouts/:name', async (req) => { await save(nameOf(req.params), sessionOf(req).me.id, parse(GridLayout, req.body)); return { message: 'Đã lưu cách bày bảng' }; });
  app.delete('/api/layouts/:name', async (req) => { await db.delete(g).where(and(eq(g.name, nameOf(req.params)), eq(g.personId, sessionOf(req).me.id))); return { message: 'Đã về cách bày mặc định' }; });
  app.put('/api/layouts/:name/shared', { preHandler: need('settings.edit') }, async (req) => {
    const name = nameOf(req.params), layout = parse(GridLayout, req.body); await save(name, null, layout);
    await record(db, req, { area: 'system', action: 'UPDATE', entity: 'grid_layout', entityId: name, summary: `Đặt cách bày bảng chung: ${name}` }); return { message: 'Từ nay mọi người chưa tự chỉnh sẽ thấy cách bày này' };
  });
}
