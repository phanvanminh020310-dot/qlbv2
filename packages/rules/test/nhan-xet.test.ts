import { describe, expect, it } from 'vitest';
import { REMARK_WORDS, addDays, autoRemark, monthDays, remarkWords, withAuto, type Mark } from '../src/index.ts';

const cal = { holidays: new Set<string>(), workdays: new Set<string>() }, days = monthDays('2026-11'), words = remarkWords(REMARK_WORDS);
const run = (code: string, a: number, b = a, here = true): Mark[] => { const l: Mark[] = []; for (let d = `2026-11-${String(a).padStart(2, '0')}`; Number(d.slice(8)) <= b && d < '2026-12'; d = addDays(d, 1)) l.push({ day: d, code, here }); return l; };
const say = (marks: Mark[], typed = '') => autoRemark(days, marks, cal, words, typed);
const dec = monthDays('2026-12'), runDec = (code: string, list: number[]): Mark[] => list.map((d) => ({ day: `2026-12-${String(d).padStart(2, '0')}`, code, here: true }));

describe('nhận xét tự điền', () => {
  it('khoảng liên tiếp ghi rõ từ ngày đến ngày, ngày lẻ liệt kê', () => {
    expect(say(run('P', 12, 17))).toBe('Đi phép từ ngày 12 đến ngày 17'); expect(say(run('P', 18))).toBe('Đi phép ngày 18');
    expect(say([...run('NK', 26, 30), ...run('O', 5), ...run('P', 6, 10), ...run('O', 12), ...run('O', 25)])).toBe('Nghỉ ốm ngày 05, 12, 25\nĐi phép từ ngày 06 đến ngày 10\nNghỉ không lương từ ngày 26 đến ngày 30');
    expect(say([...run('P', 1), ...run('P', 4, 5)])).toBe('Đi phép ngày 01, từ ngày 04 đến ngày 05');
  });
  it('không gộp qua cuối tuần, ngày lễ hay ngày trống', () => {
    // 6/11/2026 là thứ Sáu, 9/11 là thứ Hai: hai ngày lẻ riêng, không phải một đợt 6-9.
    expect(say([...run('P', 6), ...run('P', 9)])).toBe('Đi phép ngày 06, 09');
    expect(say([...run('P', 3), ...run('P', 5, 6), ...run('P', 18, 19)])).toBe('Đi phép ngày 03, từ ngày 05 đến ngày 06, từ ngày 18 đến ngày 19');
    expect(autoRemark(days, [...run('P', 3), ...run('P', 5)], { ...cal, holidays: new Set(['2026-11-04']) }, words)).toBe('Đi phép ngày 03, 05');
    // Trường hợp Dương Thanh Minh tháng 12/2026: HN tách từng khoảng lịch liên tiếp.
    expect(autoRemark(dec, runDec('HN', [1, 2, 3, 4, 7, 8, 10, 11, 16, 17, 23, 24, 28, 29, 30, 31]), cal, words)).toBe('Học ngắn hạn từ ngày 01 đến ngày 04, từ ngày 07 đến ngày 08, từ ngày 10 đến ngày 11, từ ngày 16 đến ngày 17, từ ngày 23 đến ngày 24, từ ngày 28 đến ngày 31');
  });
  it('đầu cuối tháng, đủ học, thai sản, nửa ngày; ký hiệu khác và khoa khác thì không ghi', () => {
    expect(say(run('TS', 1, 30))).toBe('Nghỉ thai sản từ ngày 01 đến ngày 30'); expect(say(run('HN', 2, 3))).toBe('Học ngắn hạn từ ngày 02 đến ngày 03'); expect(say(run('H', 2))).toBe('Học dài hạn ngày 02'); expect(say(run('NK2', 4))).toBe('Nghỉ không lương (1/2 ngày) ngày 04');
    expect(say([...run('HN2', 1), ...run('H2', 30), ...run('O', 15, 16)])).toBe('Học ngắn hạn (1/2 ngày) ngày 01\nNghỉ ốm từ ngày 15 đến ngày 16\nHọc dài hạn (1/2 ngày) ngày 30');
    expect(say([...run('T', 2), ...run('NB', 3), ...run('P', 4, 4, false)])).toBe('');
  });
  it('sửa hoặc xóa dấu chấm thì nhận xét tính lại theo dấu còn lại', () => {
    const before = [...run('HN', 1, 4), ...run('HN', 7, 8)];
    expect(say(before)).toBe('Học ngắn hạn từ ngày 01 đến ngày 04, từ ngày 07 đến ngày 08');
    expect(say(before.filter((m) => m.day !== '2026-11-02'))).toBe('Học ngắn hạn ngày 01, từ ngày 03 đến ngày 04, từ ngày 07 đến ngày 08');
    expect(say(before.filter((m) => m.day > '2026-11-04'))).toBe('Học ngắn hạn từ ngày 07 đến ngày 08');
    expect(say([])).toBe('');
  });
  it('khoa đã tự ghi lý do kèm ngày thì không ghi trùng', () => {
    expect(say(run('P', 20), 'Phép 01 ngày 20/11')).toBe(''); expect(say([...run('P', 9, 11), ...run('O', 20)], 'Ký HĐ từ 10/6/2026, Phép từ 9-11/11')).toBe('Nghỉ ốm ngày 20');
    expect(say(run('H', 2, 6), 'Đi học do viện cử')).toBe('Học dài hạn từ ngày 02 đến ngày 06'); expect(say(run('P', 20), 'Xin phép về sớm')).toBe('Đi phép ngày 20');
    expect(withAuto({ values: { A: 'Hợp đồng mới' }, auto: { A: 'Đi phép ngày 01' } }, 'A')).toBe('Đi phép ngày 01\nHợp đồng mới'); expect(withAuto({ values: { A: '' } }, 'A')).toBe('');
  });
});
