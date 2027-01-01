import { z } from 'zod';
import { Day, GrantScope, Reach, id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';

/** Tình trạng dùng phần mềm, tách khỏi việc còn công tác hay không. */
export const AccountState = z.enum(['OPEN', 'LOCKED', 'PAUSED', 'NONE']);
export type AccountState = z.infer<typeof AccountState>;
export const PeopleQuery = z.object({
  q: z.string().trim().max(100).default(''), unitId: z.coerce.number().int().positive().optional(), roleId: z.coerce.number().int().positive().optional(),
  show: z.enum(['working', 'no-account', 'locked', 'left', 'deleted']).default('working'), page, pageSize: z.coerce.number().int().min(1).max(200).default(50), ...gridQuery,
});
export type PeopleQuery = z.infer<typeof PeopleQuery>;
export const PersonItem = z.object({
  id: z.number(), staffCode: z.string(), fullName: z.string(), profession: z.string(), positions: z.array(z.string()), unitId: z.number().nullable(), unitName: z.string(), phone: z.string(),
  username: z.string(), account: AccountState, roles: z.array(z.string()), hasFace: z.boolean(), lastSignInAt: z.string().nullable(), active: z.boolean(), employeeType: z.string(), email: z.string(), note: z.string(),
});
export type PersonItem = z.infer<typeof PersonItem>;
export const PeoplePage = paged(PersonItem);
export type PeoplePage = z.infer<typeof PeoplePage>;

export const GrantItem = z.object({
  id: z.number(), roleId: z.number().nullable(), permission: z.string().nullable(), name: z.string(), scope: GrantScope, unitIds: z.array(z.number()), units: z.array(z.string()),
  expiresAt: z.string().nullable(), expired: z.boolean(), reason: z.string(), grantedBy: z.string(), createdAt: z.string(),
});
export type GrantItem = z.infer<typeof GrantItem>;
export const PersonDetail = z.object({
  id: z.number(), staffCode: z.string(), fullName: z.string(), professionId: z.number().nullable(), employeeTypeId: z.number().nullable(), unitId: z.number().nullable(), unitName: z.string(), positionIds: z.array(z.number()),
  phone: z.string(), email: z.string(), note: z.string(), active: z.boolean(), deleted: z.boolean(), createdAt: z.string(), updatedAt: z.string(),
  /** Ngày bắt đầu làm việc: mốc đơn vị đầu tiên; người cũ từ đầu thì null. Chấm công chỉ tính từ ngày này. */
  startedOn: z.string().nullable(),
  account: z.object({ username: z.string(), state: AccountState, lockedUntil: z.string().nullable(), lastSignInAt: z.string().nullable(), sessions: z.number(), passwordChange: z.enum(['NONE', 'ADVISED', 'REQUIRED']) }).nullable(),
  isSuperAdmin: z.boolean(), access: z.record(z.string(), Reach), grants: z.array(GrantItem), face: z.object({ enrolledAt: z.string(), updatedAt: z.string() }).nullable(),
  units: z.array(z.object({ name: z.string(), from: z.string() })), canEdit: z.boolean(), canAccount: z.boolean(), canGrant: z.boolean(), canFace: z.boolean(),
});
export type PersonDetail = z.infer<typeof PersonDetail>;
const username = need('tên đăng nhập', 64).toLowerCase().regex(/^\S*$/, 'Tên đăng nhập không có khoảng trắng');
export const PersonInput = z.object({
  staffCode: text(64).regex(/^[A-Za-z0-9._-]*$/, 'Chỉ gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới'), fullName: need('họ tên', 150), professionId: id.nullable(), employeeTypeId: id.nullable(), unitId: id.nullable(), positionIds: z.array(id).max(20),
  phone: text(50), email: text(150).refine((v) => !v || z.email().safeParse(v).success, 'Thư điện tử chưa đúng'), note: text(1000), active: z.boolean(),
  /** Ngày bắt đầu làm việc khi thêm người mới hoặc sửa lại ngày bắt đầu; khi đổi đơn vị là ngày bắt đầu ở đơn vị mới. */
  unitFrom: Day.optional(), updatedAt: seen,
  /** Khi tắt Đang làm việc: ngày làm việc cuối, để bảng công chỉ tính đến ngày đó. */
  leftOn: Day.optional(),
});
export type PersonInput = z.infer<typeof PersonInput>;
/** Xem trước khi chuyển đơn vị: ngày nào đã chấm ở nơi cũ sẽ theo sang nơi mới, và vì sao chưa chuyển được. */
export const MoveQuery = z.object({ unitId: z.coerce.number().int().positive(), from: Day.optional() });
export const MovePreview = z.object({ to: z.string(), days: z.array(z.object({ day: z.string(), codes: z.array(z.string()), note: z.string(), unit: z.string() })), duty: z.boolean(), blocked: z.string() });
export type MovePreview = z.infer<typeof MovePreview>;
/** Có `username` thì mở luôn tài khoản cho người mới. */
export const NewPersonInput = PersonInput.extend({ username: username.optional() });
export const AccountInput = z.object({ username });
export const PersonSaved = z.object({ id: z.number(), message: z.string(), temporaryPassword: z.string().optional() });
export const AccountAction = z.object({ action: z.enum(['lock', 'open', 'unpause', 'sign-out', 'reset-password']) });
export type AccountAction = z.infer<typeof AccountAction>['action'];
export const GrantInput = z.object({
  roleId: id.nullable().default(null), permission: z.string().max(60).nullable().default(null), scope: GrantScope, unitIds: z.array(id).max(200).default([]), expiresOn: Day.nullable().default(null), reason: text(300).default(''),
}).superRefine((v, c) => {
  if (!v.roleId === !v.permission) c.addIssue({ code: 'custom', path: ['roleId'], message: 'Chọn một vai trò hoặc một quyền' });
  if (v.scope === 'UNITS' && !v.unitIds.length) c.addIssue({ code: 'custom', path: ['unitIds'], message: 'Chọn ít nhất một đơn vị' });
  if (v.permission && v.reason.length < 5) c.addIssue({ code: 'custom', path: ['reason'], message: 'Quyền lẻ cần ghi lý do, ít nhất 5 ký tự' });
});
export type GrantInput = z.infer<typeof GrantInput>;
export const PersonName = z.object({ id: z.number(), name: z.string(), unitId: z.number().nullable(), unit: z.string(), profession: z.string() });
export type PersonName = z.infer<typeof PersonName>;
