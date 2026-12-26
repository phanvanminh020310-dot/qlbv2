import { z } from 'zod';
import { FILTER_OPS, type GridFilter } from '@qlbs/rules';

const word = z.string().max(300), many = z.array(word).max(500, 'Chọn tối đa 500 giá trị một cột');
const ColFilter = z.object({ op: z.enum(FILTER_OPS).optional(), a: word.optional(), b: word.optional(), in: many.optional(), no: many.optional() });
/** Trên địa chỉ gọi máy chủ bộ lọc là chuỗi JSON; trong trình duyệt nó là đối tượng sẵn. */
const json = (v: unknown) => { if (typeof v !== 'string') return v; try { return JSON.parse(v) as unknown; } catch { return v; } };
/** Phần lọc và sắp xếp theo cột, ghép vào câu hỏi của mọi danh sách. `order` là tên cột, có dấu trừ phía trước là xếp ngược. */
export const gridQuery = { filter: z.preprocess(json, z.record(z.string().max(60), ColFilter).refine((f) => Object.keys(f).length <= 40, 'Lọc quá nhiều cột')).optional() as unknown as z.ZodOptional<z.ZodType<GridFilter>>, order: z.string().regex(/^-?[\w.]{1,60}$/).optional() };
/** Hỏi các giá trị đang có của một cột, để bày ra cho người dùng chọn. */
export const ValuesQuery = z.object({ col: z.string().regex(/^[\w.]{1,60}$/), find: z.string().max(100).default('') });
export const GridValues = z.object({ items: z.array(z.object({ value: z.string(), count: z.number() })), /** Còn giá trị chưa hiện, phải gõ để tìm. */ more: z.boolean() });
export type GridValues = z.infer<typeof GridValues>;
/** Cách một người bày một bảng: cột nào hiện, thứ tự và độ rộng. */
export const GridLayout = z.object({ cols: z.array(z.string().max(60)).min(1, 'Giữ lại ít nhất một cột').max(120), widths: z.record(z.string().max(60), z.number().int().min(48).max(1200)).default({}) });
export type GridLayout = z.infer<typeof GridLayout>;
export const GridName = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
export const GridLayouts = z.object({ mine: z.record(z.string(), GridLayout), /** Cách bày chung cho cả bệnh viện. */ shared: z.record(z.string(), GridLayout) });
export type GridLayouts = z.infer<typeof GridLayouts>;
