/** Hao mòn theo năm: xem trước, chốt, huỷ và các quy định áp dụng. */
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { ReasonInput, WearPolicyInput, WearQuery, WearRunInput, type WearLine, type WearPolicyItem, type WearPreview, type WearRunItem } from '@qlbs/contracts';
import { TRACKED, today, wearBook, type WearAsset, type WearPolicy } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { assetCells } from './assets.ts';
import { FULL_NAME } from './columns.ts';
import { syncCounts, type AssetRow, type Reader } from './store.ts';

const { assets: a, assetGroups: g, assetBooks: b, wearPolicies: wp, wearRuns: wr, wearLines: wl, units, people: p } = t;
const policyOf = (x: typeof wp.$inferSelect): WearPolicy => ({ id: x.id, name: x.name, fromYear: x.fromYear, bookIds: x.bookIds, threshold: x.threshold, firstYear: x.firstYear, useAssetRate: x.useAssetRate, spread: x.spread, active: x.active, rules: x.rules });
export async function loadWear(db: Reader) {
  const [ps, gs] = await Promise.all([db.select().from(wp), db.select({ id: g.id, name: g.name, parentId: g.parentId, nature: g.nature }).from(g)]), policies = ps.map(policyOf);
  return { policies, book: wearBook(policies, gs), nature: new Map(gs.map((x) => [x.id, x.nature])) };
}
export type Wear = Awaited<ReturnType<typeof loadWear>>;
export const wearDate = (x: Pick<AssetRow, 'wearFrom' | 'usedOn' | 'gotOn'>) => x.wearFrom ?? x.usedOn ?? x.gotOn;
export const wearAsset = (x: AssetRow, from: string, w: Wear): WearAsset => ({ cost: x.cost, bookId: x.bookId, groupId: x.groupId, intangible: w.nature.get(x.groupId) === 'INTANGIBLE', lifeMonths: x.lifeMonths, rate: x.rate, from, accumulated: x.worn, doneYear: x.wornYear });

export function registerWear(app: FastifyInstance, db: Db) {
  const run = { preHandler: need('asset.finance') };
  /** Tính cả các năm trước chưa chốt, để luỹ kế đúng ngay từ lần chốt đầu. */
  async function compute(tx: Reader, year: number, bookId: number | null, lock = false) {
    const w = await loadWear(tx), q = tx.select().from(a).where(and(isNull(a.deletedAt), inArray(a.status, TRACKED), bookId ? eq(a.bookId, bookId) : undefined)).orderBy(asc(a.code)), rows = lock ? await q.for('update') : await q;
    const skipped = { noCost: 0, noDate: 0, later: 0, done: 0, small: 0, full: 0 }, used = new Map<number, WearPolicy>(), lines: (Omit<WearLine, 'unit' | 'asset'> & { unitId: number | null; groupId: number; beforeYear: number })[] = [];
    for (const x of rows) {
      if (w.nature.get(x.groupId) === 'TOOL') { skipped.small++; continue; } if (!x.cost) { skipped.noCost++; continue; } const from = wearDate(x); if (!from) { skipped.noDate++; continue; } if (from > `${year}-12-31`) { skipped.later++; continue; }
      const y = wearAsset(x, from, w); if (y.doneYear >= year) { skipped.done++; continue; } if (w.book.belowThreshold(y, year)) { skipped.small++; continue; }
      const l = w.book.wear(y, year), last = l.at(-1); if (!last) { skipped.full++; continue; } const amount = last.year === year ? last.amount : 0, catchUp = last.accumulated - y.accumulated - amount, t0 = w.book.terms(y, year); if (t0.policy) used.set(t0.policy.id, t0.policy);
      const to = last.year === year ? year - 1 : last.year, notes = [catchUp > 0 && `Gồm ${l[0]!.year === to ? `năm ${to}` : `các năm ${l[0]!.year} đến ${to}`} chưa chốt`, x.status === 'BROKEN' && 'Đang hỏng'].filter(Boolean);
      lines.push({ assetId: x.id, code: x.code, name: x.name, unitId: x.unitId, groupId: x.groupId, cost: x.cost, before: x.worn, beforeYear: x.wornYear, catchUp, amount, after: last.accumulated, left: last.left, rule: t0.ruleName, rate: Number(t0.rate.toFixed(3)), note: notes.join('. ') });
    }
    return { lines, skipped, policies: [...used.values()], total: lines.reduce((n, l) => n + l.amount, 0), catchUp: lines.reduce((n, l) => n + l.catchUp, 0) };
  }
  const unitNames = async (tx: Reader) => new Map((await tx.select({ id: units.id, name: units.name }).from(units)).map((x) => [x.id, x.name]));
  const runs = async (tx: Reader, id?: number): Promise<WearRunItem[]> => (await tx.select({ r: wr, book: b.name, by: p.fullName }).from(wr).leftJoin(b, eq(b.id, wr.bookId)).leftJoin(p, eq(p.id, wr.by)).where(id ? eq(wr.id, id) : undefined).orderBy(desc(wr.year), desc(wr.id)).limit(200))
    .map(({ r, book, by }) => ({ id: r.id, year: r.year, book: book ?? '', state: r.state, count: r.count, total: r.total, catchUp: r.catchUp, note: r.note, by: by ?? '', byId: r.by, at: r.at.toISOString(), policy: r.policies.map((x) => x.name).join(', ') }));

  app.get('/api/wear', run, async (req): Promise<WearPreview> => {
    const q = parse(WearQuery, req.query); if (q.year > Number(today().slice(0, 4))) throw new AppError(400, 'Chưa đến năm này nên chưa tính được');
    const [r, names, past] = await Promise.all([compute(db, q.year, q.bookId ?? null), unitNames(db), runs(db)]), by = new Map<string, { count: number; amount: number; catchUp: number }>(); const name = (id: number | null) => id ? names.get(id) ?? '' : 'Trong kho';
    for (const l of r.lines) { const k = name(l.unitId), x = by.get(k) ?? { count: 0, amount: 0, catchUp: 0 }; x.count++; x.amount += l.amount; x.catchUp += l.catchUp; by.set(k, x); }
    const has = await assetCells(db, sessionOf(req).me, r.lines.map((l) => l.assetId));
    return { year: q.year, lines: r.lines.map(({ unitId, groupId: _g, beforeYear: _b, ...l }) => ({ ...l, name: String(has.get(l.assetId)?.name ?? l.name), unit: name(unitId), asset: has.get(l.assetId) ?? null })), total: r.total, catchUp: r.catchUp, units: [...by].map(([n, x]) => ({ name: n, ...x })).sort((x, y) => y.amount - x.amount), policy: r.policies.map((x) => x.name).join(', '), skipped: r.skipped, runs: past };
  });
  app.get('/api/wear/runs/:id', run, async (req): Promise<{ run: WearRunItem; lines: WearLine[] }> => {
    const id = idOf(req), [one] = await runs(db, id); if (!one) throw new AppError(404, 'Không tìm thấy lần chốt này'); const names = await unitNames(db);
    const l = await db.select({ l: wl, code: a.code, name: FULL_NAME }).from(wl).innerJoin(a, eq(a.id, wl.assetId)).where(eq(wl.runId, id)).orderBy(asc(a.code)), has = await assetCells(db, sessionOf(req).me, l.map((x) => x.l.assetId));
    return { run: one, lines: l.map(({ l, code, name }) => ({ assetId: l.assetId, code, name, unit: l.unitId ? names.get(l.unitId) ?? '' : 'Trong kho', cost: l.cost, before: l.before, catchUp: l.catchUp, amount: l.amount, after: l.after, left: l.cost - l.after, rule: l.rule, rate: l.rate, note: '', asset: has.get(l.assetId) ?? null })) };
  });
  /** Chốt. Năm đã chốt vẫn chốt bổ sung được cho tài sản nhập sau. */
  app.post('/api/wear/runs', run, async (req, reply) => {
    const v = parse(WearRunInput, req.body), { me } = sessionOf(req); if (v.year > Number(today().slice(0, 4))) throw new AppError(400, 'Chưa đến năm này nên chưa chốt được');
    const r = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(722, 1)`); const c = await compute(tx, v.year, v.bookId, true); if (!c.lines.length) throw new AppError(400, `Không còn tài sản nào cần tính hao mòn năm ${v.year}`);
      if (Math.abs(c.total + c.catchUp - v.total) >= 1) throw new AppError(409, 'Sổ tài sản vừa thay đổi nên số tiền khác với số đang hiện. Hãy xem lại rồi chốt.');
      const [one] = await tx.insert(wr).values({ year: v.year, bookId: v.bookId, count: c.lines.length, total: c.total, catchUp: c.catchUp, policies: c.policies, note: v.note, by: me.id }).returning({ id: wr.id });
      for (let i = 0; i < c.lines.length; i += 500) await tx.insert(wl).values(c.lines.slice(i, i + 500).map((l) => ({ runId: one!.id, assetId: l.assetId, unitId: l.unitId, groupId: l.groupId, cost: l.cost, before: l.before, beforeYear: l.beforeYear, amount: l.amount, catchUp: l.catchUp, after: l.after, rule: l.rule, rate: l.rate })));
      await tx.execute(sql`update ${a} set worn = l.after, worn_year = ${v.year}, updated_at = now() from ${wl} l where l.run_id = ${one!.id} and l.asset_id = ${a}.id`); await syncCounts(tx, { assetIds: c.lines.map((l) => l.assetId) });
      await record(tx, req, { area: 'asset', action: 'WEAR', entity: 'wear_run', entityId: one!.id, summary: `Chốt hao mòn năm ${v.year}: ${c.lines.length} tài sản, ${c.total.toLocaleString('vi-VN')} đồng`, after: { year: v.year, count: c.lines.length, total: c.total, catchUp: c.catchUp } }); return { id: one!.id, n: c.lines.length };
    });
    return reply.status(201).send({ message: `Đã chốt hao mòn năm ${v.year} cho ${r.n.toLocaleString('vi-VN')} tài sản`, id: r.id });
  });
  app.post('/api/wear/runs/:id/cancel', run, async (req) => {
    const id = idOf(req), { reason } = parse(ReasonInput, req.body), { me } = sessionOf(req);
    const year = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(722, 1)`); const [r] = await tx.select().from(wr).where(eq(wr.id, id)).for('update'); if (!r) throw new AppError(404, 'Không tìm thấy lần chốt này'); if (r.state !== 'DONE') throw new AppError(409, 'Lần chốt này đã huỷ rồi'); if (r.by === me.id && !me.isSuperAdmin) throw new AppError(403, 'Người chốt không tự huỷ được. Hãy nhờ người khác có quyền hao mòn.');
      const mine = tx.select({ id: wl.assetId }).from(wl).where(eq(wl.runId, id)), [later] = await tx.select({ year: wr.year }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).where(and(or(gt(wr.year, r.year), and(eq(wr.year, r.year), gt(wr.id, id))), inArray(wl.assetId, mine))).orderBy(desc(wr.year)).limit(1); if (later) throw new AppError(409, `Hãy huỷ lần chốt năm ${later.year} trước`);
      await tx.execute(sql`update ${a} set worn = greatest(0, ${a}.worn - l.amount - l.catch_up), worn_year = l.before_year, updated_at = now() from ${wl} l where l.run_id = ${id} and l.asset_id = ${a}.id`); await tx.update(wr).set({ state: 'CANCELLED', cancelledBy: me.id, cancelledAt: new Date(), note: [r.note, `Huỷ: ${reason}`].filter(Boolean).join('. ') }).where(eq(wr.id, id));
      await syncCounts(tx, { assetIds: (await mine).map((x) => x.id) }); await record(tx, req, { area: 'asset', action: 'WEAR_CANCEL', entity: 'wear_run', entityId: id, summary: `Huỷ chốt hao mòn năm ${r.year}: ${reason}` }); return r.year;
    });
    return { message: `Đã huỷ lần chốt hao mòn năm ${year}` };
  });

  const vals = (v: WearPolicyInput) => ({ name: v.name, basis: v.basis, fromYear: v.fromYear, bookIds: v.bookIds, threshold: v.threshold, firstYear: v.firstYear, useAssetRate: v.useAssetRate, spread: v.spread, active: v.active, rules: v.rules.map((r, i) => ({ ...r, id: i + 1 })) });
  const usedBy = async (tx: Reader) => new Set((await tx.select({ p: wr.policies }).from(wr).where(eq(wr.state, 'DONE'))).flatMap((x) => x.p.map((y) => y.id)));
  const load = async (tx: Tx, id: number) => { const [x] = await tx.select().from(wp).where(eq(wp.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy quy định này'); return x; };
  app.get('/api/wear/policies', run, async (): Promise<WearPolicyItem[]> => { const [l, used] = await Promise.all([db.select().from(wp).orderBy(desc(wp.fromYear), desc(wp.id)), usedBy(db)]); return l.map((x) => ({ ...policyOf(x), basis: x.basis, used: used.has(x.id), updatedAt: x.updatedAt.toISOString() })); });
  app.post('/api/wear/policies', run, async (req, reply) => {
    const v = parse(WearPolicyInput, req.body); await db.transaction(async (tx) => { const [x] = await tx.insert(wp).values(vals(v)).returning({ id: wp.id }); await record(tx, req, { area: 'asset', action: 'CREATE', entity: 'wear_policy', entityId: x!.id, summary: `Thêm quy định hao mòn ${v.name}` }); }); return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/wear/policies/:id', run, async (req) => {
    const id = idOf(req), v = parse(WearPolicyInput, req.body);
    await db.transaction(async (tx) => {
      const x = await load(tx, id); assertFresh(x, v.updatedAt); const next = vals(v), d = diff({ ...policyOf(x), basis: x.basis }, next); if (!d.changed) return; if ((await usedBy(tx)).has(id) && Object.keys(d.after).some((k) => k !== 'name' && k !== 'basis' && k !== 'active')) throw new AppError(409, 'Quy định này đã dùng để chốt hao mòn. Hãy thêm quy định mới có năm bắt đầu áp dụng sau đó.');
      await tx.update(wp).set({ ...next, updatedAt: new Date() }).where(eq(wp.id, id)); await record(tx, req, { area: 'asset', action: 'UPDATE', entity: 'wear_policy', entityId: id, summary: `Sửa quy định hao mòn ${v.name}`, before: d.before, after: d.after });
    });
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/wear/policies/:id', run, async (req) => {
    const id = idOf(req), name = await db.transaction(async (tx) => { const x = await load(tx, id); if ((await usedBy(tx)).has(id)) throw new AppError(409, 'Quy định này đã dùng để chốt hao mòn nên không xoá được. Có thể ngừng dùng.'); await tx.delete(wp).where(eq(wp.id, id)); await record(tx, req, { area: 'asset', action: 'DELETE', entity: 'wear_policy', entityId: id, summary: `Xoá quy định hao mòn ${x.name}` }); return x.name; });
    return { message: `Đã xoá ${name}` };
  });
}
