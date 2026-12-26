/** Quy tắc phân quyền, mang nguyên từ phần mềm cũ. Hàm thuần, không đụng cơ sở dữ liệu. */
export type Scope = 'OWN' | 'DEPT' | 'ALL';
export const SUPER_ADMIN = 'SUPER_ADMIN';
const RANK: Record<Scope, number> = { OWN: 1, DEPT: 2, ALL: 3 };

export const widestScope = (scopes: Scope[]): Scope =>
  scopes.reduce<Scope>((a, b) => (RANK[b] > RANK[a] ? b : a), 'OWN');

const live = (expiresAt: Date | null | undefined, now: Date) => !expiresAt || expiresAt > now;

/** Cấp thêm trước, thu hồi sau: thu hồi luôn thắng. Ngoại lệ hết hạn thì bỏ qua. */
export function effectivePermissions(
  base: string[], overrides: { code: string; effect: 'GRANT' | 'DENY'; expiresAt?: Date | null }[], now = new Date(),
): string[] {
  const out = new Set(base);
  const active = overrides.filter((o) => live(o.expiresAt, now));
  for (const o of active) if (o.effect === 'GRANT') out.add(o.code);
  for (const o of active) if (o.effect === 'DENY') out.delete(o.code);
  return [...out].sort();
}

/** Ngoại lệ phạm vi còn hạn thay hẳn phạm vi của vai trò; quản trị tối cao luôn toàn viện. */
export function effectiveScope(input: {
  scope: Scope; departmentIds: number[]; isSuperAdmin?: boolean;
  override?: { scope: Scope; departmentIds?: number[] | null; expiresAt?: Date | null } | null; now?: Date;
}): { scope: Scope; departmentIds: number[] } {
  const base = [...new Set(input.departmentIds)];
  if (input.isSuperAdmin) return { scope: 'ALL', departmentIds: base };
  const o = input.override;
  if (!o || !live(o.expiresAt, input.now ?? new Date())) return { scope: input.scope, departmentIds: base };
  if (o.scope === 'OWN') return { scope: 'OWN', departmentIds: [] };
  if (o.scope === 'ALL') return { scope: 'ALL', departmentIds: base };
  const listed = [...new Set((o.departmentIds ?? []).filter((id) => Number.isInteger(id) && id > 0))];
  return { scope: 'DEPT', departmentIds: listed.length ? listed : base };
}

export interface Holder { isSuperAdmin: boolean; permissions: string[]; dataScope: Scope; departmentIds: number[] }
/** Không ai cấp được cho người khác thứ mình không có. Trả về lý do, hoặc null nếu được phép. */
export function grantProblem(actor: Holder, give: { permissions?: string[]; scope?: Scope; departmentIds?: number[] }): string | null {
  if (actor.isSuperAdmin) return null;
  if ((give.permissions ?? []).some((p) => !actor.permissions.includes(p))) return 'Bạn không thể cấp quyền mà chính bạn chưa có';
  if (give.scope && RANK[give.scope] > RANK[actor.dataScope]) return 'Bạn không thể cấp phạm vi rộng hơn phạm vi của chính bạn';
  if (actor.dataScope !== 'ALL' && (give.departmentIds ?? []).some((d) => !actor.departmentIds.includes(d))) return 'Bạn không thể giao khoa nằm ngoài phạm vi của chính bạn';
  return null;
}

export const DUTY_STAFF_ROLE = 'NHAN_VIEN_TRUC';
/** Danh mục có cả "Bác sĩ" và "Bác Sỹ"; đúng chức danh này thì luôn có vai trò trực khám. */
export const isDoctor = (title: string) => ['bac si', 'bac sy'].includes(title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim());
