/** Bộ tỷ lệ chia tiền PT/TT theo ngày hiệu lực. Bộ đã có phiếu hoàn tất thì không sửa, không xoá; muốn đổi thì thêm bộ mới. */
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { PtttRuleInput, type PtttRuleItem } from '@qlbs/contracts';
import { PTTT_START, configText } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { ptttCases as c, ptttRules as r } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { dayStart, dmy } from '../lib/text.ts';

/** Lưu, hoàn tất phiếu giữ khoá chung; đổi bộ tỷ lệ giữ khoá riêng, nên phiếu không hoàn tất theo bộ vừa bị thay. */
export const lockRules = (tx: Tx, change = false) => tx.execute(change ? sql`select pg_advisory_xact_lock(hashtext('pttt:rules'))` : sql`select pg_advisory_xact_lock_shared(hashtext('pttt:rules'))`);
/** Chưa có bộ nào (mới cài, hoặc vừa chuyển lại toàn bộ dữ liệu) thì đặt sẵn hai bộ tham khảo. Đã có thì không đụng tới. */
export async function seedPtttRules(db: Db) { const [any] = await db.select({ id: r.id }).from(r).limit(1); if (!any) await db.insert(r).values(PTTT_START).onConflictDoNothing(); }
export async function ruleFor(tx: Tx, day: string) {
  const [x] = await tx.select().from(r).where(lte(r.fromDay, day)).orderBy(desc(r.fromDay)).limit(1); if (!x) throw new AppError(400, 'Chưa có bộ tỷ lệ cho ngày này. Báo Kế hoạch tổng hợp.', { startAt: 'Chưa có bộ tỷ lệ cho ngày này' }); return x;
}
const facts = (x: Pick<typeof r.$inferSelect, 'name' | 'fromDay' | 'basis' | 'official' | 'config'>) => ({ 'Tên': x.name, 'Áp dụng từ': dmy(x.fromDay), 'Căn cứ': x.basis, 'Đã có văn bản chính thức': x.official ? 'Có' : 'Chưa', ...configText(x.config) });

export function registerPtttRules(app: FastifyInstance, db: Db) {
  const see = { preHandler: need('pttt.view', 'pttt.entry', 'pttt.setup') }, edit = { preHandler: need('pttt.setup') };
  const used = sql<number>`(select count(*)::int from pttt_cases c where c.rule_id = pttt_rules.id and c.state <> 'NHAP' and c.deleted_at is null)`;
  app.get('/api/pttt/rules', see, async (): Promise<PtttRuleItem[]> => (await db.select({ r, used }).from(r).orderBy(desc(r.fromDay))).map(({ r: x, used: n }) => ({ id: x.id, name: x.name, fromDay: x.fromDay, basis: x.basis, official: x.official, config: x.config, used: n, updatedAt: x.updatedAt.toISOString() })));
  app.post('/api/pttt/rules', edit, async (req, reply) => {
    const { updatedAt: _u, ...y } = parse(PtttRuleInput, req.body);
    const id = await db.transaction(async (tx) => {
      await lockRules(tx, true);
      const [hit] = await tx.select({ id: c.id }).from(c).innerJoin(r, eq(r.id, c.ruleId)).where(and(ne(c.state, 'NHAP'), isNull(c.deletedAt), sql`${c.startAt} >= ${dayStart(y.fromDay).toISOString()}::timestamptz`, lt(r.fromDay, y.fromDay))).limit(1);
      if (hit) throw new AppError(409, 'Đã có phiếu hoàn tất từ ngày này theo bộ tỷ lệ cũ', { fromDay: 'Chọn ngày khác, hoặc mở lại các phiếu đó trước' });
      const [x] = await tx.insert(r).values({ ...y, createdBy: sessionOf(req).me.id }).onConflictDoNothing().returning({ id: r.id }); if (!x) throw new AppError(409, 'Đã có bộ tỷ lệ cho ngày này', { fromDay: 'Ngày này đã có bộ tỷ lệ' });
      await record(tx, req, { area: 'pttt', action: 'CREATE', entity: 'pttt-rule', entityId: x.id, summary: `Thêm bộ tỷ lệ PT/TT "${y.name}", áp dụng từ ${dmy(y.fromDay)}`, after: facts(y) }); return x.id;
    });
    return reply.status(201).send({ id, message: `Đã thêm bộ tỷ lệ áp dụng từ ${dmy(y.fromDay)}` });
  });
  const locked = async (tx: Tx, id: number) => {
    await lockRules(tx, true); const [x] = await tx.select().from(r).where(eq(r.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy bộ tỷ lệ này');
    const [hit] = await tx.select({ id: c.id }).from(c).where(and(eq(c.ruleId, id), ne(c.state, 'NHAP'), isNull(c.deletedAt))).limit(1); if (hit) throw new AppError(409, 'Bộ này đã dùng cho phiếu hoàn tất nên không đổi được. Hãy thêm bộ mới với ngày áp dụng mới.'); return x;
  };
  app.put('/api/pttt/rules/:id', edit, async (req) => {
    const id = idOf(req), { updatedAt, ...y } = parse(PtttRuleInput, req.body);
    await db.transaction(async (tx) => {
      const old = await locked(tx, id); assertFresh(old, updatedAt); if (old.fromDay !== y.fromDay) throw new AppError(400, 'Không đổi được ngày áp dụng của bộ đã có', { fromDay: 'Hãy thêm bộ mới cho ngày này' });
      const df = diff(facts(old), facts(y)); if (!df.changed) return; await tx.update(r).set({ ...y, updatedAt: new Date() }).where(eq(r.id, id)); await record(tx, req, { area: 'pttt', action: 'UPDATE', entity: 'pttt-rule', entityId: id, summary: `Sửa bộ tỷ lệ PT/TT "${y.name}"`, before: df.before, after: df.after });
    }); return { message: 'Đã lưu bộ tỷ lệ' };
  });
  /** Phiếu nháp chuyển về bộ liền trước và phải lưu lại để tính lại tiền thì mới hoàn tất được. */
  app.delete('/api/pttt/rules/:id', edit, async (req) => {
    const id = idOf(req);
    await db.transaction(async (tx) => {
      const old = await locked(tx, id), [prev] = await tx.select({ id: r.id }).from(r).where(lt(r.fromDay, old.fromDay)).orderBy(desc(r.fromDay)).limit(1); if (!prev) throw new AppError(409, 'Không xoá được bộ tỷ lệ đầu tiên. Hãy sửa nếu cần chỉnh.');
      await tx.update(c).set({ ruleId: prev.id }).where(eq(c.ruleId, id)); await tx.delete(r).where(eq(r.id, id)); await record(tx, req, { area: 'pttt', action: 'DELETE', entity: 'pttt-rule', entityId: id, summary: `Xoá bộ tỷ lệ PT/TT "${old.name}"`, before: facts(old) });
    }); return { message: 'Đã xoá bộ tỷ lệ' };
  });
}
