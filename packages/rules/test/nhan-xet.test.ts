import { describe, expect, it } from 'vitest';
import { REMARK_WORDS, addDays, autoRemark, monthDays, remarkWords, withAuto, type Mark } from '../src/index.ts';

const cal = { holidays: new Set<string>(), workdays: new Set<string>() }, days = monthDays('2026-11'), words = remarkWords(REMARK_WORDS);
const run = (code: string, a: number, b = a, here = true): Mark[] => { const l: Mark[] = []; for (let d = `2026-11-${String(a).padStart(2, '0')}`; Number(d.slice(8)) <= b && d < '2026-12'; d = addDays(d, 1)) l.push({ day: d, code, here }); return l; };
const say = (marks: Mark[], typed = '') => autoRemark(days, marks, cal, words, typed);
const dec = monthDays('2026-12'), runDec = (code: string, list: number[]): Mark[] => list.map((d) => ({ day: `2026-12-${String(d).padStart(2, '0')}`, code, here: true }));

describe('nhận xét tự điền', () => {
  it('khoảng liên tiếp và ngày lẻ ghi gọn ngày/tháng', () => {
    expect(say(run('P', 12, 17))).toBe('Đi phép từ ngày 12/11 - 17/11'); expect(say(run('P', 18))).toBe('Đi phép ngày 18/11');
    expect(say([...run('NK', 26, 30), ...run('O', 5), ...run('P', 6, 10), ...run('O', 12), ...run('O', 25)])).toBe('Nghỉ ốm ngày 05/11, 12/11, 25/11\nĐi phép từ ngày 06/11 - 10/11\nNghỉ không lương từ ngày 26/11 - 30/11');
    expect(say([...run('P', 1), ...run('P', 4, 5), ...run('P', 9), ...run('P', 12)])).toBe('Đi phép ngày 01/11, từ ngày 04/11 - 05/11, ngày 09/11, 12/11');
    expect(autoRemark(dec, runDec('P', [21]), cal, words)).toBe('Đi phép ngày 21/12');
    expect(autoRemark(dec, runDec('P', [1, 4, 9]), cal, words)).toBe('Đi phép ngày 01/12, 04/12, 09/12');
    expect(autoRemark(dec, runDec('P', [1, 2, 3, 4, 5, 6]), cal, words)).toBe('Đi phép từ ngày 01/12 - 06/12');
    expect(autoRemark(dec, runDec('P', [1, 2, 3, 4, 7, 9, 12, 13]), cal, words)).toBe('Đi phép từ ngày 01/12 - 04/12, ngày 07/12, 09/12, từ ngày 12/12 - 13/12');
  });
  it('không gộp qua cuối tuần, ngày lễ hay ngày trống', () => {
    // 6/11/2026 là thứ Sáu, 9/11 là thứ Hai: hai ngày lẻ riêng, không phải một đợt 6-9.
    expect(say([...run('P', 6), ...run('P', 9)])).toBe('Đi phép ngày 06/11, 09/11');
    expect(say([...run('P', 3), ...run('P', 5, 6), ...run('P', 18, 19)])).toBe('Đi phép ngày 03/11, từ ngày 05/11 - 06/11, 18/11 - 19/11');
    expect(autoRemark(days, [...run('P', 3), ...run('P', 5)], { ...cal, holidays: new Set(['2026-11-04']) }, words)).toBe('Đi phép ngày 03/11, 05/11');
    // Trường hợp Dương Thanh Minh tháng 12/2026: HN chỉ ghi lý do, không thống kê ngày.
    expect(autoRemark(dec, runDec('HN', [1, 2, 3, 4, 7, 8, 10, 11, 16, 17, 23, 24, 28, 29, 30, 31]), cal, words)).toBe('Đi học ngắn hạn');
  });
  it('đầu cuối tháng, đủ học, thai sản, nửa ngày; ký hiệu khác và khoa khác thì không ghi', () => {
    expect(say(run('TS', 1, 30))).toBe('Nghỉ thai sản từ ngày 01/11 - 30/11'); expect(say(run('HN', 2, 3))).toBe('Đi học ngắn hạn'); expect(say(run('H', 2))).toBe('Học dài hạn ngày 02/11'); expect(say(run('NK2', 4))).toBe('Nghỉ không lương (1/2 ngày) ngày 04/11');
    expect(say([...run('HN2', 1), ...run('HN', 3), ...run('H2', 30), ...run('O', 15, 16)])).toBe('Đi học ngắn hạn\nNghỉ ốm từ ngày 15/11 - 16/11\nHọc dài hạn (1/2 ngày) ngày 30/11');
    expect(say([...run('T', 2), ...run('NB', 3), ...run('P', 4, 4, false)])).toBe('');
  });
  it('sửa hoặc xóa dấu chấm thì nhận xét tính lại theo dấu còn lại', () => {
    const before = [...run('HN', 1, 4), ...run('HN', 7, 8)];
    expect(say(before)).toBe('Đi học ngắn hạn');
    expect(say(before.filter((m) => m.day !== '2026-11-02'))).toBe('Đi học ngắn hạn');
    expect(say(before.filter((m) => m.day > '2026-11-04'))).toBe('Đi học ngắn hạn');
    expect(say([])).toBe('');
  });
  it('khoa đã tự ghi lý do kèm ngày thì không ghi trùng', () => {
    expect(say(run('P', 20), 'Phép 01 ngày 20/11')).toBe(''); expect(say([...run('P', 9, 11), ...run('O', 20)], 'Ký HĐ từ 10/6/2026, Phép từ 9-11/11')).toBe('Nghỉ ốm ngày 20/11');
    expect(say(run('H', 2, 6), 'Đi học do viện cử')).toBe('Học dài hạn từ ngày 02/11 - 06/11'); expect(say(run('P', 20), 'Xin phép về sớm')).toBe('Đi phép ngày 20/11'); expect(say(run('HN', 2), 'Đi học ngắn hạn')).toBe('');
    expect(withAuto({ values: { A: 'Hợp đồng mới' }, auto: { A: 'Đi phép ngày 01/11' } }, 'A')).toBe('Đi phép ngày 01/11\nHợp đồng mới'); expect(withAuto({ values: { A: '' } }, 'A')).toBe('');
  });
});
