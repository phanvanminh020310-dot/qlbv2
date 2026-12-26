/** Máy ở phòng khám và những lần mở máy. Mã QR chỉ sống vài chục giây nên nằm trong bộ nhớ, không ghi vào đây. */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { at, now, word } from './common.ts';
import { clinicRooms, dutyPosts, roomVisits } from './duty.ts';
import { people } from './people.ts';

/** Máy tự khai tên lần đầu hỏi máy chủ; người quản lý đặt tên dễ nhớ hoặc cho miễn quét. */
export const kioskTerminals = pgTable('kiosk_terminals', {
  id: serial('id').primaryKey(), roomId: integer('room_id').notNull().references(() => clinicRooms.id, { onDelete: 'cascade' }), code: text('code').notNull(), label: word('label'), ip: word('ip'), agent: word('agent'),
  free: boolean('free').default(false).notNull(), firstSeenAt: now('first_seen_at'), lastSeenAt: now('last_seen_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('kiosk_terminals_uq').on(t.roomId, t.code)]);

/** Một lần mở máy đến hết ca. Không có `terminalId` là mở khẩn cấp mọi máy của phòng. */
export const kioskUnlocks = pgTable('kiosk_unlocks', {
  id: serial('id').primaryKey(), roomId: integer('room_id').notNull().references(() => clinicRooms.id, { onDelete: 'cascade' }), terminalId: integer('terminal_id').references(() => kioskTerminals.id, { onDelete: 'cascade' }),
  method: text('method').$type<'FACE' | 'PIN' | 'RELEASE'>().notNull(), postId: integer('post_id').references(() => dutyPosts.id, { onDelete: 'cascade' }), personId: integer('person_id').references(() => people.id), visitId: integer('visit_id').references(() => roomVisits.id, { onDelete: 'set null' }),
  /** Những người đang trực lúc mở bằng mã hoặc mở khẩn cấp. Đổi người hay đổi ca là máy khoá lại. */
  roster: word('roster'), openedBy: integer('opened_by').references(() => people.id), openedName: word('opened_name'), reason: word('reason'), openedAt: now('opened_at'), until: at('until').notNull(), endedAt: at('ended_at'), endReason: word('end_reason'),
}, (t) => [index('kiosk_unlocks_open_idx').on(t.roomId).where(sql`${t.endedAt} is null`)]);
