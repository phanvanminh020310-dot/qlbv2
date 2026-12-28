/** Nhận xét tự điền từ ký hiệu đã chấm, ví dụ "Đi phép từ ngày 6-10/11". Hàm thuần, máy chủ và giao diện dùng chung. */
import type { Mark, WorkCalendar } from './timesheet.ts';
import { dayClass } from './timesheet.ts';

/** Cách ghi mặc định; bệnh viện sửa được trong Cấu hình. */
export const REMARK_WORDS = 'P = Đi phép; O = Nghỉ ốm; TS = Nghỉ thai sản; NK = Nghỉ không lương; NK2 = Nghỉ không lương (1/2 ngày); HN = Học ngắn hạn; HN2 = Học ngắn hạn (1/2 ngày); H = Học dài hạn; H2 = Học dài hạn (1/2 ngày)';
/** Đọc "P = Đi phép; O = Nghỉ ốm" thành bảng ký hiệu và lời ghi. */
export const remarkWords = (v: string) => new Map(v.split(/[;\n]/).map((x) => { const i = x.indexOf('='); return [x.slice(0, Math.max(0, i)).trim().toUpperCase(), i < 0 ? '' : x.slice(i + 1).trim()] as const; }).filter(([c, w]) => c && w));

const day = (d: string) => String(Number(d.slice(8)));
/** Khoa đã tự ghi lý do này kèm ngày thì không ghi lại lần nữa, ví dụ "Phép 01 ngày 20/11". */
function saidByHand(word: string, typed: string) {
  const key = word.replace(/\(.*?\)/g, '').trim().toLowerCase().replace(/^(đi|nghỉ)\s+(?=\S)/u, ''), t = typed.normalize('NFC').toLowerCase();
  return !!key && t.split(/[\n;,]/).some((s) => { const i = s.indexOf(key.normalize('NFC')); return i >= 0 && /\d/.test(s.slice(i + key.length)); });
}
/**
 * `days` là các ngày của tháng theo thứ tự. Hai ngày cùng ký hiệu chỉ cách nhau thứ Bảy, Chủ nhật hoặc ngày lễ bỏ trống thì tính là một đợt liền.
 * Mỗi lý do một dòng, xếp theo ngày bắt đầu.
 */
export function autoRemark(days: string[], marks: Mark[], cal: WorkCalendar, words: ReadonlyMap<string, string>, typed = ''): string {
  const by = new Map<string, Set<string>>(), busy = new Set<string>();
  for (const m of marks) { if (!m.here) continue; busy.add(m.day); const w = words.get(m.code); if (!w) continue; const s = by.get(w); if (s) s.add(m.day); else by.set(w, new Set([m.day])); }
  const out: { from: string; text: string }[] = [];
  for (const [word, set] of by) {
    const runs: [string, string][] = []; let open = false;
    for (const d of days) {
      if (set.has(d)) { if (open) runs.at(-1)![1] = d; else runs.push([d, d]); open = true; }
      else if (open && (busy.has(d) || dayClass(d, cal) === 'WORK')) open = false;
    }
    if (!runs.length || saidByHand(word, typed)) continue;
    const parts = runs.map(([a, b]) => (a === b ? day(a) : `${day(a)}-${day(b)}`)), last = parts.pop()!, month = Number(runs[0]![0].slice(5, 7));
    out.push({ from: runs[0]![0], text: `${word} ${runs[0]![0] === runs[0]![1] ? '' : 'từ '}ngày ${parts.length ? `${parts.join(', ')} và ` : ''}${last}/${month}` });
  }
  return out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((x) => x.text).join('\n');
}
/** Nội dung hiện trong ô: phần tự điền trước, phần khoa gõ thêm sau. */
export function withAuto(row: { values: Record<string, string | number>; auto?: Record<string, string> }, key: string): string | number | undefined {
  const v = row.values[key], a = row.auto?.[key]; return a ? [a, v].filter((x) => x !== undefined && x !== '').join('\n') : v;
}
