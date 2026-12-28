import { describe, expect, it } from 'vitest';
import { REMARK_WORDS, addDays, autoRemark, monthDays, remarkWords, withAuto, type Mark } from '../src/index.ts';

const cal = { holidays: new Set<string>(), workdays: new Set<string>() }, days = monthDays('2026-11'), words = remarkWords(REMARK_WORDS);
const run = (code: string, a: number, b = a, here = true): Mark[] => { const l: Mark[] = []; for (let d = `2026-11-${String(a).padStart(2, '0')}`; Number(d.slice(8)) <= b && d < '2026-12'; d = addDays(d, 1)) l.push({ day: d, code, here }); return l; };
const say = (marks: Mark[], typed = '') => autoRemark(days, marks, cal, words, typed);

describe('nhận xét tự điền', () => {
  it('đúng như mẫu của khoa', () => {
    expect(say(run('P', 12, 17))).toBe('Đi phép từ ngày 12-17/11'); expect(say(run('P', 18))).toBe('Đi phép ngày 18/11');
    expect(say([...run('NK', 26, 30), ...run('O', 5), ...run('P', 6, 10), ...run('O', 12), ...run('O', 25)])).toBe('Nghỉ ốm ngày 5, 12 và 25/11\nĐi phép từ ngày 6-10/11\nNghỉ không lương từ ngày 26-30/11');
  });
  it('bỏ trống cuối tuần hay ngày lễ vẫn là một đợt; có đi làm thì tách', () => {
    expect(say([...run('P', 6), ...run('P', 9)])).toBe('Đi phép từ ngày 6-9/11'); expect(say([...run('P', 6), ...run('T', 7), ...run('P', 9)])).toBe('Đi phép ngày 6 và 9/11');
    expect(say([...run('P', 3), ...run('P', 5, 6), ...run('P', 18, 19)])).toBe('Đi phép ngày 3, 5-6 và 18-19/11'); expect(autoRemark(days, [...run('P', 3), ...run('P', 5)], { ...cal, holidays: new Set(['2026-11-04']) }, words)).toBe('Đi phép từ ngày 3-5/11');
  });
  it('đủ học, thai sản, nửa ngày; ký hiệu khác và khoa khác thì không ghi', () => {
    expect(say(run('TS', 1, 30))).toBe('Nghỉ thai sản từ ngày 1-30/11'); expect(say(run('HN', 2, 3))).toBe('Học ngắn hạn từ ngày 2-3/11'); expect(say(run('H', 2))).toBe('Học dài hạn ngày 2/11'); expect(say(run('NK2', 4))).toBe('Nghỉ không lương (1/2 ngày) ngày 4/11');
    expect(say([...run('T', 2), ...run('NB', 3), ...run('P', 4, 4, false)])).toBe('');
  });
  it('khoa đã tự ghi lý do kèm ngày thì không ghi trùng', () => {
    expect(say(run('P', 20), 'Phép 01 ngày 20/11')).toBe(''); expect(say([...run('P', 9, 11), ...run('O', 20)], 'Ký HĐ từ 10/6/2026, Phép từ 9-11/11')).toBe('Nghỉ ốm ngày 20/11');
    expect(say(run('H', 2, 6), 'Đi học do viện cử')).toBe('Học dài hạn từ ngày 2-6/11'); expect(say(run('P', 20), 'Xin phép về sớm')).toBe('Đi phép ngày 20/11');
    expect(withAuto({ values: { A: 'Hợp đồng mới' }, auto: { A: 'Đi phép ngày 1/11' } }, 'A')).toBe('Đi phép ngày 1/11\nHợp đồng mới'); expect(withAuto({ values: { A: '' } }, 'A')).toBe('');
  });
});
