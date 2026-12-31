/** Nhập sổ phẫu thuật, thủ thuật xuất từ phần mềm bệnh viện: mỗi dòng thành một phiếu nháp, cái gì sổ không có hoặc chưa chắc thì để trống cho người dùng điền. */
import type { FastifyInstance } from 'fastify';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { z } from 'zod';
import type { PtttBookImport } from '@qlbs/contracts';
import { PTTT_ROLES, calculate, extraBase, extraItems, extraLines, foldKey, fromVnMinute, isTwin, parseClass, requestMoney, vnMinute, type PtttSibling } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, ptttCases as c, ptttFunds as f, ptttMembers as m, ptttServices as d, units as u } from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import { cellText } from '../lib/sheet.ts';
import { priceOf } from './cases.ts';
import { closedMonths, closedText, lockMonths } from './review.ts';
import { lockRules, ruleFor } from './rules.ts';
import { serviceOn } from './services.ts';
import { nameKey } from './summary.ts';

const MOST = 20_000, CHUNK = 400, vn = (n: number) => n.toLocaleString('vi-VN'), BAD = 'Không đọc được tệp. Hãy lưu lại dạng .xlsx rồi thử lại.';
/** Cột cần đọc và các cách sổ ghi tên cột, đã bỏ dấu. */
const COLS = {
  kcb: /^ma kcb$/, patient: /^ho ten (nguoi benh|benh nhan)$/, service: /^phuong phap (phau thuat|thu thuat|pt|tt|pt\/tt|phau thuat,? thu thuat)$/, at: /^ngay ?\/ ?gio( (tt|pt|pt\/tt))?$/, klass: /^loai (tt|pt|pt\/tt)$/,
  main: /^(pt|tt|pt\/tt|ptv|ttv) chinh$/, second: /^(pt|tt|pt\/tt|ptv|ttv) phu$/, sleep: /^gay me ?\/ ?te chinh$/, sleep2: /^gay me ?\/ ?te phu$/, tools: /^dung cu vien$/, helper: /^giup viec$/,
} as const;
type Key = keyof typeof COLS; const NEED: [Key, string][] = [['kcb', 'Mã KCB'], ['patient', 'Họ tên người bệnh'], ['service', 'Phương pháp thủ thuật'], ['at', 'Ngày/giờ TT'], ['main', 'PT Chính']];
interface Line { row: number; kcb: string; patient: string; service: string; at: string; klass: string; team: Record<'main' | 'second' | 'sleep' | 'sleep2' | 'tools' | 'helper', string> }

/** Phần mềm bệnh viện ghi đường dẫn trong tệp bằng dấu \ nên thư viện đọc ra tệp rỗng; đổi lại thành / rồi đọc. */
async function open(body: Buffer) {
  const zip = await JSZip.loadAsync(body), names = Object.keys(zip.files); let data = body;
  if (names.some((x) => x.includes('\\'))) { const out = new JSZip(); for (const x of names) if (!zip.files[x]!.dir) out.file(x.replaceAll('\\', '/'), await zip.files[x]!.async('nodebuffer')); data = await out.generateAsync({ type: 'nodebuffer' }); }
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(data as unknown as ArrayBuffer); return wb;
}
/** Giờ trong sổ là giờ Việt Nam: ô ngày của Excel, hoặc chữ dạng 29/12/2026 08:25. */
function minuteOf(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : new Date(Math.round(v.getTime() / 60_000) * 60_000).toISOString().slice(0, 16);
  const s = cellText(v), a = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[ ,]+(\d{1,2}):(\d{2})/.exec(s), b = /^(\d{1,2}):(\d{2})(?::\d{2})?[ ,]+(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s), l = a ? [a[3], a[2], a[1], a[4], a[5]] : b ? [b[5], b[4], b[3], b[1], b[2]] : null; if (!l) return null;
  const two = (x?: string) => x!.padStart(2, '0'), t = `${l[0]}-${two(l[1])}-${two(l[2])}T${two(l[3])}:${two(l[4])}`, on = new Date(`${t}:00Z`); return !Number.isNaN(on.getTime()) && on.toISOString().startsWith(t) ? t : null;
}
async function read(body: Buffer) {
  const wb = await open(body).catch(() => { throw new AppError(400, BAD); }), ws = wb.worksheets.find((x) => x.state === 'visible'); if (!ws) throw new AppError(400, BAD); if (ws.rowCount > MOST) throw new AppError(400, `Mỗi lần nhập tối đa ${vn(MOST)} dòng`);
  const text = (r: number, n: number) => cellText(ws.getRow(r).getCell(n).value).normalize('NFC').replace(/\s+/g, ' ').trim(), at = new Map<Key, number>(); let head = 0;
  // Trên dòng tên cột còn tên bệnh viện, tên sổ và khoảng ngày.
  for (let i = 1; i <= Math.min(ws.rowCount, 20) && !head; i++) { at.clear(); ws.getRow(i).eachCell((x, n) => { if (x.master !== x) return; const t = foldKey(text(i, n)); for (const k of Object.keys(COLS) as Key[]) if (!at.has(k) && COLS[k].test(t)) at.set(k, n); }); if (at.has('kcb') && at.has('patient')) head = i; }
  const miss = head ? NEED.filter(([k]) => !at.has(k)).map(([, x]) => x) : ['Mã KCB', 'Họ tên người bệnh']; if (miss.length) throw new AppError(400, `Tệp không đúng sổ phẫu thuật, thủ thuật: thiếu cột ${miss.join(', ')}`);
  const lines: Line[] = [], skipped: PtttBookImport['skipped'] = [], g = (i: number, k: Key) => { const n = at.get(k); return n ? text(i, n) : ''; };
  for (let i = head + 1; i <= ws.rowCount; i++) {
    // Dòng tên cột thứ hai và chỗ ký cuối sổ không có số thứ tự.
    if (!/^\d+$/.test(text(i, 1))) continue; const kcb = g(i, 'kcb'), patient = g(i, 'patient'), service = g(i, 'service'), when = minuteOf(ws.getRow(i).getCell(at.get('at')!).value), bad = !kcb || kcb.length > 50 ? 'Thiếu mã KCB' : !patient || patient.length > 200 ? 'Thiếu họ tên người bệnh' : !service || service.length > 1000 ? 'Thiếu tên phẫu thuật, thủ thuật' : !when ? 'Chưa đọc được ngày giờ' : ''; if (bad) { skipped.push({ row: i, text: bad }); continue; }
    const who = (k: Key) => g(i, k).slice(0, 150); lines.push({ row: i, kcb, patient, service, at: when!, klass: parseClass(g(i, 'klass')) ?? '', team: { main: who('main'), second: who('second'), sleep: who('sleep'), sleep2: who('sleep2'), tools: who('tools'), helper: who('helper') } });
  }
  if (!lines.length && !skipped.length) throw new AppError(400, 'Sổ không có dòng nào'); return { lines, skipped };
}
/** Bỏ phần ghi chú trong ngoặc tròn ở cuối tên, ví dụ "(Chưa bao gồm thuốc.)". */
const bare = (v: string) => { const s = v.trim(); if (!s.endsWith(')')) return s; let n = 0; for (let i = s.length - 1; i >= 0; i--) { if (s[i] === ')') n++; else if (s[i] === '(' && !--n) return s.slice(0, i).trim(); } return s; };

export function registerPtttBook(app: FastifyInstance, db: Db) {
  /** `save=0` chỉ đọc thử. `unitId` dùng cho ca chưa biết của khoa nào. */
  app.post('/api/pttt/cases/import', { preHandler: need('pttt.entry'), bodyLimit: 12 * 1_048_576 }, async (req): Promise<PtttBookImport> => {
    const { save, unitId: fallback } = parse(z.object({ save: z.enum(['0', '1']).default('0'), unitId: z.coerce.number().int().positive().optional() }), req.query), { me } = sessionOf(req); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx'); const { lines, skipped } = await read(req.body);
    return db.transaction(async (tx) => {
      // Giữ khoá của cả tháng để không ai lập phiếu xen vào giữa lúc dò trùng và lúc ghi.
      await lockMonths(tx, save === '1'); await lockRules(tx);
      const units = new Map((await tx.select({ id: u.id, name: u.name }).from(u).where(isNull(u.deletedAt))).map((x) => [x.id, x.name])), closed = await closedMonths(tx), sameName = new Map<string, Staff[]>(), byService = new Map<string, { id: number; klass: string }[]>(), rules = new Map<string, Awaited<ReturnType<typeof ruleFor>>>(), prices = new Map<string, Awaited<ReturnType<typeof serviceOn>>>();
      if (fallback && !units.has(fallback)) throw new AppError(400, 'Khoa không còn trong danh mục', { unitId: 'Chọn lại khoa' }); if (fallback && !canIn(me, 'pttt.entry', fallback)) throw new AppError(403, 'Bạn không được lập phiếu cho khoa này', { unitId: 'Chọn khoa của bạn' });
      for (const x of await tx.select({ id: p.id, name: p.fullName, code: p.staffCode, unitId: p.unitId }).from(p).where(and(eq(p.active, true), isNull(p.deletedAt)))) { const k = nameKey(x.name); sameName.set(k, [...(sameName.get(k) ?? []), x]); }
      for (const x of await tx.select({ id: d.id, name: d.name, klass: d.klass }).from(d).where(eq(d.active, true))) { const k = foldKey(x.name); byService.set(k, [...(byService.get(k) ?? []), x]); }
      const seen = new Map<string, (PtttSibling & { bookKey: string | null })[]>(), keys = [...new Set(lines.map((x) => foldKey(x.kcb)))]; for (let i = 0; i < keys.length; i += CHUNK) for (const x of await tx.select({ id: c.id, kcbKey: c.kcbKey, bookKey: c.bookKey, mode: c.mode, ref: c.ref, startAt: c.startAt, timed: c.timed, serviceHh: c.serviceHh, patient: c.patient, birth: c.birth, gender: c.gender }).from(c).where(and(inArray(c.kcbKey, keys.slice(i, i + CHUNK)), isNull(c.deletedAt)))) seen.set(x.kcbKey, [...(seen.get(x.kcbKey) ?? []), { ...x, startAt: vnMinute(x.startAt).slice(0, x.timed ? 16 : 10) }]);

      const names = new Map<string, { name: string; count: number; why: string }>(), lost = new Map<string, { name: string; count: number }>(), perUnit = new Map<number, number>(), rows: { x: typeof c.$inferInsert; team: Omit<typeof m.$inferInsert, 'caseId'>[]; funds: Omit<typeof f.$inferInsert, 'caseId'>[] }[] = []; let same = 0, other = 0, homeless = 0;
      /** Chỉ gắn khi đúng một người mang tên đó; trùng tên thì để người dùng chọn, không đoán theo khoa. */
      const find = (typed: string) => { const l = typed ? sameName.get(nameKey(typed)) ?? [] : []; return { typed, one: l.length === 1 ? l[0]! : null, home: l.length && l.every((x) => x.unitId === l[0]!.unitId) ? l[0]!.unitId : null, why: !typed || l.length === 1 ? '' : l.length ? `Có ${l.length} người cùng tên: ${l.map((x) => [x.code, units.get(x.unitId ?? 0)].filter(Boolean).join(', ') || 'chưa có khoa').join('; ')}` : 'Không có trong danh sách nhân sự' }; };
      const serviceAt = async (id: number, day: string) => { const k = `${id} ${day}`; let x = prices.get(k); if (!x) { x = await serviceOn(tx, id, day); prices.set(k, x); } return x; };
      for (const y of lines) {
        const day = y.at.slice(0, 10), key = foldKey(y.kcb), skip = (text: string) => { skipped.push({ row: y.row, text }); }; if (closed.has(day.slice(0, 7))) { skip(closedText(day.slice(0, 7))); continue; }
        const who = { main: find(y.team.main), second: find(y.team.second), sleep: find(y.team.sleep), sleep2: find(y.team.sleep2), tools: find(y.team.tools), helper: find(y.team.helper) }, home = who.main.home && units.has(who.main.home) ? who.main.home : null, unitId = home ?? fallback; if (!unitId) { homeless++; continue; } if (!canIn(me, 'pttt.entry', unitId)) { other++; continue; }
        // Tên đúng y trong danh mục; không có thì bỏ ghi chú trong ngoặc ở cuối, khi đó loại PT/TT cũng phải khớp.
        const full = byService.get(foldKey(y.service)) ?? [], short = full.length ? [] : (byService.get(foldKey(bare(y.service))) ?? []).filter((x) => !y.klass || !x.klass || x.klass === y.klass), hit = full.length ? full : short, s = hit.length === 1 ? await serviceAt(hit[0]!.id, day) : null;
        const bookKey = [key, foldKey(y.service), y.at].join('|'), near = seen.get(key) ?? [], me2: PtttSibling & { bookKey: string } = { id: 0, bookKey, mode: 'YEU_CAU', ref: '', startAt: y.at, serviceHh: s?.hh ?? '', patient: y.patient, birth: '', gender: '' };
        if (near.some((x) => x.bookKey === bookKey || (s && isTwin(me2, { ...x, id: x.id || -1 })))) { same++; continue; } if (near.some((x) => foldKey(x.patient) !== foldKey(y.patient))) { skip(`Mã KCB ${y.kcb} đã có phiếu mang họ tên khác`); continue; }
        let rule = rules.get(day); if (!rule) { rule = await ruleFor(tx, day); rules.set(day, rule); } const items = s ? extraItems(rule.config, s.section) : [], part = items.length > 0, item = items.length === 1 ? items[0]! : '', mode = part ? 'KHOAN' as const : 'YEU_CAU' as const, klass = y.klass || (s && !s.pending ? s.klass : '');
        // Dụng cụ viên và gây mê chỉ có chỗ ở ca hai khoa; danh mục ghi một khoa thì phần dư chuyển sang ghi chú.
        const more = [who.sleep, who.sleep2, who.tools, who.helper].some((x) => x.typed), deptCount = part || s?.depts === 1 ? 1 : s?.depts === 2 || more ? 2 : 1, last = who.tools.typed ? who.tools : who.helper, seat = [null, who.main, who.second, ...(deptCount === 2 ? [who.sleep, who.sleep2, last] : [])], left = [...(deptCount === 2 ? [] : [['Gây mê chính', who.sleep], ['Gây mê phụ', who.sleep2], ['Dụng cụ viên', who.tools]] as const), ...(deptCount === 2 && last === who.helper ? [] : [['Giúp việc', who.helper]] as const)].filter(([, x]) => x.typed);
        const partner = deptCount === 2 ? [who.sleep, who.sleep2, last].map((x) => x.one?.unitId).find((x) => x && x !== unitId && units.has(x)) ?? null : null, unitPrice = s ? part ? priceOf(s) : s.request : 0, money = part ? extraBase(extraLines(rule.config, s!.section, item), 1, unitPrice, null) : requestMoney(1, unitPrice, null, false), section = part ? s!.section : '';
        const sum = calculate(rule.config, { mode, method: 'CHI_TIET', deptCount, section, item, base: money.base, qty: 1, klass, filled: (i) => !!seat[i]?.one }), placed = new Set(sum.people.map((x) => x.position)), gone = seat.flatMap((x, i) => (x?.typed && !placed.has(i) ? [[PTTT_ROLES[i]!, x] as const] : []));
        const note = [...gone, ...left].map(([k, x]) => `${k}: ${x.typed}`).join('; ');
        for (const [i, x] of seat.entries()) if (x?.why && placed.has(i)) { const k = nameKey(x.typed), w = names.get(k) ?? { name: x.typed, count: 0, why: x.why }; w.count++; names.set(k, w); } if (!s) { const k = foldKey(y.service), w = lost.get(k) ?? { name: y.service, count: 0 }; w.count++; lost.set(k, w); }
        perUnit.set(unitId, (perUnit.get(unitId) ?? 0) + 1); seen.set(key, [...near, me2]); if (save !== '1') { rows.length++; continue; }
        rows.push({
          x: { kcb: y.kcb, kcbKey: key, patient: y.patient, timed: true, section, item, unitId, partnerUnitId: partner, deptCount, startAt: fromVnMinute(y.at), mode, method: 'CHI_TIET', serviceId: s?.id ?? null, serviceHh: s?.hh ?? '', serviceCode: s?.code ?? '', serviceName: s?.name ?? y.service, serviceGroup: s?.groupName ?? '', klass, qty: 1, unitPrice, price: money.price, cost: null, paid: 'CHO', base: money.base, peopleTotal: sum.peopleTotal, fundTotal: sum.fundTotal, allowanceTotal: sum.allowanceTotal, ruleId: rule.id, note: note && `Sổ phẫu thuật còn ghi ${note}`, bookKey, createdBy: me.id },
          team: sum.people.map((x) => { const w = seat[x.position]; return { position: x.position, personId: w?.one?.id ?? null, staffCode: w?.one?.code ?? '', name: w?.one?.name ?? w?.typed ?? '', percent: x.percent, amount: x.amount, allowance: x.allowance }; }), funds: sum.funds.map(({ name: _, ...x }) => ({ ...x, unitId: x.side ? partner ?? (part ? unitId : null) : unitId })),
        });
      }
      if (save === '1') {
        if (homeless) throw new AppError(400, `Còn ${vn(homeless)} dòng chưa biết của khoa nào. Chọn khoa cho các dòng này rồi lưu lại.`, { unitId: 'Chọn khoa' }); if (!rows.length) throw new AppError(400, 'Không có phiếu mới nào để lưu');
        for (let i = 0; i < rows.length; i += CHUNK) await put(tx, rows.slice(i, i + CHUNK));
        await record(tx, req, ...[...perUnit].map(([unitId, n]) => ({ area: 'pttt' as const, action: 'IMPORT' as const, entity: 'pttt-book', entityId: unitId, unitId, summary: `Nhập sổ phẫu thuật: lập ${vn(n)} phiếu nháp cho ${units.get(unitId)}` })));
      }
      return { message: `${save === '1' ? 'Đã lập' : 'Sẽ lập'} ${vn(rows.length)} phiếu nháp`, add: rows.length, same, other, homeless, units: [...perUnit].map(([id, n]) => ({ unit: units.get(id)!, rows: n })).sort((a, b) => b.rows - a.rows), names: [...names.values()].sort((a, b) => b.count - a.count).slice(0, 300), services: [...lost.values()].sort((a, b) => b.count - a.count).slice(0, 300), skipped: skipped.sort((a, b) => a.row - b.row).slice(0, 200), skippedTotal: skipped.length };
    });
  });
}
interface Staff { id: number; name: string; code: string; unitId: number | null }
/** Ghi một đợt phiếu kèm ê-kíp và quỹ; số phiếu đánh theo thứ tự lập như phiếu lập tay. */
async function put(tx: Tx, rows: { x: typeof c.$inferInsert; team: Omit<typeof m.$inferInsert, 'caseId'>[]; funds: Omit<typeof f.$inferInsert, 'caseId'>[] }[]) {
  const made = new Map((await tx.insert(c).values(rows.map((y) => y.x)).returning({ id: c.id, key: c.bookKey })).map((y) => [y.key, y.id])), ids = [...made.values()];
  await tx.update(c).set({ ref: sql`'PT' || lpad(${c.id}::text, greatest(6, length(${c.id}::text)), '0')` }).where(inArray(c.id, ids));
  const members = rows.flatMap((y) => y.team.map((w) => ({ ...w, caseId: made.get(y.x.bookKey!)! }))), funds = rows.flatMap((y) => y.funds.map((w) => ({ ...w, caseId: made.get(y.x.bookKey!)! })));
  if (members.length) await tx.insert(m).values(members); if (funds.length) await tx.insert(f).values(funds);
}
