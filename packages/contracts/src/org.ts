import { z } from 'zod';
import { GrantScope, id, need, seen, text } from './base.ts';

const order = z.number().int().min(0).max(100_000);
export const UnitKind = z.enum(['VIEN', 'KHOI', 'KHOA', 'PHONG', 'BAN', 'TRUNG_TAM', 'TO']);
export const UnitItem = z.object({
  id: z.number(), code: z.string(), name: z.string(), shortName: z.string(), kind: UnitKind, parentId: z.number().nullable(), depth: z.number(), headName: z.string(), phone: z.string(), email: z.string(), note: z.string(),
  sortOrder: z.number(), active: z.boolean(), people: z.number(), updatedAt: z.string(),
});
export type UnitItem = z.infer<typeof UnitItem>;
export const UnitInput = z.object({ code: need('mã đơn vị', 50), name: need('tên đơn vị', 200), shortName: text(100), kind: UnitKind, parentId: id.nullable(), headName: text(150), phone: text(50), email: text(150), note: text(1000), sortOrder: order, active: z.boolean(), updatedAt: seen });
export type UnitInput = z.infer<typeof UnitInput>;

export const CatalogName = z.enum(['chuc-danh', 'chuc-vu', 'loai-nhan-vien', 'nguon-von']);
export type CatalogName = z.infer<typeof CatalogName>;
export const CatalogItem = z.object({ id: z.number(), code: z.string(), name: z.string(), note: z.string(), doctor: z.boolean(), sortOrder: z.number(), active: z.boolean(), used: z.number(), updatedAt: z.string() });
export type CatalogItem = z.infer<typeof CatalogItem>;
export const CatalogInput = z.object({ code: need('mã', 50), name: need('tên', 150), note: text(500), doctor: z.boolean().default(false), sortOrder: order, active: z.boolean(), updatedAt: seen });
export type CatalogInput = z.infer<typeof CatalogInput>;

export const RoleItem = z.object({ id: z.number(), code: z.string(), name: z.string(), description: z.string(), scope: GrantScope, permissions: z.array(z.string()), builtin: z.boolean(), active: z.boolean(), sortOrder: z.number(), people: z.number(), updatedAt: z.string() });
export type RoleItem = z.infer<typeof RoleItem>;
export const RoleInput = z.object({ name: need('tên vai trò', 150), description: text(500), scope: GrantScope, permissions: z.array(z.string().max(60)).max(200), active: z.boolean(), updatedAt: seen });
export type RoleInput = z.infer<typeof RoleInput>;
