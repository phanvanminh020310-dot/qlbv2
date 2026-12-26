import { describe, expect, it } from 'vitest';
import { compareCells, describeFilter, foldVi, passes, readNumber, usable, type CellValue, type ColType } from '../src/index.ts';

describe('đọc số người dùng gõ', () => {
  it.each([['1.250.000', 1_250_000], ['1250000', 1_250_000], ['12,5', 12.5], ['12.5', 12.5], ['5tr', 5_000_000], ['5 triệu', 5_000_000], ['1,2 tỷ', 1_200_000_000], ['300k', 300_000], ['300 nghìn', 300_000], ['-3', -3], ['1.250.000 đồng', 1_250_000], ['1.000', 1000], ['20%', 20]])('%s', (a, b) => expect(readNumber(a)).toBeCloseTo(b, 6));
  it.each(['', 'abc', '5 cái', '-', '1,2,3'])('không nhận %s', (a) => expect(readNumber(a)).toBeNull());
});

describe('một ô có qua bộ lọc không', () => {
  const ok = (v: CellValue, t: ColType, f: object) => passes(v, f, t);
  it('chữ không phân biệt dấu và chữ hoa', () => {
    expect(ok('Máy Tính HP', 'text', { op: 'has', a: 'may tinh' })).toBe(true); expect(ok('Máy tính', 'text', { op: 'starts', a: 'tính' })).toBe(false);
    expect(ok('Máy tính', 'text', { op: 'eq', a: 'may tinh' })).toBe(true); expect(ok('Máy tính', 'text', { op: 'ne', a: 'may tinh' })).toBe(false); expect(ok('100% mới', 'text', { op: 'has', a: '0%' })).toBe(true); });
  it('ô trống chỉ khớp khi hỏi đúng ô trống', () => {
    for (const v of ['', null, undefined, []]) { expect(ok(v, 'text', { op: 'empty' })).toBe(true); expect(ok(v, 'text', { op: 'hasNot', a: 'x' })).toBe(false); expect(ok(v, 'text', { op: 'ne', a: 'x' })).toBe(false); expect(ok(v, 'text', { in: ['', 'x'] })).toBe(true); expect(ok(v, 'text', { no: ['x'] })).toBe(true); }
    expect(ok(null, 'number', { op: 'le', a: '5' })).toBe(false); });
  it('khoảng tiền gõ tắt, thiếu một đầu vẫn dùng được', () => {
    expect(ok(7_000_000, 'money', { op: 'between', a: '5tr', b: '10tr' })).toBe(true); expect(ok(7_000_000, 'money', { op: 'between', b: '5tr' })).toBe(false); expect(ok(0, 'number', { op: 'eq', a: '0' })).toBe(true); });
  it('ngày chọn được cả năm, cả tháng; giờ tính theo Việt Nam', () => {
    expect(ok('2024-03-15', 'date', { in: ['2024'] })).toBe(true); expect(ok('2024-03-15', 'date', { in: ['2024-04'] })).toBe(false); expect(ok('2024-03-15', 'date', { no: ['2024-03'] })).toBe(false);
    expect(ok('2024-03-14T18:00:00.000Z', 'time', { op: 'eq', a: '2024-03-15' })).toBe(true); expect(ok('2024-03-15', 'date', { op: 'between', a: '2024-03-15', b: '2024-03-15' })).toBe(true); });
  it('ô nhiều giá trị khớp khi có ít nhất một giá trị', () => { expect(ok(['A', 'B'], 'list', { in: ['B', 'C'] })).toBe(true); expect(ok(['A', 'B'], 'list', { op: 'hasNot', a: 'b' })).toBe(false); });
  it('điều kiện còn thiếu hoặc sai loại thì coi như chưa lọc', () => { expect(usable({ op: 'has', a: '  ' }, 'text')).toBeNull(); expect(usable({ op: 'ge', a: 'abc' }, 'money')).toBeNull(); expect(usable({ op: 'has', a: '1' }, 'number')).toBeNull(); expect(usable({ op: 'eq', a: '2024-13-40' }, 'date')).toBeNull(); expect(usable({ no: [] }, 'text')).toBeNull(); expect(usable({ in: [] }, 'text')).toEqual({ in: [] }); });
});

it('sắp xếp: số trong mã xếp theo giá trị, ô trống luôn nằm cuối, danh sách có sẵn theo thứ tự của nó', () => {
  const sort = (l: CellValue[], t: ColType, down = false, o?: string[]) => [...l].sort((a, b) => compareCells(a, b, t, down, o));
  expect(sort(['P10', '', 'P2', 'P1'], 'text')).toEqual(['P1', 'P2', 'P10', '']); expect(sort(['P10', null, 'P2'], 'text', true)).toEqual(['P10', 'P2', null]);
  expect(sort([5, null, 30, 4], 'number', true)).toEqual([30, 5, 4, null]); expect(sort(['B', 'A', 'C'], 'pick', false, ['C', 'A', 'B'])).toEqual(['C', 'A', 'B']);
});
it('nói lại bộ lọc bằng lời', () => {
  expect(describeFilter({ op: 'between', a: '5tr' }, 'money')).toBe('từ 5.000.000'); expect(describeFilter({ in: ['USED', ''] }, 'pick', { USED: 'Đang dùng' })).toBe('Đang dùng, Trống'); expect(describeFilter({ no: ['a', 'b', 'c'] }, 'text')).toBe('trừ a, b và 1 mục khác'); expect(describeFilter({ in: ['2024', '2023-05'] }, 'date')).toBe('Năm 2024, Tháng 05/2023');
});
it('bỏ dấu', () => expect(foldVi('Đỗ Thị Ưởng')).toBe('do thi uong'));
