/** Tiền theo yêu cầu, trọn gói của từng người, tách theo khoa và theo tháng: từ phiếu hoàn tất và từ danh sách khoa gửi. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, isNull, lt, lte, ne, or } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { PtttSumQuery, type Me, type PtttBlock, type PtttSum } from '@qlbs/contracts';
import { calculate, outerShares, vnMinute, type PtttConfig } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, ptttCases as c, ptttFunds as f, ptttMembers as m, ptttRules as r, ptttSheetRows as l, ptttSheets as s, units as u } from '../db/schema/index.ts';
import { idOf } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn, reachOf, within } from '../lib/reach.ts';
import { dayStart, today } from '../lib/text.ts';
import { sendFile } from '../print/pdf.ts';
import { assertOpen, lockMonths, mmyy, nextMonth } from './review.ts';
import { addTable, headOf, type Cell, type Column, type TableReport } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';

/** So tên có dấu: chỉ bỏ khác biệt về hoa thường, khoảng trắng và chỗ đặt dấu (hoà, hòa). "Hoa" và "Hoà" là hai tên khác nhau. */
export const nameKey = (v: string) => v.normalize('NFD').toLowerCase().replace(/([a-z\u031b\u0306\u0302]*)([\u0300\u0301\u0303\u0309\u0323])([a-z\u031b\u0306\u0302]*)/g, '$1$3$2').normalize('NFC').replace(/\s+/g, ' ').trim();
type Rule = { name: string; official: boolean; config: PtttConfig };
/** Bộ tỷ lệ của một bảng số liệu khoa: tháng đã chốt thì theo bản ghi lại lúc chốt, chưa thì theo bộ có hiệu lực đầu tháng. */
export function ruleOf(h: Pick<typeof s.$inferSelect, 'month' | 'rule'>, rules: (typeof r.$inferSelect)[]): Rule { const x = h.rule ?? rules.filter((y) => y.fromDay <= `${h.month}-01`).at(-1); if (!x) throw new AppError(400, `Chưa có bộ tỷ lệ cho tháng ${mmyy(h.month)}. Báo Kế hoạch tổng hợp.`); return x; }
/** Chia tiền một dòng số liệu khoa. Đã chốt thì lấy đúng số đã ghi, không tính lại. */
export function splitRow(x: typeof l.$inferSelect, rule: Rule) {
  const z = calculate(rule.config, { mode: 'YEU_CAU', method: x.method, deptCount: x.partnerUnitId ? 2 : 1, base: x.base });
  return { team: (x.money?.people ?? z.people.map((w) => w.amount)).map((amount, i) => ({ personId: x.team[i]?.personId ?? null, name: x.team[i]?.name ?? '', amount })), funds: (x.money?.funds ?? z.funds.map((w) => w.amount)).map((amount, side) => ({ unitId: side ? x.partnerUnitId : x.mainUnitId, amount })) };
}

export const fixed = (state: string) => state === 'DA_DUYET' || state === 'DA_CHOT', APPROVED = 'Số liệu tháng này đã duyệt. Cần sửa thì nhờ người duyệt trả lại.';
interface Pile { block: PtttBlock; groups: Map<string, { blank: number; fund: number }>; who: Map<string, { name: string; staffCode: string; unit: string; known: boolean; by: Map<string, number> }>; funds: Map<string, number>; outer: Map<string, number>; rules: Set<string> }
const add = <K>(map: Map<K, number>, k: K, n: number) => map.set(k, (map.get(k) ?? 0) + n);

export async function summarize(db: Db, me: Me, q: PtttSumQuery): Promise<PtttSum> {
  const now = today().slice(0, 7), a = q.from ?? q.to ?? now, b = q.to ?? a, [from, to] = a <= b ? [a, b] : [b, a], see = (['pttt.view', 'pttt.entry', 'pttt.review'] as const).map((x) => reachOf(me, x)), mine = (col: typeof c.unitId | typeof s.unitId) => (see.includes('ALL') ? undefined : or(...see.map((x) => within(x, col)))), one = (col: typeof c.unitId | typeof s.unitId) => and(mine(col), q.unitId ? eq(col, q.unitId) : undefined);
  const units = new Map((await db.select({ id: u.id, name: u.name, code: u.code, order: u.sortOrder }).from(u)).map((x) => [x.id, x])), rules = await db.select().from(r).orderBy(asc(r.fromDay));
  const piles = new Map<string, Pile>(), pile = (unitId: number, month: string) => {
    const k = `${month} ${unitId}`, old = piles.get(k); if (old) return old; const x = units.get(unitId);
    const y: Pile = { block: { unitId, unit: x?.name ?? '', code: x?.code ?? '', month, rows: 0, cases: 0, base: 0, named: 0, unnamed: 0, funds: [], outer: [], rule: '', official: true, sheetId: null, sheetState: null, returned: '', canEdit: canIn(me, 'pttt.entry', unitId), groups: [], unnamedBy: [], fundBy: [], people: [] }, groups: new Map(), who: new Map(), funds: new Map(), outer: new Map(), rules: new Set() }; piles.set(k, y); return y;
  };
  const staff = new Map<number, { name: string; staffCode: string; unit: string }>(), learn = async (ids: number[]) => { const want = [...new Set(ids)].filter((x) => !staff.has(x)); if (want.length) for (const x of await db.select({ id: p.id, name: p.fullName, staffCode: p.staffCode, unitId: p.unitId }).from(p).where(inArray(p.id, want))) staff.set(x.id, { name: x.name, staffCode: x.staffCode, unit: units.get(x.unitId ?? 0)?.name ?? '' }); };
  const put = (y: Pile, group: string, base: number, rule: Rule, mode: 'YEU_CAU' | 'GOI' | 'KHOAN', by: { section: string; item: string; qty: number } | undefined, team: { personId: number | null; name: string; amount: number }[], funds: { unitId: number | null; amount: number }[]) => {
    const g = y.groups.get(group) ?? { blank: 0, fund: 0 }; y.groups.set(group, g); y.block.base += base; y.rules.add(rule.name); if (!rule.official) y.block.official = false; for (const x of outerShares(rule.config, mode, base, by)) add(y.outer, x.name, x.amount);
    for (const x of team) {
      if (!x.amount) continue; if (!x.personId && !x.name) { g.blank += x.amount; y.block.unnamed += x.amount; continue; }
      const k = x.personId ? `#${x.personId}` : nameKey(x.name), z = staff.get(x.personId ?? 0), w = y.who.get(k) ?? { name: z?.name ?? x.name, staffCode: z?.staffCode ?? '', unit: z?.unit ?? '', known: !!x.personId, by: new Map<string, number>() }; y.who.set(k, w); add(w.by, group, x.amount); y.block.named += x.amount;
    }
    for (const x of funds) { g.fund += x.amount; add(y.funds, units.get(x.unitId ?? 0)?.name ?? 'Chưa chọn khoa', x.amount); }
  };

  const sheets = await db.select().from(s).where(and(gte(s.month, from), lte(s.month, to), one(s.unitId))), rows = sheets.length ? await db.select().from(l).where(inArray(l.sheetId, sheets.map((x) => x.id))).orderBy(asc(l.id)) : []; await learn(rows.flatMap((x) => x.team.flatMap((y) => y.personId ?? []))); const sheet = new Map(sheets.map((x) => [x.id, x]));
  for (const x of rows) {
    const h = sheet.get(x.sheetId)!, y = pile(h.unitId, h.month), rule = ruleOf(h, rules), z = splitRow(x, rule); y.block.sheetId = h.id; y.block.sheetState = h.state; y.block.returned = h.returned; if (fixed(h.state)) y.block.canEdit = false; y.block.rows++; put(y, x.groupName, x.base, rule, 'YEU_CAU', undefined, z.team, z.funds);
  }
  /** Phiếu lấy đúng số tiền đã lưu lúc hoàn tất. Phụ cấp PT/TT không phải tiền theo yêu cầu nên không vào bảng này. */
  const cases = await db.select({ c, r }).from(c).innerJoin(r, eq(r.id, c.ruleId)).where(and(ne(c.state, 'NHAP'), isNull(c.deletedAt), ne(c.mode, 'PHU_CAP'), gte(c.startAt, dayStart(`${from}-01`)), lt(c.startAt, dayStart(`${nextMonth(to)}-01`)), one(c.unitId))).orderBy(asc(c.serviceName), asc(c.id)), ids = cases.map((x) => x.c.id);
  const [members, funds] = ids.length ? await Promise.all([db.select().from(m).where(inArray(m.caseId, ids)), db.select().from(f).where(inArray(f.caseId, ids))]) : [[], []], of = <T extends { caseId: number }>(all: T[]) => { const map = new Map<number, T[]>(); for (const x of all) map.set(x.caseId, [...(map.get(x.caseId) ?? []), x]); return map; }, team = of(members), fund = of(funds); await learn(members.flatMap((x) => x.personId ?? []));
  for (const { c: x, r: rule } of cases) { const y = pile(x.unitId, vnMinute(x.startAt).slice(0, 7)); y.block.cases++; put(y, x.serviceName, x.base, rule, x.mode as 'YEU_CAU' | 'GOI' | 'KHOAN', x, team.get(x.id) ?? [], fund.get(x.id) ?? []); }

  const blocks = [...piles.values()].map(({ block: x, groups, who, funds: g, outer, rules: names }): PtttBlock => {
    const keys = [...groups.keys()], list = (map: Map<string, number>) => [...map].map(([name, amount]) => ({ name, amount }));
    return { ...x, rule: [...names].join(', '), groups: keys, unnamedBy: keys.map((k) => groups.get(k)!.blank), fundBy: keys.map((k) => groups.get(k)!.fund), funds: list(g), outer: list(outer), people: apart([...who.values()]).map(({ by, ...w }) => ({ ...w, total: [...by.values()].reduce((n, v) => n + v, 0), by: keys.map((k) => by.get(k) ?? 0) })).sort((v, w) => w.total - v.total || v.name.localeCompare(w.name, 'vi')) };
  });
  return { from, to, blocks: blocks.sort((x, y) => x.month.localeCompare(y.month) || (units.get(x.unitId)?.order ?? 0) - (units.get(y.unitId)?.order ?? 0) || x.code.localeCompare(y.code, 'vi')) };
}

/** Hai người trùng tên trong một bảng thì ghi thêm khoa, cùng khoa thì thêm mã, để biết tiền của ai. */
const apart = <T extends { name: string; staffCode: string; unit: string; known: boolean }>(all: T[]): T[] => all.map((x) => { const same = all.filter((y) => nameKey(y.name) === nameKey(x.name)); return same.length < 2 ? x : { ...x, name: `${x.name} (${x.known ? [x.unit, same.some((y) => y !== x && y.unit === x.unit) ? x.staffCode : ''].filter(Boolean).join(', ') || 'chưa có khoa' : 'chưa khớp nhân sự'})` }; });
const text = (key: string, label: string, width: number): Column => ({ key, label, type: 'text', width }), coin = (key: string, label: string, width = 17): Column => ({ key, label, type: 'money', width }), total = (rows: Record<string, Cell>[], keys: string[]) => Object.fromEntries(keys.map((k) => [k, rows.reduce((n, x) => n + Number(x[k] ?? 0), 0)]));
const source = (x: Pick<PtttBlock, 'official'>) => (x.official ? '' : ' Số tạm tính theo tỷ lệ dự thảo, chưa phải số chi chính thức.');
/** Một trang của một khoa trong một tháng: mỗi người một dòng, mỗi nhóm kỹ thuật có trong tháng một cột. */
export function blockReport(x: PtttBlock): TableReport {
  const cols = x.groups.map((_, i) => `g${i}`), cells = (by: number[]) => Object.fromEntries(cols.map((k, i) => [k, by[i] || null])), rows: Record<string, Cell>[] = x.people.map((w, i) => ({ no: i + 1, name: w.name, total: w.total, ...cells(w.by) }));
  const all = total(rows, ['total', ...cols]), more = (n: number, by: number[]) => { all.total! += n; cols.forEach((k, i) => { all[k]! += by[i]!; }); }; if (rows.length) rows.push({ no: null, name: `Cộng ${x.people.length} người có tên`, ...all });
  if (x.unnamed) { more(x.unnamed, x.unnamedBy); rows.push({ no: null, name: 'Chưa ghi tên', total: x.unnamed, ...cells(x.unnamedBy) }); } const fund = x.funds.reduce((n, v) => n + v.amount, 0); if (fund) { more(fund, x.fundBy); rows.push({ no: null, name: 'Quỹ khoa', total: fund, ...cells(x.fundBy) }); }
  return { title: `${x.unit}: tiền từng cá nhân tháng ${mmyy(x.month)}`, note: `Đơn vị: đồng. Dòng Chưa ghi tên là các vị trí khoa chưa ghi người, gồm cả tư vấn.${source(x)}`, columns: [{ key: 'no', label: 'TT', type: 'number', width: 6 }, text('name', 'Họ tên', 28), coin('total', 'Tổng'), ...x.groups.map((g, i) => coin(cols[i]!, g))], rows, total: all };
}
export async function summaryXlsx(d: PtttSum, h: ReturnType<typeof headOf>) {
  const wb = new ExcelJS.Workbook(), used = new Set<string>(), outer = [...new Set(d.blocks.flatMap((x) => x.outer.map((y) => y.name)))], span = d.from === d.to ? `tháng ${mmyy(d.from)}` : `tháng ${mmyy(d.from)} đến ${mmyy(d.to)}`;
  const rows = d.blocks.map((x) => ({ month: mmyy(x.month), unit: x.unit, rows: x.rows + x.cases, base: x.base, named: x.named, unnamed: x.unnamed, fund: x.funds.reduce((n, v) => n + v.amount, 0), ...Object.fromEntries(outer.map((o, i) => [`o${i}`, x.outer.find((y) => y.name === o)?.amount ?? 0])) }));
  addTable(wb, 'Tổng hợp', { title: `Tổng hợp tiền dịch vụ kỹ thuật theo yêu cầu, ${span}`, note: `Đơn vị: đồng.${source({ official: d.blocks.every((x) => x.official) })}`, columns: [text('month', 'Tháng', 11), text('unit', 'Khoa', 30), { key: 'rows', label: 'Số ca', type: 'number', width: 10 }, coin('base', 'Tiền đem chia'), coin('named', 'Cho người có tên'), coin('unnamed', 'Chưa ghi tên'), coin('fund', 'Quỹ khoa'), ...outer.map((o, i) => coin(`o${i}`, o))], rows, total: rows.length ? total(rows, ['rows', 'base', 'named', 'unnamed', 'fund', ...outer.map((_, i) => `o${i}`)]) : {} }, h);
  for (const x of d.blocks) { const base = `${x.code || x.unit} T${Number(x.month.slice(5))}-${x.month.slice(0, 4)}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 26); let name = base; for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`; used.add(name.toLowerCase()); addTable(wb, name, blockReport(x), h); }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function registerPtttSummary(app: FastifyInstance, db: Db, conf: Settings) {
  const see = { preHandler: need('pttt.view', 'pttt.entry', 'pttt.review') };
  app.get('/api/pttt/summary', see, async (req): Promise<PtttSum> => summarize(db, sessionOf(req).me, parse(PtttSumQuery, req.query)));
  app.get('/api/pttt/summary/xlsx', see, async (req, reply) => { const d = await summarize(db, sessionOf(req).me, parse(PtttSumQuery, req.query)); return sendFile(reply, 'xlsx', `Tiền PT-TT theo khoa ${d.from}${d.to === d.from ? '' : ` đến ${d.to}`}`, await summaryXlsx(d, headOf(await conf.all()))); });
  app.delete('/api/pttt/sheets/:id', { preHandler: need('pttt.entry') }, async (req) => {
    const id = idOf(req), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      const [x] = (await lockMonths(tx), await tx.select({ s, unit: u.name }).from(s).innerJoin(u, eq(u.id, s.unitId)).where(eq(s.id, id)).for('update', { of: s })); if (!x) throw new AppError(404, 'Không tìm thấy bảng số liệu này'); if (!canIn(me, 'pttt.entry', x.s.unitId)) throw new AppError(403, 'Bạn không được sửa số liệu của khoa này');
      await assertOpen(tx, x.s.month); if (fixed(x.s.state)) throw new AppError(409, APPROVED); await tx.delete(s).where(eq(s.id, id)); await record(tx, req, { area: 'pttt', action: 'DELETE', entity: 'pttt-sheet', entityId: id, unitId: x.s.unitId, summary: `Xoá số liệu PT/TT tháng ${mmyy(x.s.month)} của ${x.unit}` }); return { message: `Đã xoá số liệu tháng ${mmyy(x.s.month)} của ${x.unit}` };
    });
  });
}
