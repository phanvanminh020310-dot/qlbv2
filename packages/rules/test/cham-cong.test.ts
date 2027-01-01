import { describe, expect, it } from 'vitest';
import { computeColumns, dayLocked, evaluate, headCells, lunarToSolar, monthDays, monthLocked, planHolidays, refs, restCredits, restLedger, timeMetrics, unitOn, type Mark, type TimeCode } from '../src/index.ts';

const code = (c: string, value: number, role: TimeCode['role'], cutsWorkday = false): TimeCode => ({ code: c, value, role, cutsWorkday });
const codes = [code('T', 1, 'DUTY'), code('NB', 1, 'REST'), code('NB2', 0.5, 'REST'), code('P', 1, 'NONE', true), code('NK2', 0.5, 'NONE', true), code('TC', 1, 'EXTRA')];
const cal = { holidays: new Set(['2026-12-24']), workdays: new Set(['2026-12-05']) }, mk = (s: string): Mark[] => s.split(' ').map((x) => { const [d, c] = x.split(':'); return { day: `2026-${d}`, code: c!, here: true }; });
const run = (s: string, member: Set<string> | null = null) => timeMetrics({ days: monthDays('2026-12'), member, codes, marks: mk(s), cal, expiry: 'MONTH_BRIDGE' });

describe('cách tính chấm công', () => {
  it('ngày công: ngày làm việc cộng ngày làm bù, trừ lễ và ký hiệu trừ công', () => {
    expect(run('12-01:P 12-02:NK2').values.SYS_NGAY_CONG).toBe(23 + 1 - 1 - 1.5);
    expect(run('12-01:P', new Set(['2026-12-01', '2026-12-02'])).values.SYS_NGAY_CONG).toBe(1);
    expect(run('12-06:P').values.SYS_NGAY_CONG).toBe(23); // Chủ nhật không trừ
  });
  it('mỗi ngày nghỉ bù dùng trọn một ca trực gần nhất; làm thêm là phần chưa bù chia đôi', () => {
    const r = run('12-01:T 12-02:NB 12-06:T 12-07:NB2 12-24:T');
    expect(r.values).toMatchObject({ SYS_TRUC_NGAY_THUONG: 1, SYS_TRUC_NGAY_NGHI: 1, SYS_TRUC_NGAY_LE: 1, SYS_NGHI_BU_TRUC_NGAY_THUONG: 1, SYS_NGHI_BU_TRUC_NGAY_NGHI: 0.5, SYS_LAM_THEM_NGAY_THUONG: 0, SYS_LAM_THEM_NGAY_NGHI: 0.25, SYS_LAM_THEM_NGAY_LE: 0.5, SYS_TRUC_CHUA_NGHI_BU: 1 });
    expect(r.warnings).toEqual([]);
  });
  it('nghỉ bù vào ngày nghỉ hoặc không còn ca trực thì báo', () => {
    const r = run('12-01:T 12-02:NB 12-03:NB 12-06:NB'); expect(r.values.SYS_NGHI_BU_CHUA_GAN).toBe(2); expect(r.warnings).toHaveLength(2); expect(r.warnings[1]).toContain('Chủ nhật');
  });
  it('trực kèm ký hiệu khác trong ngày thì không sinh ca để nghỉ bù', () => { expect(restLedger(codes, mk('12-01:T 12-01:TC 12-02:NB'), cal, 'MONTH_BRIDGE').days[0]).toMatchObject({ problem: 'NO_DUTY', credit: 0 }); });
  it('ca cuối tháng chỉ bù được vào lần nhập đầu của tháng sau', () => {
    const l = (s: string) => restLedger(codes, mk(s), cal, 'MONTH_BRIDGE').days.map((d) => d.dutyDay);
    expect(l('11-30:T 12-10:NB')).toEqual(['2026-11-30']); expect(l('11-30:T 12-01:T 12-02:NB 12-03:NB')).toEqual(['2026-12-01', null]); expect(l('11-25:T 11-30:T 12-01:NB 12-02:NB')).toEqual(['2026-11-30', null]);
  });
  it('biết ngày nào còn nhập được nghỉ bù và trừ vào ca nào', () => { const r = restCredits(codes, mk('12-01:T 12-03:NB'), cal, 'MONTH_BRIDGE', monthDays('2026-12')); expect(r).toEqual({ '2026-12-03': '2026-12-01' }); expect(restCredits(codes, mk('12-01:T'), cal, 'MONTH_BRIDGE', monthDays('2026-12'))['2026-12-02']).toBe('2026-12-01'); });
  it('khoá theo ngày, tuần, tháng, năm hoặc không khoá', () => {
    expect([dayLocked('2026-12-26', '2026-12-26', 'DAILY'), dayLocked('2026-12-25', '2026-12-26', 'DAILY'), dayLocked('2026-12-21', '2026-12-26', 'WEEKLY'), dayLocked('2026-12-20', '2026-12-26', 'WEEKLY'), dayLocked('2026-11-30', '2026-12-26', 'MONTHLY'), dayLocked('2026-01-01', '2026-12-26', 'YEARLY'), dayLocked('2026-12-31', '2027-01-01', 'NONE')]).toEqual([false, true, false, true, true, false, false]);
    expect([monthLocked('2026-11', '2026-12-26', 'DAILY'), monthLocked('2026-11', '2026-12-26', 'YEARLY'), monthLocked('2026-12', '2027-01-01', 'NONE')]).toEqual([true, false, false]);
  });
  it('đơn vị theo mốc thời gian', () => { const h = [{ fromDay: '2026-11-01', unitId: 1 }, { fromDay: '2026-12-10', unitId: 2 }]; expect([unitOn(h, 9, '2026-10-31'), unitOn(h, 9, '2026-12-09'), unitOn(h, 9, '2026-12-10'), unitOn([], 9, '2020-01-01')]).toEqual([null, 1, 2, 9]); });
});
describe('công thức cột', () => {
  it('tính đúng thứ tự, nhận dấu phẩy, so sánh', () => { expect(evaluate('([A] + 2,5) * 2 - -1', { A: '1,5' })).toBe(9); expect(evaluate('[A] + [B] <= 3 && [A] == 1', { A: 1, B: 2 })).toBe(true); expect(refs('[a]+[B]-[a]')).toEqual(['A', 'B']); });
  it('không chạy được mã lạ', () => { for (const x of ['process.exit()', '[A', '1 +', '2 ** 3', 'alert(1)', '1; 2', '']) expect(() => evaluate(x, {})).toThrow(); });
  it('cột hỏng hoặc quay vòng chỉ báo ở cột đó', () => { const r = computeColumns([{ key: 'A', formula: '[B]+1' }, { key: 'B', formula: '2*3' }, { key: 'C', formula: '[D]' }, { key: 'D', formula: '[C]' }, { key: 'E', formula: '1/[X]' }], { X: 0 }); expect(r.values).toEqual({ A: 7, B: 6 }); expect(Object.keys(r.errors).sort()).toEqual(['C', 'D', 'E']); });
  it('tiêu đề nhiều tầng gộp đúng ô', () => {
    const x = (id: number, kind: string, parentId: number | null, sortOrder: number, active = true) => ({ id, kind, parentId, name: `${id}`, color: '', sortOrder, active });
    const h = headCells([x(1, 'GROUP', null, 1), x(2, 'NUMBER', 1, 1), x(3, 'GROUP', 1, 2), x(4, 'NUMBER', 3, 1), x(5, 'NUMBER', 3, 2), x(6, 'TEXT', null, 2), x(7, 'NUMBER', null, 3, false)]);
    expect(h.rows).toBe(3); expect(h.columns.map((c) => c.id)).toEqual([2, 4, 5, 6]); expect(h.cells.map((c) => [c.item.id, c.row, c.col, c.rows, c.cols])).toEqual([[1, 0, 0, 1, 3], [6, 0, 3, 3, 1], [2, 1, 0, 2, 1], [3, 1, 1, 1, 2], [4, 2, 1, 1, 1], [5, 2, 2, 1, 1]]);
  });
});
describe('ngày lễ', () => {
  it('đổi đúng mùng 1 Tết và Giỗ Tổ', () => { expect([lunarToSolar(1, 1, 2025), lunarToSolar(1, 1, 2026), lunarToSolar(1, 1, 2027), lunarToSolar(10, 3, 2026)]).toEqual(['2025-01-29', '2026-02-17', '2027-02-06', '2026-04-26']); });
  it('nghỉ bù khi lễ trùng cuối tuần, không trùng ngày', () => { const p = planHolidays({ year: 2027, tetFrom: -2, tetDays: 5, sept: 'AFTER', makeUp: true }); expect(new Set(p.map((d) => d.day)).size).toBe(p.length); expect(p.filter((d) => d.ruleKey.startsWith('SUBSTITUTE')).length).toBeGreaterThan(0); });
});
