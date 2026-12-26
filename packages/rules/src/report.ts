/** Báo cáo số liệu theo ngày: một mẫu gồm các dòng chỉ tiêu và các cột đối tượng, dùng chung cho nhiều khoa. */
import { FormulaError, computeColumns, evaluate, refs } from './formula.ts';
import { addDays, dmyy, monday, weekNo } from './time.ts';

/** Cách gộp nhiều ngày thành số của kỳ. "Hiện còn" lấy ngày cuối, không cộng các ngày với nhau. */
export const ROW_HOWS = { SUM: 'Cộng các ngày', LAST: 'Lấy ngày cuối kỳ', FIRST: 'Lấy ngày đầu kỳ', AVG: 'Trung bình ngày', MAX: 'Ngày cao nhất', MIN: 'Ngày thấp nhất' } as const;
export type RowHow = keyof typeof ROW_HOWS;
export interface FormRow { key: string; label: string; part: string; group: string; how: RowHow; formula: string; /** Đưa vào bảng so các khoa. */ top: boolean; /** Ngừng nhập, số cũ vẫn giữ. */ off: boolean }
export interface FormCol { key: string; label: string; group: string; formula: string; /** Cột lấy số cho bảng so các khoa. */ main: boolean; off: boolean }
export interface FormBody { rows: FormRow[]; cols: FormCol[] }
export type Cells = Record<string, Record<string, number>>;

const row = (key: string, label: string, part: string, group = '', how: RowHow = 'SUM', top = false): FormRow => ({ key, label, part, group, how, formula: '', top, off: false }), col = (key: string, label: string, group = '', formula = '', main = false): FormCol => ({ key, label, group, formula, main, off: false });
const P1 = 'I. Công tác khám bệnh, chữa bệnh', P2 = 'II. Công tác chuyên môn khác';
export const DEFAULT_REPORT: FormBody = {
  rows: [row('KHAM', 'Khám bệnh', P1, 'Ngoại trú', 'SUM', true), row('VAO', 'Vào viện', P1, 'Ngoại trú', 'SUM', true), row('RA', 'Ra viện', P1, 'Ngoại trú', 'SUM', true), row('TU_VONG', 'Tử vong', P1, '', 'SUM', true), row('HIEN_CON', 'Hiện còn', P1, '', 'LAST', true), row('PHAU_THUAT', 'Phẫu thuật', P2), row('THU_THUAT', 'Thủ thuật', P2), row('XET_NGHIEM', 'Xét nghiệm', P2), row('CDHA', 'Chẩn đoán hình ảnh', P2)],
  cols: [col('HS', 'HS', 'Tổng số'), col('TQ', 'TQ', 'Tổng số'), col('TE', 'TE', 'Tổng số'), col('TONG', 'Tổng', 'Tổng số', '[HS]+[TQ]+[TE]', true), col('BHYT', 'BHYT', 'Trong đó'), col('VIEN_PHI', 'Viện phí', 'Trong đó')],
};
/** Điền các ô tính bằng công thức. Dòng công thức tính trước, rồi tới cột công thức; ô chia cho 0 thì để trống. */
export function fillForm(body: FormBody, raw: Cells): Cells {
  const out: Cells = {}, inputs = body.cols.filter((c) => !c.formula), calc = body.cols.filter((c) => c.formula), sums = body.rows.filter((r) => r.formula);
  for (const r of body.rows) out[r.key] = r.formula ? {} : { ...raw[r.key] };
  if (sums.length) for (const c of inputs) { const vars = Object.fromEntries(body.rows.filter((r) => !r.formula).map((r) => [r.key, raw[r.key]?.[c.key]])); if (!Object.values(vars).some((v) => v !== undefined)) continue; const { values } = computeColumns(sums, vars); for (const [k, v] of Object.entries(values)) out[k]![c.key] = v; }
  if (calc.length) for (const r of body.rows) { const vars = out[r.key]!; if (Object.keys(vars).length) Object.assign(vars, computeColumns(calc, vars).values); }
  return out;
}
/** Lỗi của mẫu theo từng ô, để báo đúng chỗ trên màn hình thiết kế. */
export function formProblems(body: FormBody): Record<string, string> {
  const err: Record<string, string> = {};
  for (const [name, l] of [['rows', body.rows], ['cols', body.cols]] as const) {
    const seen = new Set<string>(), keys = new Set(l.filter((x) => !x.formula).map((x) => x.key));
    l.forEach((x, i) => {
      if (seen.has(x.key)) err[`${name}.${i}.key`] = 'Mã trùng'; seen.add(x.key); if (!x.formula) return;
      try { const bad = refs(x.formula).find((k) => !keys.has(k)); if (bad) throw new FormulaError(`Không có mã [${bad}] để nhập số`); if (!refs(x.formula).length) throw new FormulaError('Công thức cần ít nhất một mã trong ngoặc vuông'); const v = evaluate(x.formula, Object.fromEntries([...keys].map((k) => [k, 1]))); if (typeof v === 'boolean') throw new FormulaError('Công thức phải ra một số'); } catch (e) { if (!(e instanceof FormulaError)) throw e; if (!/chia được cho 0/.test(e.message)) err[`${name}.${i}.formula`] = e.message; }
    });
    if (!l.some((x) => !x.off && !x.formula)) err[name] = name === 'rows' ? 'Cần ít nhất một dòng nhập số' : 'Cần ít nhất một cột nhập số';
  }
  return err;
}
/** Mã tự đặt từ tên, không dấu, không trùng mã đang có. */
export function keyFrom(label: string, used: string[]): string {
  const base = (label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'D').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+|_+$/g, '') || 'MUC').slice(0, 26); let k = base, i = 2; while (used.includes(k)) k = `${base}_${i++}`; return k;
}
export const PERIODS = { DAY: 'Ngày', WEEK: 'Tuần', MONTH: 'Tháng', QUARTER: 'Quý', YEAR: 'Năm', RANGE: 'Khoảng ngày' } as const;
export type Period = keyof typeof PERIODS;
export function periodOf(mode: Period, day: string, to = day): { from: string; to: string; label: string } {
  const y = day.slice(0, 4), m = Number(day.slice(5, 7)), first = (n: number) => `${y}-${String(n).padStart(2, '0')}-01`, end = (n: number) => (n === 12 ? `${y}-12-31` : addDays(first(n + 1), -1));
  if (mode === 'DAY') return { from: day, to: day, label: `Ngày ${dmyy(day)}` };
  if (mode === 'WEEK') { const a = monday(day), b = addDays(a, 6); return { from: a, to: b, label: `Tuần ${weekNo(day).week}, từ ${dmyy(a)} đến ${dmyy(b)}` }; }
  if (mode === 'MONTH') return { from: first(m), to: end(m), label: `Tháng ${m} năm ${y}` };
  if (mode === 'QUARTER') { const q = Math.ceil(m / 3); return { from: first(q * 3 - 2), to: end(q * 3), label: `Quý ${q} năm ${y}` }; }
  if (mode === 'YEAR') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Năm ${y}` };
  const [a, b] = day <= to ? [day, to] : [to, day]; return { from: a, to: b, label: `Từ ${dmyy(a)} đến ${dmyy(b)}` };
}
/** Kỳ liền trước hoặc liền sau. */
export function shiftPeriod(mode: Period, day: string, n: 1 | -1): string { const p = periodOf(mode, day); return mode === 'RANGE' ? day : n > 0 ? addDays(p.to, 1) : periodOf(mode, addDays(p.from, -1)).from; }

/** Lý do vắng trong quân số ngày. Nghỉ bù nửa buổi tính nửa người, như bản cũ. */
export const ABSENT = {
  REST_AM: { label: 'Nghỉ bù sáng', weight: 0.5 }, REST_PM: { label: 'Nghỉ bù chiều', weight: 0.5 }, REST: { label: 'Nghỉ bù cả ngày', weight: 1 }, LEAVE: { label: 'Phép', weight: 1 }, HOSPITAL: { label: 'Nằm viện', weight: 1 }, HOME: { label: 'Tại nhà', weight: 1 },
  TRIP: { label: 'Công tác', weight: 1, detail: true }, STUDY: { label: 'Đi học', weight: 1, detail: true }, MATERNITY: { label: 'Thai sản', weight: 1 }, POLICY: { label: 'Chế độ', weight: 1 }, OTHER: { label: 'Khác', weight: 1, detail: true },
} as const satisfies Record<string, { label: string; weight: number; detail?: boolean }>;
export type Absent = keyof typeof ABSENT;
export const ABSENTS = Object.keys(ABSENT) as Absent[];
export const needDetail = (r: Absent) => 'detail' in ABSENT[r];
export const presentOf = (total: number, aways: { reason: Absent }[]) => total - aways.reduce((n, a) => n + ABSENT[a.reason].weight, 0);
