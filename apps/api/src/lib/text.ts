import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

const FROM = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ';
const TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
export const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/./gu, (c) => TO[FROM.indexOf(c)] ?? c);
/** Tìm không phân biệt dấu và chữ hoa; ký tự % và _ không có nghĩa đặc biệt. */
export const has = (col: AnyPgColumn, q: string): SQL => sql`position(${plain(q)} in translate(lower(normalize(${col}, NFC)), ${FROM}, ${TO})) > 0`;
/** Ngày hôm nay theo giờ Việt Nam. */
export const today = (now = Date.now()) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
