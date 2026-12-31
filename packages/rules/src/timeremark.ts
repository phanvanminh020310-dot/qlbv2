/** Nhận xét tự điền từ ký hiệu đã chấm, ví dụ "Đi phép từ ngày 06/11 - 10/11, 12/11". Hàm thuần, máy chủ và giao diện dùng chung. */
import type { Mark, WorkCalendar } from './timesheet.ts';

/** Cách ghi mặc định; bệnh viện sửa được trong Cấu hình. */
export const REMARK_WORDS = 'P = Đi phép; O = Nghỉ ốm; TS = Nghỉ thai sản; NK = Nghỉ không lương; NK2 = Nghỉ không lương (1/2 ngày); HN = Học ngắn hạn; HN2 = Học ngắn hạn (1/2 ngày); H = Học dài hạn; H2 = Học dài hạn (1/2 ngày)';
/** Đọc "P = Đi phép; O = Nghỉ ốm" thành bảng ký hiệu và lời ghi. */
export const remarkWords = (v: string) => new Map(v.split(/[;\n]/).map((x) => { const i = x.indexOf('='); return [x.slice(0, Math.max(0, i)).trim().toUpperCase(), i < 0 ? '' : x.slice(i + 1).trim()] as const; }).filter(([c, w]) => c && w));

const SHORT_STUDY = new Set(['HN', 'HN2']);
const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
/** Khoa đã tự ghi lý do này kèm ngày thì không ghi lại lần nữa, ví dụ "Phép 01 ngày 20/11". */
function saidByHand(word: string, typed: string) {
  const key = word.replace(/\(.*?\)/g, '').trim().toLowerCase().replace(/^(đi|nghỉ)\s+(?=\S)/u, ''), t = typed.normalize('NFC').toLowerCase();
  return !!key && t.split(/[\n;,]/).some((s) => { const i = s.indexOf(key.normalize('NFC')); return i >= 0 && /\d/.test(s.slice(i + key.length)); });
}
/**
 * `days` là các ngày của tháng theo thứ tự. Chỉ các ngày lịch liên tiếp cùng ký hiệu mới gộp thành một khoảng;
 * cuối tuần, ngày lễ hay ngày trống ở giữa đều tách khoảng, không ghi như thể đã chấm các ngày đó.
 * Khoảng ghi gọn "01/12 - 04/12", ngày lẻ "09/12", các khoảng/ngày cách nhau dấu phẩy.
 * Riêng HN/HN2 chỉ ghi "Đi học ngắn hạn", không thống kê ngày. Mỗi lý do một dòng, xếp theo ngày bắt đầu.
 * `cal` giữ trong chữ ký để nơi gọi không phải đổi, không còn dùng để gộp.
 */
export function autoRemark(days: string[], marks: Mark[], _cal: WorkCalendar, words: ReadonlyMap<string, string>, typed = ''): string {
  const by = new Map<string, { word: string; shortStudy: boolean; set: Set<string> }>();
  for (const m of marks) {
    if (!m.here) continue; const configured = words.get(m.code); if (!configured) continue;
    const shortStudy = SHORT_STUDY.has(m.code), word = shortStudy ? 'Đi học ngắn hạn' : configured, key = shortStudy ? 'HN/HN2' : word;
    const found = by.get(key); if (found) found.set.add(m.day); else by.set(key, { word, shortStudy, set: new Set([m.day]) });
  }
  const out: { from: string; text: string }[] = [];
  for (const { word, shortStudy, set } of by.values()) {
    const runs: [string, string][] = []; let open = false;
    for (const d of days) {
      if (set.has(d)) { if (open) runs.at(-1)![1] = d; else runs.push([d, d]); open = true; }
      else open = false;
    }
    if (!runs.length) continue;
    if (shortStudy) {
      if (!typed.normalize('NFC').toLowerCase().includes('học ngắn hạn')) out.push({ from: runs[0]![0], text: word });
      continue;
    }
    if (saidByHand(word, typed)) continue;
    const parts = runs.map(([a, b]) => a === b ? dm(a) : `${dm(a)} - ${dm(b)}`);
    out.push({ from: runs[0]![0], text: `${word} từ ngày ${parts.join(', ')}` });
  }
  return out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((x) => x.text).join('\n');
}
/** Nội dung hiện trong ô: phần tự điền trước, phần khoa gõ thêm sau. */
export function withAuto(row: { values: Record<string, string | number>; auto?: Record<string, string> }, key: string): string | number | undefined {
  const v = row.values[key], a = row.auto?.[key]; return a ? [a, v].filter((x) => x !== undefined && x !== '').join('\n') : v;
}
