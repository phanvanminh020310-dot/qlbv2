/** Quy tắc phân quyền. Mỗi quyền có phạm vi riêng: rộng ở việc này không làm rộng việc khác. Hàm thuần. */
import { PERMISSIONS, isPermission, type GrantScope, type Permission } from './permissions.ts';

/** `'ALL'` toàn viện; danh sách đơn vị; danh sách rỗng là chỉ của chính mình. */
export type Reach = 'ALL' | number[];
export type Access = Partial<Record<Permission, Reach>>;
export interface Grant { permissions: readonly string[]; scope: GrantScope; unitIds: number[]; expiresAt?: Date | null }

const union = (a: Reach | undefined, b: Reach): Reach => a === 'ALL' || b === 'ALL' ? 'ALL' : [...new Set([...(a ?? []), ...b])].sort((x, y) => x - y);
export const scopeReach = (scope: GrantScope, unitIds: number[], homeUnitId: number | null): Reach =>
  scope === 'ALL' ? 'ALL' : scope === 'UNITS' ? [...new Set(unitIds)] : scope === 'HOME' && homeUnitId ? [homeUnitId] : [];

export function resolveAccess(grants: Grant[], homeUnitId: number | null, now = new Date()): Access {
  const out: Access = {};
  for (const g of grants) {
    if (g.expiresAt && g.expiresAt <= now) continue;
    const reach = scopeReach(g.scope, g.unitIds, homeUnitId);
    for (const p of g.permissions) {
      if (!isPermission(p)) continue;
      if (PERMISSIONS[p].wholeOnly && reach !== 'ALL') continue;
      out[p] = union(out[p], reach);
    }
  }
  return out;
}
export const fullAccess = (): Access => Object.fromEntries(Object.keys(PERMISSIONS).map((p) => [p, 'ALL'])) as Access;

export const covers = (mine: Reach | undefined, want: Reach): boolean => mine === 'ALL' || (mine !== undefined && want !== 'ALL' && want.every((u) => mine.includes(u)));

export interface Holder { id: number; isSuperAdmin: boolean; access: Access }
/**
 * Người giao quyền có thể giao việc chuyên môn mà mình không làm (tách người quản trị với người làm việc),
 * nhưng chỉ cho đơn vị trong phạm vi mình. Quyền quản trị thì phải đang có mới giao được.
 */
export function grantProblem(me: Holder, give: { permissions: readonly string[]; reach: Reach; toId?: number }): string | null {
  if (me.isSuperAdmin) return null;
  if (give.toId === me.id) return 'Bạn không thể tự giao quyền cho chính mình. Hãy nhờ người quản trị khác.';
  if (!covers(me.access['people.grant'], give.reach)) return 'Phạm vi này rộng hơn phạm vi bạn được giao quyền';
  const missing = give.permissions.filter((p) => isPermission(p) && PERMISSIONS[p].guarded && !covers(me.access[p as Permission], give.reach));
  return missing.length ? `Bạn chưa có quyền "${PERMISSIONS[missing[0] as Permission].label}" nên không giao được` : null;
}
/** Đổi mật khẩu hay khoá người có quyền quản trị mà mình không có là một cách chiếm quyền. */
export function outranks(target: Holder, me: Holder): boolean {
  if (me.isSuperAdmin) return false;
  if (target.isSuperAdmin) return true;
  return Object.entries(target.access).some(([p, r]) => PERMISSIONS[p as Permission].guarded && !covers(me.access[p as Permission], r));
}
