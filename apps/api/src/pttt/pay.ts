/** Bảng chi toàn viện của một tháng và việc chốt tháng. Chỉ tính phần đã duyệt. */
import type { FastifyInstance } from 'fastify';
import { aliasedTable, and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { PtttPayClose, PtttPayOpen, PtttPayQuery, type Me, type PtttPay } from '@qlbs/contracts';
import { outerShares, today, vnMinute } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, ptttCases as c, ptttFunds as f, ptttMembers as m, ptttMonths as k, ptttRules as r, ptttSheetRows as l, ptttSheets as s, units as u } from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { can } from '../lib/reach.ts';
import { sendFile } from '../print/pdf.ts';
import { addTable, headOf, type Cell, type Column } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import { closedMonths, inMonth, lockMonths, mmyy } from './review.ts';
import { nameKey, ruleOf, splitRow } from './summary.ts';

type Kind = 'request' | 'pack' | 'other' | 'allowance'; const KIND = { YEU_CAU: 'request', GOI: 'pack', KHOAN: 'other', PHU_CAP: 'allowance', /** Không tới được đây vì chưa chọn hình thức thì chưa hoàn tất. */ CHUA_CHON: 'other' } as const, vn = (n: number) => n.toLocaleString('vi-VN');
const ready = inArray(c.state, ['DA_DUYET', 'DA_CHOT']), readySheet = inArray(s.state, ['DA_DUYET', 'DA_CHOT']);

export async function payOf(db: Db | Tx, me: Me, month: string): Promise<PtttPay> {
  const who = new Map<string, Omit<PtttPay['people'][number], 'total'> & { unitId: number | null }>(), blank = new Map<number, number>(), funds = new Map<number, number>(), units = new Map((await db.select({ id: u.id, name: u.name, order: u.sortOrder }).from(u)).map((x) => [x.id, x])), staff = new Map<number, { name: string; code: string; unitId: number | null }>(); const outer = new Map<string, number>(); let official = true, income = 0, paid = 0;
  /** Quỹ bệnh viện nhận phần của mình ở mỗi ca, và chi phụ cấp PT/TT. */
  const share = (all: ReturnType<typeof outerShares>) => { for (const x of all) { if (x.hospital) income += x.amount; else if (x.amount) outer.set(x.name, (outer.get(x.name) ?? 0) + x.amount); } };
  const add = (map: Map<number, number>, id: number | null, n: number) => { if (n) map.set(id ?? 0, (map.get(id ?? 0) ?? 0) + n); };
  /** Người chưa khớp nhân sự thì gộp theo tên trong từng khoa gửi, không coi hai khoa ghi cùng tên là một người. */
  const put = (kind: Kind, home: number, team: { personId: number | null; name: string; amount: number }[]) => { for (const x of team) { if (!x.amount) continue; if (!x.personId && !x.name) { add(blank, home, x.amount); continue; } const key = x.personId ? `#${x.personId}` : `${home} ${nameKey(x.name)}`, z = staff.get(x.personId ?? 0), unitId = x.personId ? z?.unitId ?? null : home, w = who.get(key) ?? { name: z?.name ?? x.name, staffCode: z?.code ?? '', unit: units.get(unitId ?? 0)?.name ?? '', unitId, known: !!x.personId, request: 0, pack: 0, other: 0, allowance: 0 }; w[kind] += x.amount; who.set(key, w); } };
  const sheets = await db.select().from(s).where(and(eq(s.month, month), readySheet)), rows = sheets.length ? await db.select().from(l).where(inArray(l.sheetId, sheets.map((x) => x.id))).orderBy(asc(l.id)) : [], rules = await db.select().from(r).orderBy(asc(r.fromDay)), of = new Map(sheets.map((x) => [x.id, x]));
  const cases = await db.select({ id: c.id, mode: c.mode, unitId: c.unitId, base: c.base, qty: c.qty, section: c.section, item: c.item, config: r.config, official: r.official }).from(c).innerJoin(r, eq(r.id, c.ruleId)).where(and(ready, isNull(c.deletedAt), inMonth(month))), ids = cases.map((x) => x.id), one = new Map(cases.map((x) => [x.id, x]));
  const members = ids.length ? await db.select().from(m).where(inArray(m.caseId, ids)).orderBy(asc(m.id)) : [], shares = ids.length ? await db.select().from(f).where(inArray(f.caseId, ids)) : [];
  const want = [...new Set([...rows.flatMap((x) => x.team.flatMap((y) => y.personId ?? [])), ...members.flatMap((x) => x.personId ?? [])])]; if (want.length) for (const x of await db.select({ id: p.id, name: p.fullName, code: p.staffCode, unitId: p.unitId }).from(p).where(inArray(p.id, want))) staff.set(x.id, x);
  for (const x of rows) { const h = of.get(x.sheetId)!, rule = ruleOf(h, rules), z = splitRow(x, rule); if (!rule.official) official = false; put('request', h.unitId, z.team); for (const y of z.funds) add(funds, y.unitId, y.amount); share(outerShares(rule.config, 'YEU_CAU', x.base)); }
  for (const x of cases) share(outerShares(x.config, x.mode, x.base, x));
  for (const x of members) { const y = one.get(x.caseId)!; if (!y.official) official = false; put(KIND[y.mode], y.unitId, [x]); if (x.allowance) put('allowance', y.unitId, [{ ...x, amount: x.allowance }]); paid += y.mode === 'PHU_CAP' ? x.amount : x.allowance; } for (const x of shares) add(funds, x.unitId, x.amount);
  const by = aliasedTable(p, 'by'), un = aliasedTable(p, 'un'), log = await db.select({ k, by: by.fullName, un: un.fullName }).from(k).leftJoin(by, eq(by.id, k.closedBy)).leftJoin(un, eq(un.id, k.openedBy)).where(eq(k.month, month)).orderBy(desc(k.id)), closed = !!log[0] && !log[0].k.openedAt;
  const [n] = await db.select({ waiting: sql<number>`count(*) filter (where ${c.state} = 'HOAN_TAT')::int`, drafts: sql<number>`count(*) filter (where ${c.state} = 'NHAP')::int` }).from(c).where(and(isNull(c.deletedAt), inMonth(month))), left = await db.select({ unit: u.name, state: s.state }).from(s).innerJoin(u, eq(u.id, s.unitId)).where(and(eq(s.month, month), inArray(s.state, ['HOAN_TAT', 'NHAP']))).orderBy(asc(u.sortOrder));
  const rank = (id: number | null) => units.get(id ?? 0)?.order ?? 1e9, list = (map: Map<number, number>) => [...map].sort(([a], [b]) => rank(a) - rank(b) || a - b).map(([id, amount]) => ({ unit: units.get(id)?.name ?? 'Chưa chọn khoa', amount })), people = [...who.values()].sort((a, b) => rank(a.unitId) - rank(b.unitId) || a.unit.localeCompare(b.unit, 'vi') || a.name.localeCompare(b.name, 'vi') || a.staffCode.localeCompare(b.staffCode)).map(({ unitId: _, ...x }) => ({ ...x, total: x.request + x.pack + x.other + x.allowance })), sum = (x: { amount: number }[]) => x.reduce((a, b) => a + b.amount, 0);
  const unnamed = list(blank), fund = list(funds), named = people.reduce((a, x) => a + x.total, 0), ended = month < today().slice(0, 7), any = sheets.length + cases.length > 0;
  return { month, closed, official, cases: cases.length + rows.length, people, unnamed, funds: fund, outer: [...outer].map(([name, amount]) => ({ name, amount })), hospital: { income, allowance: paid, left: income - paid }, totals: { named, unnamed: sum(unnamed), funds: sum(fund), all: named + sum(unnamed) + sum(fund) }, waiting: n!.waiting, drafts: n!.drafts, sheetsWaiting: left.filter((x) => x.state === 'HOAN_TAT').map((x) => x.unit), sheetsReturned: left.filter((x) => x.state === 'NHAP').map((x) => x.unit),
    log: log.map((x) => ({ closedAt: x.k.closedAt.toISOString(), closedBy: x.by ?? '', openedAt: x.k.openedAt?.toISOString() ?? null, openedBy: x.un ?? '', reason: x.k.reason })), ended, can: { close: can(me, 'pttt.close') && !closed && ended && any && !n!.waiting && !left.length, reopen: can(me, 'pttt.reopen') && closed } };
}

export async function payXlsx(d: PtttPay, h: ReturnType<typeof headOf>) {
  const wb = new ExcelJS.Workbook(), coin = (key: string, label: string): Column => ({ key, label, type: 'money', width: 17 }), text = (key: string, label: string, width: number): Column => ({ key, label, type: 'text', width }), top = d.log[0], note = `Đơn vị: đồng. ${d.closed ? `Đã chốt lúc ${vnMinute(new Date(top!.closedAt)).split('T').reverse().join(' ngày ')}, người chốt ${top!.closedBy}.` : 'Chưa chốt tháng, số còn có thể thay đổi.'}${d.official ? '' : ' Số tạm tính theo tỷ lệ dự thảo, chưa phải số chi chính thức.'}`;
  const sum = (rows: Record<string, Cell>[], keys: string[]) => Object.fromEntries(keys.map((x) => [x, rows.reduce((n, y) => n + Number(y[x] ?? 0), 0)])), rows = d.people.map((x, i) => ({ no: i + 1, code: x.staffCode, name: x.name, unit: x.known ? x.unit : `${x.unit} (chưa khớp nhân sự)`, request: x.request || null, pack: x.pack || null, other: x.other || null, allowance: x.allowance || null, total: x.total })), other = [...d.funds.map((x) => ({ unit: x.unit, what: 'Quỹ khoa', amount: x.amount })), ...d.unnamed.map((x) => ({ unit: x.unit, what: 'Chưa ghi tên người nhận', amount: x.amount }))];
  addTable(wb, 'Bảng chi cá nhân', { title: `Bảng chi tiền phẫu thuật, thủ thuật tháng ${mmyy(d.month)}`, note, columns: [{ key: 'no', label: 'TT', type: 'number', width: 6 }, text('code', 'Mã nhân viên', 14), text('name', 'Họ tên', 28), text('unit', 'Khoa, phòng', 30), coin('request', 'Theo yêu cầu'), coin('pack', 'Trọn gói'), coin('other', 'Theo mục'), coin('allowance', 'Phụ cấp PT/TT'), coin('total', 'Tổng')], rows, total: rows.length ? sum(rows, ['request', 'pack', 'other', 'allowance', 'total']) : {} }, h);
  addTable(wb, 'Quỹ khoa', { title: `Quỹ khoa và phần chưa ghi tên tháng ${mmyy(d.month)}`, note, columns: [text('unit', 'Khoa, phòng', 34), text('what', 'Khoản', 28), coin('amount', 'Số tiền')], rows: other, total: other.length ? sum(other, ['amount']) : {} }, h);
  const share = [{ what: 'Quỹ bệnh viện: phần được chia', amount: d.hospital.income }, { what: 'Quỹ bệnh viện: đã chi phụ cấp PT/TT', amount: -d.hospital.allowance }, { what: 'Quỹ bệnh viện: còn lại', amount: d.hospital.left }, ...d.outer.map((x) => ({ what: x.name, amount: x.amount }))];
  addTable(wb, 'Quỹ bệnh viện', { title: `Quỹ bệnh viện và phần của các ban, phòng tháng ${mmyy(d.month)}`, note, columns: [text('what', 'Nơi nhận', 44), coin('amount', 'Số tiền')], rows: share, total: {} }, h);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function registerPtttPay(app: FastifyInstance, db: Db, conf: Settings) {
  const see = { preHandler: need('pttt.pay', 'pttt.close', 'pttt.reopen') }, monthIn = (q: unknown) => parse(PtttPayQuery, q).month ?? today().slice(0, 7);
  app.get('/api/pttt/pay', see, async (req): Promise<PtttPay> => payOf(db, sessionOf(req).me, monthIn(req.query)));
  app.get('/api/pttt/pay/xlsx', see, async (req, reply) => { const d = await payOf(db, sessionOf(req).me, monthIn(req.query)); return sendFile(reply, 'xlsx', `Bảng chi PT-TT ${d.month}`, await payXlsx(d, headOf(await conf.all()))); });
  /** Ghi lại tiền từng dòng số liệu khoa và bộ tỷ lệ đã dùng; phiếu thì đã có tiền sẵn từ lúc hoàn tất. */
  app.post('/api/pttt/pay/close', { preHandler: need('pttt.close') }, async (req) => {
    const y = parse(PtttPayClose, req.body), { me } = sessionOf(req), { month } = y;
    return db.transaction(async (tx) => {
      await lockMonths(tx, true); if ((await closedMonths(tx)).has(month)) throw new AppError(409, `Tháng ${mmyy(month)} đã chốt rồi`); const d = await payOf(tx, me, month);
      if (!d.ended) throw new AppError(400, 'Tháng này chưa kết thúc nên chưa chốt được');
      const left = [d.waiting && `${vn(d.waiting)} phiếu chờ duyệt`, d.sheetsWaiting.length && `số liệu chờ duyệt của ${d.sheetsWaiting.join(', ')}`, d.sheetsReturned.length && `số liệu bị trả lại của ${d.sheetsReturned.join(', ')}`].filter(Boolean); if (left.length) throw new AppError(409, `Chưa chốt được, còn ${left.join('; ')}`);
      if (!d.cases) throw new AppError(400, 'Tháng này chưa có gì được duyệt');
      if (d.totals.all !== y.total) throw new AppError(409, 'Số tiền vừa thay đổi so với bảng đang xem. Hãy tải lại trang, kiểm tra rồi chốt.');
      const rules = await tx.select().from(r).orderBy(asc(r.fromDay)); for (const h of await tx.select().from(s).where(and(eq(s.month, month), eq(s.state, 'DA_DUYET')))) {
        const rule = ruleOf(h, rules), money = (await tx.select().from(l).where(eq(l.sheetId, h.id))).map((x) => { const z = splitRow(x, rule); return { id: x.id, money: { people: z.team.map((w) => w.amount), funds: z.funds.map((w) => w.amount) } }; });
        for (let i = 0; i < money.length; i += 1000) await tx.execute(sql`update pttt_sheet_rows r set money = v.money from jsonb_to_recordset(${JSON.stringify(money.slice(i, i + 1000))}::jsonb) as v(id int, money jsonb) where r.id = v.id`);
        await tx.update(s).set({ state: 'DA_CHOT', rule: { name: rule.name, official: rule.official, config: rule.config } }).where(eq(s.id, h.id));
      }
      await tx.update(c).set({ state: 'DA_CHOT', updatedAt: new Date() }).where(and(eq(c.state, 'DA_DUYET'), isNull(c.deletedAt), inMonth(month))); await tx.insert(k).values({ month, peopleTotal: d.totals.named + d.totals.unnamed, fundTotal: d.totals.funds, closedBy: me.id });
      await record(tx, req, { area: 'pttt', action: 'CLOSE_MONTH', entity: 'pttt-month', entityId: month, summary: `Chốt bảng chi PT/TT tháng ${mmyy(month)}: ${vn(d.people.length)} người, tổng ${vn(d.totals.all)} đ` }); return { message: `Đã chốt tháng ${mmyy(month)}` };
    });
  });
  app.post('/api/pttt/pay/open', { preHandler: need('pttt.reopen') }, async (req) => {
    const { month, reason } = parse(PtttPayOpen, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      await lockMonths(tx, true); const [x] = await tx.update(k).set({ openedBy: me.id, openedAt: new Date(), reason }).where(and(eq(k.month, month), isNull(k.openedAt))).returning(); if (!x) throw new AppError(409, `Tháng ${mmyy(month)} chưa chốt`);
      const l1 = await tx.update(s).set({ state: 'DA_DUYET', rule: null }).where(and(eq(s.month, month), eq(s.state, 'DA_CHOT'))).returning({ id: s.id }); if (l1.length) await tx.update(l).set({ money: null }).where(inArray(l.sheetId, l1.map((y) => y.id)));
      await tx.update(c).set({ state: 'DA_DUYET', updatedAt: new Date() }).where(and(eq(c.state, 'DA_CHOT'), inMonth(month))); await record(tx, req, { area: 'pttt', action: 'OPEN_MONTH', entity: 'pttt-month', entityId: month, summary: `Mở lại tháng ${mmyy(month)} của PT/TT, tổng đã chốt ${vn(x.peopleTotal + x.fundTotal)} đ. Lý do: ${reason}` }); return { message: `Đã mở lại tháng ${mmyy(month)}` };
    });
  });
}
