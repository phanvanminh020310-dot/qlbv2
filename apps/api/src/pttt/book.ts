/** Nhập sổ phẫu thuật, thủ thuật xuất từ phần mềm bệnh viện: mỗi dòng thành một phiếu nháp, cái gì sổ không có hoặc chưa chắc thì để trống cho người dùng điền. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { z } from 'zod';
import type { PtttBookImport } from '@qlbs/contracts';
import { foldKey, fromVnMinute, isTwin, parseClass, vnMinute, type PtttSibling } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, ptttCases as c, ptttMembers as m, ptttServices as d, units as u } from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import { cellText } from '../lib/sheet.ts';
import { closedMonths, closedText, lockMonths } from './review.ts';
import { FROM } from './cases.ts';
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
      const seen = new Map<string, Near[]>(), keys = [...new Set(lines.map((x) => foldKey(x.kcb)))]; for (let i = 0; i < keys.length; i += CHUNK) for (const x of await tx.select({ c, origin: FROM }).from(c).where(and(inArray(c.kcbKey, keys.slice(i, i + CHUNK)), isNull(c.deletedAt))).orderBy(asc(c.id))) { const o = x.c; seen.set(o.kcbKey, [...(seen.get(o.kcbKey) ?? []), { id: o.id, mode: o.mode, ref: o.ref, serviceHh: o.serviceHh, patient: o.patient, birth: o.birth, gender: o.gender, bookKey: o.bookKey, startAt: vnMinute(o.startAt).slice(0, o.timed ? 16 : 10), old: { x: o, open: o.state === 'NHAP' && x.origin === 'SO' && !closed.has(vnMinute(o.startAt).slice(0, 7)), team: [] } }]); }
      const olds = new Map([...seen.values()].flat().flatMap((x) => (x.old ? [[x.id, x.old] as const] : []))), ids = [...olds.keys()]; for (let i = 0; i < ids.length; i += CHUNK) for (const { caseId, ...w } of await tx.select({ caseId: m.caseId, position: m.position, personId: m.personId, staffCode: m.staffCode, name: m.name }).from(m).where(inArray(m.caseId, ids.slice(i, i + CHUNK))).orderBy(asc(m.position))) olds.get(caseId)!.team.push(w);
      const { hits, stale } = pair(lines, seen), pending = new Set([...hits.values()].filter((x) => x.old!.open).map((x) => x.id)), odd: PtttBookImport['odd'] = [];

      const names = new Map<string, { name: string; count: number; why: string }>(), lost = new Map<string, { name: string; count: number }>(), perUnit = new Map<number, number>(), rows: Draft[] = [], over: (Draft & { old: Old })[] = [], perOver = new Map<number, number>(); let same = 0, kept = 0, other = 0, homeless = 0;
      /** Chỉ gắn khi đúng một người mang tên đó; trùng tên thì để người dùng chọn, không đoán theo khoa. */
      const find = (typed: string) => { const l = typed ? sameName.get(nameKey(typed)) ?? [] : []; return { typed, one: l.length === 1 ? l[0]! : null, home: l.length && l.every((x) => x.unitId === l[0]!.unitId) ? l[0]!.unitId : null, why: !typed || l.length === 1 ? '' : l.length ? `Có ${l.length} người cùng tên: ${l.map((x) => [x.code, units.get(x.unitId ?? 0)].filter(Boolean).join(', ') || 'chưa có khoa').join('; ')}` : 'Không có trong danh sách nhân sự' }; };
      const serviceAt = async (id: number, day: string) => { const k = `${id} ${day}`; let x = prices.get(k); if (!x) { x = await serviceOn(tx, id, day); prices.set(k, x); } return x; };
      for (const y of lines) {
        const day = y.at.slice(0, 10), key = foldKey(y.kcb), skip = (text: string) => { skipped.push({ row: y.row, text }); }; if (closed.has(day.slice(0, 7))) { skip(closedText(day.slice(0, 7))); continue; }
        const who = { main: find(y.team.main), second: find(y.team.second), sleep: find(y.team.sleep), sleep2: find(y.team.sleep2), tools: find(y.team.tools), helper: find(y.team.helper) }, home = who.main.home && units.has(who.main.home) ? who.main.home : null, hit = hits.get(y), old = hit?.old, unitId = home ?? old?.x.unitId ?? fallback; if (!unitId) { homeless++; continue; } if (!canIn(me, 'pttt.entry', unitId) || (old && !canIn(me, 'pttt.entry', old.x.unitId))) { other++; continue; }
        // Phiếu khoa đã sửa, đã hoàn tất thì không đè; sổ đổi giờ hay dịch vụ của ca đó thì chỉ báo để khoa tự xem.
        if (hit && !old!.open) { kept++; if (hit.bookKey !== keyOf(y)) odd.push({ ref: hit.ref, kcb: y.kcb, text: `Sổ mới ghi ${y.service}, lúc ${clock(y.at)}. Phiếu giữ nguyên vì khoa đã sửa.` }); continue; }
        // Tên đúng y trong danh mục; không có thì bỏ ghi chú trong ngoặc ở cuối, khi đó loại PT/TT cũng phải khớp.
        const full = byService.get(foldKey(y.service)) ?? [], short = full.length ? [] : (byService.get(foldKey(bare(y.service))) ?? []).filter((x) => !y.klass || !x.klass || x.klass === y.klass), found = full.length ? full : short, s = found.length === 1 ? await serviceAt(found[0]!.id, day) : null;
        const bookKey = keyOf(y), near = (seen.get(key) ?? []).filter((x) => !pending.has(x.id)), me2: Near = { id: 0, bookKey, mode: 'CHUA_CHON', ref: '', startAt: y.at, serviceHh: s?.hh ?? '', patient: y.patient, birth: '', gender: '' };
        if (near.some((x) => x.bookKey === bookKey || (s && isTwin(me2, { ...x, id: x.id || -1 })))) { if (near.some((x) => x.id && x.bookKey !== bookKey && s && isTwin(me2, x))) kept++; else same++; continue; } if (near.some((x) => foldKey(x.patient) !== foldKey(y.patient))) { skip(`Mã KCB ${y.kcb} đã có phiếu mang họ tên khác`); continue; }
        let rule = rules.get(day); if (!rule) { rule = await ruleFor(tx, day); rules.set(day, rule); } const mode = 'CHUA_CHON' as const, klass = y.klass || (s && !s.pending ? s.klass : '');
        // Sổ ghi người theo đúng ba nhóm của phiếu phụ cấp; chọn trọn gói hay yêu cầu thì trang lập phiếu chuyển sang vị trí ê-kíp.
        const more = [who.sleep, who.sleep2, who.tools, who.helper].some((x) => x.typed), deptCount = s?.depts === 1 ? 1 : s?.depts === 2 || more ? 2 : 1, seat = ([[20, who.main], [21, who.sleep], [30, who.second], [31, who.sleep2], [40, who.tools], [41, who.helper]] as const).filter(([, x]) => x.typed);
        const partner = deptCount === 2 ? [who.sleep, who.sleep2, who.tools, who.helper].map((x) => x.one?.unitId).find((x) => x && x !== unitId && units.has(x)) ?? null : null;
        // Sổ không ghi phiếu hưởng loại tiền nào nên chưa tính tiền; khoa chọn hình thức rồi lưu thì máy chủ mới tính.
        const made: Draft = {
          x: { kcb: y.kcb, kcbKey: key, patient: y.patient, timed: true, unitId, partnerUnitId: partner, deptCount, startAt: fromVnMinute(y.at), mode, method: 'CHI_TIET', serviceId: s?.id ?? null, serviceHh: s?.hh ?? '', serviceCode: s?.code ?? '', serviceName: s?.name ?? y.service, serviceGroup: s?.groupName ?? '', klass, qty: 1, cost: null, paid: 'CHO', ruleId: rule.id, bookKey, createdBy: me.id },
          team: seat.map(([position, x]) => ({ position, personId: x.one?.id ?? null, staffCode: x.one?.code ?? '', name: x.one?.name ?? x.typed })),
        };
        if (old) { pending.delete(old.x.id); seen.set(key, (seen.get(key) ?? []).map((x) => (x.id === old.x.id ? { ...me2, id: x.id, ref: x.ref } : x))); if (alike(made, old)) { same++; continue; } }
        for (const [, x] of seat) if (x.why) { const k = nameKey(x.typed), w = names.get(k) ?? { name: x.typed, count: 0, why: x.why }; w.count++; names.set(k, w); } if (!s) { const k = foldKey(y.service), w = lost.get(k) ?? { name: y.service, count: 0 }; w.count++; lost.set(k, w); }
        if (old) { perOver.set(unitId, (perOver.get(unitId) ?? 0) + 1); over.push({ ...made, old }); continue; }
        perUnit.set(unitId, (perUnit.get(unitId) ?? 0) + 1); seen.set(key, [...(seen.get(key) ?? []), me2]); rows.push(made);
        for (const x of stale.get(y) ?? []) if (!odd.some((z) => z.ref === x.ref)) odd.push({ ref: x.ref, kcb: y.kcb, text: `Phiếu cũ lúc ${clock(x.startAt)} không còn trong sổ mới, xem có phải là ca lúc ${clock(y.at)} không. Nếu trùng thì xoá phiếu cũ.` });
      }
      if (save === '1') {
        if (homeless) throw new AppError(400, `Còn ${vn(homeless)} dòng chưa biết của khoa nào. Chọn khoa cho các dòng này rồi lưu lại.`, { unitId: 'Chọn khoa' }); if (!rows.length && !over.length) throw new AppError(400, 'Không có gì mới để lưu'); const stamp = new Date();
        for (let i = 0; i < rows.length; i += CHUNK) await put(tx, rows.slice(i, i + CHUNK), stamp); for (let i = 0; i < over.length; i += CHUNK) await replace(tx, over.slice(i, i + CHUNK), stamp);
        await record(tx, req, ...over.map((y) => { const df = diff(facts(y.old, units), facts(y, units)); return { area: 'pttt' as const, action: 'UPDATE' as const, entity: 'pttt', entityId: y.old.x.id, unitId: y.x.unitId, summary: `Nhập sổ phẫu thuật: ghi đè phiếu nháp PT/TT ${y.x.kcb} chưa ai sửa`, before: df.before, after: df.after }; }));
        await record(tx, req, ...[...new Set([...perUnit.keys(), ...perOver.keys()])].map((unitId) => ({ area: 'pttt' as const, action: 'IMPORT' as const, entity: 'pttt-book', entityId: unitId, unitId, summary: `Nhập sổ phẫu thuật cho ${units.get(unitId)}: lập ${vn(perUnit.get(unitId) ?? 0)} phiếu nháp, ghi đè ${vn(perOver.get(unitId) ?? 0)} phiếu chưa ai sửa` })));
      }
      return { message: `${save === '1' ? 'Đã lập' : 'Sẽ lập'} ${vn(rows.length)} phiếu nháp${over.length ? `, ghi đè ${vn(over.length)} phiếu chưa ai sửa` : ''}`, add: rows.length, update: over.length, kept, odd: odd.slice(0, 200), oddTotal: odd.length, same, other, homeless, units: [...perUnit].map(([id, n]) => ({ unit: units.get(id)!, rows: n })).sort((a, b) => b.rows - a.rows), names: [...names.values()].sort((a, b) => b.count - a.count).slice(0, 300), services: [...lost.values()].sort((a, b) => b.count - a.count).slice(0, 300), skipped: skipped.sort((a, b) => a.row - b.row).slice(0, 200), skippedTotal: skipped.length };
    });
  });
}
interface Staff { id: number; name: string; code: string; unitId: number | null }
interface Draft { x: Omit<typeof c.$inferInsert, 'startAt' | 'bookKey'> & { startAt: Date; bookKey: string }; team: Seat[] }
type Seat = { position: number; personId: number | null; staffCode: string; name: string };
/** Phiếu đang có. `open`: nháp từ sổ, chưa ai sửa, tháng chưa chốt, nên được ghi đè. */
interface Old { x: typeof c.$inferSelect; open: boolean; team: Seat[] }
type Near = PtttSibling & { bookKey: string | null; old?: Old };
const keyOf = (y: Line) => [foldKey(y.kcb), foldKey(y.service), y.at].join('|'), clock = (t: string) => `${t.slice(11) ? `${t.slice(11)} ` : ''}${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}`;
/** Tìm phiếu cũ của từng dòng. Trước hết là đúng mã KCB, tên dịch vụ và giờ như lần nhập trước. Sổ sửa giờ trong ngày, hoặc sửa tên dịch vụ mà giữ giờ, thì vẫn nhận ra khi cùng người làm chính,
 *  sổ mới có ngày đó mà không còn dòng cũ, và chỉ có đúng một cặp như vậy. Còn lại không đoán: lập phiếu mới, kèm phiếu cũ đáng ngờ ở `stale`. */
function pair(lines: Line[], seen: Map<string, Near[]>) {
  const hits = new Map<Line, Near>(), stale = new Map<Line, Near[]>(), first = new Map<string, Line>(); let from = '9', to = ''; for (const y of lines) { const k = keyOf(y), d = y.at.slice(0, 10); if (!first.has(k)) first.set(k, y); if (d < from) from = d; if (d > to) to = d; }
  const free = new Map<string, Line[]>(); for (const [k, y] of first) { const key = foldKey(y.kcb), x = seen.get(key)?.find((z) => z.bookKey === k); if (x) hits.set(y, x); else free.set(key, [...(free.get(key) ?? []), y]); }
  for (const [key, l] of free) {
    const olds = (seen.get(key) ?? []).flatMap((x) => { if (!x.bookKey || first.has(x.bookKey)) return []; const at = x.bookKey.slice(-16), service = x.bookKey.slice(key.length + 1, -17); return at.slice(0, 10) >= from && at.slice(0, 10) <= to ? [{ x, at, service }] : []; }); if (!olds.length) continue;
    const fits = (y: Line, o: (typeof olds)[number]) => !!y.team.main && ((o.service === foldKey(y.service) && o.at.slice(0, 10) === y.at.slice(0, 10)) || o.at === y.at) && o.x.old!.team.some((w) => nameKey(w.name) === nameKey(y.team.main)), used = new Set<number>();
    for (const y of l) { const a = olds.filter((o) => fits(y, o)); if (a.length === 1 && l.filter((z) => fits(z, a[0]!)).length === 1) { hits.set(y, a[0]!.x); used.add(a[0]!.x.id); } }
    for (const y of l) if (!hits.has(y)) { const a = olds.filter((o) => !used.has(o.x.id) && (o.service === foldKey(y.service) || o.at === y.at)); if (a.length) stale.set(y, a.map((o) => ({ ...o.x, startAt: o.at }))); }
  }
  return { hits, stale };
}
const SHOWN = ['kcb', 'patient', 'unitId', 'partnerUnitId', 'deptCount', 'serviceId', 'serviceName', 'serviceGroup', 'klass', 'bookKey'] as const;
const crew = (l: Seat[]) => JSON.stringify(l.map((w) => [w.position, w.personId, w.name]));
const alike = (a: Draft, b: Old) => SHOWN.every((k) => a.x[k] === b.x[k]) && a.x.startAt.getTime() === b.x.startAt.getTime() && crew(a.team) === crew(b.team);
const facts = (y: { x: { patient: string; startAt: Date; unitId: number; serviceName: string; klass?: string }; team: Seat[] }, units: Map<number, string>) => ({ 'Người bệnh': y.x.patient, 'Ngày thực hiện': clock(vnMinute(y.x.startAt)), 'Dịch vụ': y.x.serviceName, 'Loại PT/TT': y.x.klass ?? '', 'Khoa chính': units.get(y.x.unitId) ?? y.x.unitId, 'Ê-kíp': y.team.map((w) => w.name).join('; ') });
/** Ghi sổ mới lên phiếu cũ, giữ nguyên số phiếu và người lập. */
async function replace(tx: Tx, rows: (Draft & { old: Old })[], stamp: Date) {
  for (const { x: { createdBy: _, ...x }, old } of rows) await tx.update(c).set({ ...x, bookAt: stamp, updatedAt: stamp }).where(eq(c.id, old.x.id));
  await tx.delete(m).where(inArray(m.caseId, rows.map((y) => y.old.x.id))); const l = rows.flatMap((y) => y.team.map((w) => ({ ...w, caseId: y.old.x.id }))); if (l.length) await tx.insert(m).values(l);
}
/** Ghi một đợt phiếu kèm ê-kíp; số phiếu đánh theo thứ tự lập như phiếu lập tay. */
async function put(tx: Tx, rows: Draft[], stamp: Date) {
  const made = new Map((await tx.insert(c).values(rows.map((y) => ({ ...y.x, bookAt: stamp, updatedAt: stamp }))).returning({ id: c.id, key: c.bookKey })).map((y) => [y.key, y.id])), ids = [...made.values()];
  await tx.update(c).set({ ref: sql`'PT' || lpad(${c.id}::text, greatest(6, length(${c.id}::text)), '0')` }).where(inArray(c.id, ids));
  const members = rows.flatMap((y) => y.team.map((w) => ({ ...w, caseId: made.get(y.x.bookKey!)! })));
  if (members.length) await tx.insert(m).values(members);
}
