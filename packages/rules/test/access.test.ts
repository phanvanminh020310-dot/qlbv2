import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLES, PERMISSIONS, covers, fullAccess, grantProblem, isPermission, outranks, resolveAccess, type Holder } from '../src/index.ts';

const role = (code: string) => DEFAULT_ROLES.find((r) => r.code === code)!.permissions;
const g = (code: string, scope: 'SELF' | 'HOME' | 'UNITS' | 'ALL', unitIds: number[] = [], expiresAt: Date | null = null) => ({ permissions: role(code), scope, unitIds, expiresAt });
const who = (id: number, access: Holder['access'], isSuperAdmin = false): Holder => ({ id, access, isSuperAdmin });

describe('phạm vi theo từng quyền', () => {
  it('toàn viện ở việc này không lan sang việc khác', () => {
    const a = resolveAccess([g('TAI_CHINH', 'ALL'), g('THU_KY_KHOA', 'HOME')], 5);
    expect(a['record.view']).toBe('ALL'); expect(a['time.edit']).toEqual([5]);
  });
  it('gộp nhiều lần giao; khoa mình đi theo người khi chuyển khoa', () => {
    const list = [g('XEP_LICH', 'HOME'), g('XEP_LICH', 'UNITS', [7, 9])];
    expect(resolveAccess(list, 5)['duty.arrange']).toEqual([5, 7, 9]); expect(resolveAccess(list, 6)['duty.arrange']).toEqual([6, 7, 9]);
    expect(resolveAccess([{ permissions: ['claim.fix'], scope: 'SELF', unitIds: [] }], 5)['claim.fix']).toEqual([]);
  });
  it('hết hạn thì mất; quyền chỉ có nghĩa toàn viện không nhận phạm vi khoa; quyền lạ bị bỏ', () => {
    const now = new Date('2026-12-26T00:00:00Z');
    expect(resolveAccess([g('XEP_LICH', 'HOME', [], now)], 5, now)).toEqual({});
    expect(resolveAccess([g('KE_HOACH', 'HOME')], 5)['duty.run']).toBeUndefined();
    expect(resolveAccess([{ permissions: ['khong.co', '__proto__'], scope: 'ALL', unitIds: [] }], 5)).toEqual({});
  });
  it('so phạm vi', () => { expect(covers('ALL', 'ALL')).toBe(true); expect(covers([1, 2], [2])).toBe(true); expect(covers([1], [2])).toBe(false); expect(covers([1], 'ALL')).toBe(false); expect(covers(undefined, [])).toBe(false); });
});

describe('giao quyền', () => {
  const admin = who(1, resolveAccess([g('QUAN_TRI', 'ALL')], 1)), sup = who(9, fullAccess(), true);
  it('quản trị giao được việc chuyên môn mình không làm, không giao được quyền quản trị mình không có', () => {
    expect(grantProblem(admin, { permissions: role('THU_KY_KHOA'), reach: [3], toId: 2 })).toBeNull();
    expect(grantProblem(admin, { permissions: ['backup.restore'], reach: 'ALL', toId: 2 })).toMatch(/Phục hồi/);
    expect(grantProblem(sup, { permissions: ['backup.restore'], reach: 'ALL', toId: 9 })).toBeNull();
  });
  it('không tự giao cho mình, không giao ra ngoài phạm vi', () => {
    expect(grantProblem(admin, { permissions: [], reach: [], toId: 1 })).toMatch(/chính mình/);
    const khoa = who(4, { 'people.grant': [3] }); expect(grantProblem(khoa, { permissions: ['time.edit'], reach: [3], toId: 2 })).toBeNull(); expect(grantProblem(khoa, { permissions: ['time.edit'], reach: [8], toId: 2 })).toBeTruthy();
  });
  it('không đổi mật khẩu của người có quyền quản trị cao hơn mình', () => {
    expect(outranks(sup, admin)).toBe(true); expect(outranks(who(2, { 'time.edit': 'ALL' }), admin)).toBe(false); expect(outranks(who(3, { 'backup.restore': 'ALL' }), admin)).toBe(true); expect(outranks(sup, sup)).toBe(false);
  });
});
it('vai trò có sẵn chỉ dùng quyền có thật; quyền chỉ toàn viện không nằm trong vai trò cấp khoa', () => {
  for (const r of DEFAULT_ROLES) for (const p of r.permissions) { expect(isPermission(p), p).toBe(true); if (r.scope !== 'ALL') expect(PERMISSIONS[p].wholeOnly, `${r.code} ${p}`).toBeUndefined(); }
  expect(new Set(DEFAULT_ROLES.map((r) => r.code)).size).toBe(DEFAULT_ROLES.length);
});
