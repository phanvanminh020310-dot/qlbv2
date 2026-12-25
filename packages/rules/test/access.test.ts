import { describe, expect, it } from 'vitest';
import { effectivePermissions, effectiveScope, widestScope } from '../src/index.ts';
const now = new Date('2026-12-26T00:00:00Z'), qua = new Date('2026-12-25T00:00:00Z'), mai = new Date('2026-12-27T00:00:00Z');

describe('quyền hiệu lực', () => {
  it('thu hồi thắng cấp thêm', () =>
    expect(effectivePermissions(['a'], [{ code: 'b', effect: 'GRANT' }, { code: 'b', effect: 'DENY' }], now)).toEqual(['a']));
  it('bỏ qua ngoại lệ hết hạn, kể cả thu hồi', () =>
    expect(effectivePermissions(['a'], [{ code: 'a', effect: 'DENY', expiresAt: qua }, { code: 'b', effect: 'GRANT', expiresAt: mai }], now)).toEqual(['a', 'b']));
});
describe('phạm vi dữ liệu', () => {
  it('lấy phạm vi rộng nhất, không có vai trò thì chỉ của mình', () => {
    expect(widestScope(['OWN', 'ALL', 'DEPT'])).toBe('ALL'); expect(widestScope([])).toBe('OWN');
  });
  it('ngoại lệ thu hẹp có hiệu lực thật', () =>
    expect(effectiveScope({ scope: 'ALL', departmentIds: [1], override: { scope: 'OWN' }, now })).toEqual({ scope: 'OWN', departmentIds: [] }));
  it('ngoại lệ theo khoa thay danh sách khoa cũ', () =>
    expect(effectiveScope({ scope: 'DEPT', departmentIds: [1], override: { scope: 'DEPT', departmentIds: [2, 2, -1] }, now })).toEqual({ scope: 'DEPT', departmentIds: [2] }));
  it('hết hạn thì quay về vai trò; quản trị tối cao không bị ngoại lệ chặn', () => {
    expect(effectiveScope({ scope: 'DEPT', departmentIds: [1], override: { scope: 'ALL', expiresAt: qua }, now })).toEqual({ scope: 'DEPT', departmentIds: [1] });
    expect(effectiveScope({ scope: 'OWN', departmentIds: [], isSuperAdmin: true, override: { scope: 'OWN' }, now }).scope).toBe('ALL');
  });
});
