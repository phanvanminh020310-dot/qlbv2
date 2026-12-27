/** Người chuyển đơn vị thì dấu chấm và ghi chú từ ngày chuyển trở đi theo sang đơn vị mới. Để nằm lại thì đơn vị cũ thôi tính, đơn vị mới lại thấy ô trống. */
import type { FastifyRequest } from 'fastify';
import { and, asc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import type { MovePreview } from '@qlbs/contracts';
import { addMonths, dm, dmyy, monthOf, today } from '@qlbs/rules';
import { record, type Entry } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { unitNames, uniq } from '../people/service.ts';
import type { Reader } from './store.ts';

const { timeCodes, timeMarks: m, timeNotes: n, timeMonths: mo } = t;
export interface Move { personId: number; from: number | null; to: number; day: string }
interface Kept { day: string; unitId: number; codes: string[]; note: string; duty: boolean }

/** Các ngày đã có dấu hoặc ghi chú ở đơn vị khác, tính từ ngày chuyển. */
async function keptOf(db: Reader, x: Move): Promise<Kept[]> {
  const marks = await db.select({ day: m.day, unitId: m.unitId, code: timeCodes.code, role: timeCodes.role }).from(m).innerJoin(timeCodes, eq(timeCodes.id, m.codeId)).where(and(eq(m.personId, x.personId), gte(m.day, x.day), ne(m.unitId, x.to))).orderBy(asc(m.day), asc(timeCodes.sortOrder), asc(timeCodes.code));
  const notes = await db.select().from(n).where(and(eq(n.personId, x.personId), gte(n.day, x.day), ne(n.unitId, x.to))), by = new Map<string, Kept>();
  const at = (day: string, unitId: number) => { const k = `${day}|${unitId}`, o = by.get(k) ?? { day, unitId, codes: [], note: '', duty: false }; by.set(k, o); return o; };
  for (const v of marks) { const o = at(v.day, v.unitId); o.codes.push(v.code); if (v.role === 'DUTY') o.duty = true; } for (const v of notes) at(v.day, v.unitId).note = v.note;
  return [...by.values()].sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : a.unitId - b.unitId);
}
/** Bảng đã nộp hoặc đã khoá thì số không được tự đổi: phải trả lại, mở khoá rồi mới chuyển lùi ngày vào tháng đó. */
async function shutOf(db: Reader, x: Move, names: Map<number, string>, ids: number[]): Promise<string> {
  const l = await db.select({ unitId: mo.unitId, month: mo.month, state: mo.state }).from(mo).where(and(inArray(mo.unitId, ids), gte(mo.month, monthOf(x.day)), ne(mo.state, 'OPEN'))).orderBy(asc(mo.month), asc(mo.unitId)); if (!l.length) return '';
  const tail = l.some((v) => v.state === 'LOCKED') ? l.some((v) => v.state === 'SENT') ? 'mở khoá hoặc trả lại bảng' : 'mở khoá bảng' : 'trả lại bảng';
  return `Bảng chấm công ${l.map((v) => `tháng ${monthText(v.month)} của ${names.get(v.unitId)} đã ${v.state === 'LOCKED' ? 'khoá' : 'nộp'}`).join(', ')}. Hãy ${tail} trước, hoặc chọn ngày chuyển từ ${dmyy(`${addMonths(l.at(-1)!.month, 1)}-01`)}.`;
}
const monthText = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`, text = (l: Kept[]) => l.map((v) => `${dm(v.day)} ${v.codes.join('+') || 'ghi chú'}`).join(', '), cut = (l: Kept[], max: number) => l.length > max ? `${text(l.slice(0, max))} và ${l.length - max} ngày nữa` : text(l);
const unitsIn = (x: Move, l: Kept[]) => uniq([...(x.from ? [x.from] : []), x.to, ...l.map((v) => v.unitId)]);

export async function previewMove(db: Reader, x: Move): Promise<MovePreview> {
  const l = await keptOf(db, x), ids = unitsIn(x, l), names = await unitNames(db, ids);
  return { to: names.get(x.to) ?? '', days: l.map((v) => ({ day: v.day, codes: v.codes, note: v.note, unit: names.get(v.unitId) ?? '' })), duty: l.some((v) => v.duty), blocked: await shutOf(db, x, names, ids) };
}
/** Gọi khi đã khoá dòng người đó, nên không ai chấm chen vào giữa. Trả về câu thêm vào lời báo đã lưu. */
export async function carryMarks(tx: Tx, req: FastifyRequest, name: string, x: Move): Promise<string> {
  const { me } = sessionOf(req), l = await keptOf(tx, x), ids = unitsIn(x, l), names = await unitNames(tx, ids), now = monthOf(today());
  // Chỉ thử giữ cửa chứ không chờ: nơi chấm công giữ cửa trước rồi mới khoá dòng người, chờ ở đây là hai bên kẹt nhau.
  const gates = [...new Set([addMonths(now, -1), now, ...l.map((v) => monthOf(v.day))])].filter((v) => v >= monthOf(x.day)).sort();
  for (const u of ids) for (const g of gates) { const r = await tx.execute(sql`select pg_try_advisory_xact_lock_shared(${u}::int, ${Number(g.replace('-', ''))}::int) as ok`) as unknown as { rows: { ok: boolean }[] }; if (!r.rows[0]!.ok) throw new AppError(409, `Bảng chấm công tháng ${monthText(g)} của ${names.get(u)} đang được nộp hoặc khoá. Hãy thử lại sau ít giây.`); }
  const blocked = await shutOf(tx, x, names, ids); if (blocked) throw new AppError(409, blocked, { unitFrom: 'Chưa chuyển được từ ngày này' });
  if (!l.length) return '';
  await tx.update(m).set({ unitId: x.to }).where(and(eq(m.personId, x.personId), gte(m.day, x.day), ne(m.unitId, x.to))); await tx.update(n).set({ unitId: x.to }).where(and(eq(n.personId, x.personId), gte(n.day, x.day), ne(n.unitId, x.to)));
  const to = names.get(x.to)!, log: Entry[] = [], groups = new Map<string, Kept[]>(); for (const v of l) { const k = `${v.unitId}|${monthOf(v.day)}`, g = groups.get(k); if (g) g.push(v); else groups.set(k, [v]); }
  for (const [k, g] of groups) {
    const [u, month] = k.split('|') as [string, string], from = names.get(Number(u))!, summary = `${name} chuyển từ ${from} sang ${to} từ ${dmyy(x.day)}, mang theo ${g.length} ngày đã chấm: ${cut(g, 31)}`;
    for (const unitId of [Number(u), x.to]) log.push({ area: 'time', action: 'CARRY', entity: 'time_month', entityId: `${unitId}:${month}`, unitId, summary, before: Object.fromEntries(g.map((v) => [`${name} ${dm(v.day)}`, from])), after: Object.fromEntries(g.map((v) => [`${name} ${dm(v.day)}`, to])) });
  }
  await record(tx, req, ...log);
  // Người có quyền toàn viện không cần nhận thông báo của từng khoa một.
  const all = await holdersOf(tx, 'time.edit'), near = (await holdersOf(tx, 'time.edit', x.to)).filter((i) => !all.includes(i) && i !== x.personId);
  await notify(tx, near, { area: 'time', title: `${name} chuyển về ${to} từ ${dmyy(x.day)}`, body: `Dấu đã chấm ở ${[...new Set(l.map((v) => names.get(v.unitId)))].join(', ')} được mang theo: ${cut(l, 12)}. Hãy xem lại${l.some((v) => v.duty) ? ', nhất là ngày trực' : ''}.`, link: `/cham-cong?thang=${monthOf(l[0]!.day)}&donvi=${x.to}` }, me.id);
  return ` ${l.length} ngày đã chấm được mang theo sang ${to}.`;
}
