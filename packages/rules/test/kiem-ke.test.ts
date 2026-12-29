import { describe, expect, it } from 'vitest';
import { SUMMARY_KEYS, signatures, summarize, type CountedItem } from '../src/index.ts';

const one = (n: number, more: Partial<CountedItem> = {}): CountedItem => ({ modelId: 5, modelCode: 'M5', modelName: 'Máy tính HP', modelGroup: '', modelPrice: 0, groupCode: '01', groupName: 'Máy tính', name: `Máy ${n}`, unit: 'Cái', qty: 1, cost: 1_000_000 * n, expected: true, found: true, result: 'MATCH', added: false, condition: 'GOOD', bookCondition: 'GOOD', grade: null, bookStatus: 'USED', settle: '', ...more });
const own = (n: number, note = '') => ({ own: { code: `CNTT-MT-00000${n}`, detail: `SN ${n}`, note, price: 1_000_000 * n } });

describe('bản in kiểm kê', () => {
  it('bảng tổng hợp gộp các máy cùng mẫu vào một dòng', () => {
    const { sections } = summarize([one(1), one(2, { result: 'MOVED' })], [], false); expect(sections.flatMap((s) => s.rows)).toMatchObject([{ code: 'M5', note: 'Sai vị trí 1' }]); expect(sections[0]!.rows[0]!.detail).toBeUndefined();
  });
  it('bản chi tiết: mỗi tài sản một dòng, giữ ghi chú riêng, dòng cộng bằng bảng tổng hợp', () => {
    const l = [one(1), one(2, { result: 'MOVED' }), one(3, { result: 'MISSING', found: false }), one(4, { result: 'EXTRA', expected: false })], notes = ['', 'Sai vị trí', 'Thiếu', 'Thừa'];
    const a = summarize(l, [], false), b = summarize(l.map((r, i) => ({ ...r, ...own(i + 1, notes[i]) })), [], false), rows = b.sections.flatMap((s) => s.rows);
    expect(rows.map((r) => [r.code, r.note, r.detail])).toEqual(notes.map((x, i) => [`CNTT-MT-00000${i + 1}`, x, `SN ${i + 1}`])); expect(b.total).toEqual(a.total); expect(SUMMARY_KEYS.length).toBe(18);
  });
  it('tài sản đã giảm cũng đứng dòng riêng ở bản chi tiết', () => {
    const gone = { modelId: 5, modelCode: 'M5', modelName: 'Máy tính HP', modelGroup: '', modelPrice: 0, groupCode: '01', groupName: 'Máy tính', name: 'Máy 9', unit: 'Cái', qty: 1, ...own(9, 'Thanh lý, TL-1') }, { sections, total } = summarize([{ ...one(1), ...own(1) }], [gone], false);
    expect(sections.flatMap((s) => s.rows).map((r) => [r.code, r.note])).toEqual([['CNTT-MT-000001', ''], ['CNTT-MT-000009', 'Thanh lý, TL-1']]); expect(total).toEqual(summarize([one(1)], [{ ...gone, own: undefined }], false).total);
  });
  it('người ký chọn ẩn tên thì bản in giữ vị trí ký, không in tên; vai trò tự thêm giữ nguyên chữ', () => {
    const signs = signatures([
      { name: 'Nguyễn Văn A', rank: 'T1', role: 'Uỷ viên', signTitle: 'PHỤ TRÁCH CNTT', slot: 'it', showName: false },
      { name: 'Trần Thị B', role: 'Kiểm soát chất lượng', signTitle: 'BAN KIỂM SOÁT', slot: 'ban_kiem_soat' },
    ], 'Người lập', 'Thủ trưởng');
    expect(signs).toEqual([
      { title: 'PHỤ TRÁCH CNTT', names: [] },
      { title: 'BAN KIỂM SOÁT', names: ['Trần Thị B'] },
    ]);
  });
});
