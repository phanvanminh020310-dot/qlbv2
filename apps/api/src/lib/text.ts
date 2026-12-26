import { and, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

const FROM = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ';
const TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
/** Phải khớp với hàm `fold_vi` trong cơ sở dữ liệu. */
export const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/./gu, (c) => TO[FROM.indexOf(c)] ?? c);
/** Tìm không phân biệt dấu và chữ hoa; mọi từ gõ vào đều phải có, không cần liền nhau. `col` là cột `search`. */
export const has = (col: AnyPgColumn, q: string): SQL | undefined =>
  and(...plain(q).split(/\s+/).filter(Boolean).slice(0, 8).map((w) => sql`${col} like ${`%${w.replace(/[\\%_]/g, '\\$&')}%`}`));
/** Ngày hôm nay theo giờ Việt Nam. */
export const today = (now = Date.now()) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
/** Đầu ngày theo giờ Việt Nam, cộng thêm số ngày. */
export const dayStart = (day: string, plus = 0) => new Date(Date.parse(`${day}T00:00:00+07:00`) + plus * 86_400_000);
export const dmy = (day: string) => day.split('-').reverse().join('/');
