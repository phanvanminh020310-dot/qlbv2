/** Quy trình ký và câu hỏi "ai được ký bước này". */
import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gt, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { FlowInput, type FlowItem, type Me } from '@qlbs/contracts';
import { DEFAULT_FLOW, stepProblem, type GrantScope, type SignStep } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { grants as g, people as p, recordFlows as f, recordRequests as q, roles as r, units } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

type Read = Pick<Db, 'select' | 'selectDistinct'>;
type Row = typeof q.$inferSelect;
export type Flow = typeof f.$inferSelect;
interface Held { id: number; name: string; code: string; scope: GrantScope; unitIds: number[]; home: number | null }
const covers = (h: Held, unitId: number | null) => h.scope === 'ALL' || (unitId !== null && (h.scope === 'HOME' ? h.home === unitId : h.scope === 'UNITS' && h.unitIds.includes(unitId)));
const holding = (db: Read, codes: string[] | null, personId?: number): Promise<Held[]> => (codes && !codes.length ? Promise.resolve([]) : db.select({ id: p.id, name: p.fullName, code: r.code, scope: g.scope, unitIds: g.unitIds, home: p.unitId }).from(g).innerJoin(r, and(eq(r.id, g.roleId), eq(r.active, true))).innerJoin(p, and(eq(p.id, g.personId), eq(p.active, true), isNull(p.deletedAt)))
  .where(and(or(isNull(g.expiresAt), gt(g.expiresAt, new Date())), codes ? inArray(r.code, codes) : undefined, personId ? eq(p.id, personId) : undefined)));

/** Những người ký được một bước của phiếu thuộc khoa đó. */
export async function signersOf(db: Read, step: SignStep | undefined, x: { unitId: number | null; requesterId: number }): Promise<{ id: number; name: string }[]> {
  if (!step) return []; const pick = step.who === 'REQUESTER' ? [x.requesterId] : step.people, [named, held] = await Promise.all([pick.length ? db.select({ id: p.id, name: p.fullName }).from(p).where(and(inArray(p.id, pick), eq(p.active, true), isNull(p.deletedAt))) : [], step.who === 'REQUESTER' ? [] : holding(db, step.roles)]);
  return [...new Map([...named, ...held.filter((h) => covers(h, x.unitId))].map((h) => [h.id, { id: h.id, name: h.name }])).values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}
export interface Signer { can(flow: Flow | undefined, x: Pick<Row, 'state' | 'step' | 'unitId' | 'requesterId'>): boolean; where: SQL; flows: Map<number, Flow> }
/** Quyền ký của một người, đọc một lần rồi dùng cho cả danh sách. Quản trị tối cao ký được mọi bước trừ phần của người đề nghị. */
export async function signerOf(db: Read, me: Me): Promise<Signer> {
  const [list, held] = await Promise.all([db.select().from(f), holding(db, null, me.id)]), flows = new Map(list.map((x) => [x.id, x]));
  const reach = (s: SignStep): 'ALL' | number[] => { if (me.isSuperAdmin || s.people.includes(me.id)) return 'ALL'; const mine = held.filter((h) => s.roles.includes(h.code)); return mine.some((h) => h.scope === 'ALL') ? 'ALL' : [...new Set(mine.flatMap((h) => (h.scope === 'HOME' ? (h.home ? [h.home] : []) : h.scope === 'UNITS' ? h.unitIds : [])))]; };
  const parts = list.flatMap((x) => x.steps.flatMap((s, i) => { const at = and(eq(q.flowId, x.id), eq(q.step, i)); if (s.who === 'REQUESTER') return [and(at, eq(q.requesterId, me.id))]; const y = reach(s); return y === 'ALL' ? [at] : y.length ? [and(at, inArray(q.unitId, y))] : []; }));
  return { flows, where: parts.length ? and(inArray(q.state, ['WAIT', 'RETURNED']), or(...parts))! : sql`false`,
    can: (flow, x) => { const s = flow?.steps[x.step]; if (!s || (x.state !== 'WAIT' && x.state !== 'RETURNED')) return false; if (s.who === 'REQUESTER') return x.requesterId === me.id; const y = reach(s); return y === 'ALL' || (x.unitId !== null && y.includes(x.unitId)); } };
}
/** Quy trình của khoa, không có thì dùng quy trình chung. */
export async function flowFor(tx: Tx, unitId: number | null, chosen: number | null): Promise<Flow> {
  let list = await tx.select().from(f).where(and(eq(f.current, true), eq(f.active, true))).orderBy(f.id); if (!list.length && !(await tx.select({ id: f.id }).from(f).limit(1)).length) list = [await firstFlow(tx)];
  const x = chosen ? list.find((y) => y.id === chosen) : list.find((y) => unitId !== null && y.unitIds.includes(unitId)) ?? list.find((y) => y.isDefault); if (!x) throw new AppError(400, chosen ? 'Quy trình này không còn dùng' : 'Chưa có quy trình ký nào dùng được. Hãy báo người quản trị.', chosen ? { flowId: 'Chọn quy trình khác' } : undefined); return x;
}
async function firstFlow(tx: Pick<Db, 'insert'>): Promise<Flow> { const [x] = await tx.insert(f).values({ name: 'Quy trình chung', steps: DEFAULT_FLOW, isDefault: true }).returning(); return x!; }

const shape = (l: SignStep[]) => JSON.stringify(l.map((s) => [s.key, s.name, s.title, s.who])), family = (x: Pick<Flow, 'id' | 'family'>) => x.family || x.id;
export function registerRecordFlows(app: FastifyInstance, db: Db) {
  const setup = { preHandler: need('record.setup') };
  app.get('/api/record-flows', setup, async (): Promise<FlowItem[]> => {
    let list = await db.select().from(f).orderBy(desc(f.isDefault), desc(f.active), f.name); if (!list.length) list = [await db.transaction(firstFlow)];
    const [n, held] = await Promise.all([db.select({ id: q.flowId, n: count(), open: sql<number>`count(*) filter (where record_requests.state in ('WAIT', 'RETURNED'))::int` }).from(q).groupBy(q.flowId), holding(db, [...new Set(list.flatMap((x) => x.steps.flatMap((s) => s.roles)))])]);
    const live = new Set((await db.select({ id: p.id }).from(p).where(and(eq(p.active, true), isNull(p.deletedAt), inArray(p.id, [0, ...list.flatMap((x) => x.steps.flatMap((s) => s.people))])))).map((x) => x.id));
    return list.filter((x) => x.current).map((x) => { const all = n.filter((y) => list.some((z) => z.id === y.id && family(z) === family(x))), sum = (k: 'n' | 'open') => all.reduce((m, y) => m + y[k], 0);
      return { id: x.id, name: x.name, note: x.note, unitIds: x.unitIds, isDefault: x.isDefault, active: x.active, steps: x.steps, updatedAt: x.updatedAt.toISOString(), open: sum('open'), used: sum('n'), empty: x.steps.filter((s) => s.who === 'SIGNERS' && !s.people.some((id) => live.has(id)) && !held.some((h) => s.roles.includes(h.code))).map((s) => s.name) }; });
  });
  app.get('/api/record-flows/roles', setup, async () => db.select({ code: r.code, name: r.name, holders: sql<number>`(select count(distinct g.person_id) from grants g join people p on p.id = g.person_id and p.active and p.deleted_at is null where g.role_id = roles.id and (g.expires_at is null or g.expires_at > now()))::int` }).from(r).where(eq(r.active, true)).orderBy(r.sortOrder));

  async function check(tx: Tx, y: FlowInput, self: number) {
    const bad = stepProblem(y.steps); if (bad) throw new AppError(400, bad, { steps: bad });
    const codes = [...new Set(y.steps.flatMap((s) => s.roles))], ids = [...new Set(y.steps.flatMap((s) => s.people))];
    if (codes.length && (await tx.select({ id: r.id }).from(r).where(inArray(r.code, codes))).length !== codes.length) throw new AppError(400, 'Có vai trò không còn tồn tại', { steps: 'Chọn lại vai trò' }); if (ids.length && (await tx.select({ id: p.id }).from(p).where(and(inArray(p.id, ids), isNull(p.deletedAt)))).length !== ids.length) throw new AppError(400, 'Có người ký không còn trong danh sách nhân sự', { steps: 'Chọn lại người ký' });
    if (y.isDefault && !y.active) throw new AppError(400, 'Quy trình mặc định phải đang dùng', { active: 'Chọn quy trình khác làm mặc định trước' });
    if (y.unitIds.length) { if ((await tx.select({ id: units.id }).from(units).where(and(inArray(units.id, y.unitIds), isNull(units.deletedAt)))).length !== new Set(y.unitIds).size) throw new AppError(400, 'Có khoa không còn tồn tại', { unitIds: 'Chọn lại khoa' });
      const [dup] = await tx.select({ name: f.name }).from(f).where(and(eq(f.current, true), eq(f.active, true), ne(f.id, self), sql`${f.unitIds} && ${sql.param(y.unitIds)}::int[]`)).limit(1); if (dup && y.active) throw new AppError(409, `Có khoa đang dùng quy trình "${dup.name}"`, { unitIds: 'Mỗi khoa chỉ có một quy trình' }); }
  }
  app.post('/api/record-flows', setup, async (req, reply) => {
    const { updatedAt: _, ...y } = parse(FlowInput, req.body);
    const id = await db.transaction(async (tx) => { await check(tx, y, 0); if (y.isDefault) await tx.update(f).set({ isDefault: false }).where(eq(f.isDefault, true)); const [x] = await tx.insert(f).values(y).returning({ id: f.id }); await record(tx, req, { area: 'record', action: 'CREATE', entity: 'record-flow', entityId: x!.id, summary: `Thêm quy trình ký ${y.name}`, after: { steps: y.steps.map((s) => s.name) } }); return x!.id; });
    return reply.status(201).send({ message: `Đã thêm quy trình ${y.name}`, id });
  });
  app.put('/api/record-flows/:id', setup, async (req) => {
    const id = idOf(req), { updatedAt, ...y } = parse(FlowInput, req.body);
    return db.transaction(async (tx) => {
      const [x] = await tx.select().from(f).where(and(eq(f.id, id), eq(f.current, true))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy quy trình này'); assertFresh(x, updatedAt); await check(tx, y, id);
      if (x.isDefault && !y.isDefault) throw new AppError(400, 'Phải luôn có một quy trình mặc định. Hãy đặt quy trình khác làm mặc định.', { isDefault: 'Đặt quy trình khác làm mặc định' });
      const d = diff({ name: x.name, note: x.note, unitIds: x.unitIds, isDefault: x.isDefault, active: x.active, steps: x.steps }, y); if (!d.changed) return { message: 'Không có gì thay đổi', id };
      const [busy] = await tx.select({ n: count() }).from(q).where(eq(q.flowId, id)), fork = busy!.n > 0 && shape(x.steps) !== shape(y.steps); let to = id; if (y.isDefault) await tx.update(f).set({ isDefault: false }).where(eq(f.isDefault, true));
      if (fork) { await tx.update(f).set({ current: false, isDefault: false }).where(eq(f.id, id)); to = (await tx.insert(f).values({ ...y, family: family(x) }).returning({ id: f.id }))[0]!.id; } else await tx.update(f).set({ ...y, updatedAt: new Date() }).where(eq(f.id, id));
      // Đổi người ký thì phiếu đang ký theo bản cũ cũng dùng người mới.
      for (const old of await tx.select().from(f).where(and(eq(f.current, false), or(eq(f.id, family(x)), eq(f.family, family(x)))))) { const steps = old.steps.map((s) => { const n = y.steps.find((z) => z.key === s.key && z.who === s.who); return n ? { ...s, roles: n.roles, people: n.people, canReturn: n.canReturn, needNote: n.needNote } : s; }); await tx.update(f).set({ steps }).where(eq(f.id, old.id)); }
      await record(tx, req, { area: 'record', action: 'UPDATE', entity: 'record-flow', entityId: to, summary: `Sửa quy trình ký ${y.name}`, before: d.before, after: d.after }); return { message: fork ? 'Đã lưu. Phiếu lập trước đó vẫn đi theo các bước cũ.' : 'Đã lưu quy trình', id: to };
    });
  });
  app.delete('/api/record-flows/:id', setup, async (req) => {
    const id = idOf(req); return db.transaction(async (tx) => { const [x] = await tx.select().from(f).where(and(eq(f.id, id), eq(f.current, true))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy quy trình này'); if (x.isDefault) throw new AppError(409, 'Không xoá được quy trình mặc định');
      const [n] = await tx.select({ n: count() }).from(q).innerJoin(f, eq(f.id, q.flowId)).where(or(eq(f.id, family(x)), eq(f.family, family(x)))); if (n!.n || x.family) throw new AppError(409, 'Quy trình này đã có phiếu dùng nên không xoá được. Hãy cho ngừng dùng.');
      await tx.delete(f).where(eq(f.id, id)); await record(tx, req, { area: 'record', action: 'DELETE', entity: 'record-flow', entityId: id, summary: `Xoá quy trình ký ${x.name}` }); return { message: `Đã xoá quy trình ${x.name}` }; });
  });
}
