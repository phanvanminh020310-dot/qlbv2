/** Phẫu thuật, thủ thuật: danh mục kỹ thuật, giá theo ngày, bộ tỷ lệ, phiếu và phần tiền của từng người. */
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, index, integer, jsonb, numeric, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { PtttConfig, PtttMethod, PtttMode, PtttPaid, PtttState } from '@qlbs/rules';
import { at, folded, now, units, word } from './common.ts';
import { people } from './people.ts';

/** Tiền đồng nguyên. */
const dong = (name: string) => bigint(name, { mode: 'number' }).default(0).notNull(), percent = (name: string) => numeric(name, { precision: 7, scale: 4, mode: 'number' });

export const ptttServices = pgTable('pttt_services', {
  id: serial('id').primaryKey(), /** Mã hàng hoá của HIS, không trùng. */ hh: text('hh').notNull(), code: text('code').notNull(), name: text('name').notNull(), groupName: word('group_name'), /** Mục trong quyết định và số khoa làm: hai điều riêng, tách từ cột Nhóm cũ. */ section: word('section'), depts: integer('depts'),
  /** Loại PT/TT: PDB, P1… T3; `pending` ghi điều đang chờ xác nhận về loại. */ klass: word('klass'), pending: word('pending'), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
  search: folded(sql`fold_vi(hh || ' ' || code || ' ' || name)`),
}, (t) => [uniqueIndex('pttt_services_hh_uq').on(t.hh), index('pttt_services_search_idx').using('gin', sql`${t.search} gin_trgm_ops`), check('pttt_services_depts', sql`${t.depts} in (1, 2)`)]);

/** Đổi giá là thêm một dòng với ngày áp dụng mới, giá cũ vẫn còn cho phiếu cũ. */
export const ptttPrices = pgTable('pttt_prices', {
  id: serial('id').primaryKey(), serviceId: integer('service_id').notNull().references(() => ptttServices.id, { onDelete: 'cascade' }), fromDay: date('from_day').notNull(),
  request: dong('request'), hospital: dong('hospital'), createdBy: integer('created_by'), createdAt: now('created_at'),
}, (t) => [uniqueIndex('pttt_prices_uq').on(t.serviceId, t.fromDay), check('pttt_prices_positive', sql`${t.request} >= 0 and ${t.hospital} >= 0`)]);

export const ptttRules = pgTable('pttt_rules', {
  id: serial('id').primaryKey(), name: text('name').notNull(), fromDay: date('from_day').notNull(), basis: word('basis'), /** Đã có văn bản chính thức. */ official: boolean('official').default(false).notNull(),
  config: jsonb('config').$type<PtttConfig>().notNull(), createdBy: integer('created_by'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('pttt_rules_day_uq').on(t.fromDay)]);

export const ptttCases = pgTable('pttt_cases', {
  id: serial('id').primaryKey(), state: text('state').$type<PtttState>().default('NHAP').notNull(), kcb: text('kcb').notNull(), /** Mã KCB bỏ dấu, chữ thường, để dò trùng. */ kcbKey: text('kcb_key').notNull(),
  patient: text('patient').notNull(), birth: word('birth'), gender: word('gender'), ref: word('ref'), room: word('room'),
  unitId: integer('unit_id').notNull().references(() => units.id), partnerUnitId: integer('partner_unit_id').references(() => units.id), deptCount: integer('dept_count').default(1).notNull(), startAt: at('start_at').notNull(), /** Không ghi giờ thì `startAt` là đầu ngày. */ timed: boolean('timed').default(true).notNull(), endAt: at('end_at'),
  mode: text('mode').$type<PtttMode>().notNull(), method: text('method').$type<PtttMethod>().default('CHI_TIET').notNull(),
  /** Kỹ thuật ghi lại như lúc lập phiếu, danh mục đổi sau cũng không ảnh hưởng. */
  serviceId: integer('service_id').references(() => ptttServices.id), serviceHh: text('service_hh').notNull(), serviceCode: text('service_code').notNull(), serviceName: text('service_name').notNull(), serviceGroup: word('service_group'), section: word('section'), /** Nội dung của mục khi chia theo mục. */ item: word('item'), klass: word('klass'),
  qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).default(1).notNull(), unitPrice: dong('unit_price'), price: dong('price'), /** Trống là chưa biết chi phí. */ cost: bigint('cost', { mode: 'number' }), paid: text('paid').$type<PtttPaid>().default('CHO').notNull(),
  base: dong('base'), peopleTotal: dong('people_total'), fundTotal: dong('fund_total'), /** Phụ cấp PT/TT, lấy từ Quỹ bệnh viện, không nằm trong tiền đem chia. */ allowanceTotal: dong('allowance_total'), ruleId: integer('rule_id').notNull().references(() => ptttRules.id), note: word('note'),
  /** Ảnh minh chứng nằm ở bảng `files`, gắn với đúng số tiền, mã KCB và họ tên lúc tải lên. Không đặt khoá ngoại để việc chuyển, dọn bảng `files` không vướng phân hệ này. */
  proofId: integer('proof_id'), proof: jsonb('proof').$type<{ amount: number; kcb: string; patient: string }>(),
  doneAt: at('done_at'), doneBy: integer('done_by'), approvedAt: at('approved_at'), approvedBy: integer('approved_by'), /** Lý do bị trả lại; hoàn tất lại thì xoá. */ returned: word('returned'), createdBy: integer('created_by').references(() => people.id), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at'),
  /** Dòng của sổ phẫu thuật mà phiếu này lập từ đó, để nhập lại sổ không ra phiếu trùng. */ bookKey: text('book_key'), /** Lần cuối sổ ghi vào phiếu; còn bằng `updatedAt` là chưa ai sửa, nhập sổ mới được ghi đè. */ bookAt: at('book_at'),
  search: folded(sql`fold_vi(kcb || ' ' || patient || ' ' || ref || ' ' || service_code || ' ' || service_name)`),
}, (t) => [
  uniqueIndex('pttt_cases_pack_uq').on(t.kcbKey).where(sql`${t.mode} = 'GOI' and ${t.deletedAt} is null`), uniqueIndex('pttt_cases_book_uq').on(t.bookKey).where(sql`${t.deletedAt} is null`), index('pttt_cases_kcb_idx').on(t.kcbKey), index('pttt_cases_unit_idx').on(t.unitId, t.startAt), index('pttt_cases_partner_idx').on(t.partnerUnitId), index('pttt_cases_start_idx').on(t.startAt),
  index('pttt_cases_service_idx').on(t.serviceId), index('pttt_cases_rule_idx').on(t.ruleId), index('pttt_cases_search_idx').using('gin', sql`${t.search} gin_trgm_ops`), check('pttt_cases_dept', sql`${t.deptCount} in (1, 2)`),
]);

/** Phần của từng người trong ê-kíp; tên và mã ghi lại như lúc lưu. */
export const ptttMembers = pgTable('pttt_members', {
  id: serial('id').primaryKey(), caseId: integer('case_id').notNull().references(() => ptttCases.id, { onDelete: 'cascade' }), position: integer('position').notNull(), personId: integer('person_id').references(() => people.id), staffCode: word('staff_code'), name: word('name'), percent: percent('percent'), amount: dong('amount'), allowance: dong('allowance'),
}, (t) => [uniqueIndex('pttt_members_uq').on(t.caseId, t.position), index('pttt_members_person_idx').on(t.personId)]);
/** Phần vào quỹ khoa; `side` 0 là khoa chính, 1 là khoa phối hợp. */
export const ptttFunds = pgTable('pttt_funds', {
  id: serial('id').primaryKey(), caseId: integer('case_id').notNull().references(() => ptttCases.id, { onDelete: 'cascade' }), side: integer('side').notNull(), unitId: integer('unit_id').references(() => units.id), percent: percent('percent').notNull(), amount: dong('amount'),
}, (t) => [uniqueIndex('pttt_funds_uq').on(t.caseId, t.side)]);

/** Danh sách theo yêu cầu một khoa gửi cho một tháng; nhập lại thì thay cả bảng. Chưa chốt thì tiền tính theo bộ tỷ lệ của tháng lúc xem; chốt tháng thì ghi lại bộ tỷ lệ ở đây và tiền ở từng dòng. */
export const ptttSheets = pgTable('pttt_sheets', {
  id: serial('id').primaryKey(), unitId: integer('unit_id').notNull().references(() => units.id), month: text('month').notNull(), createdBy: integer('created_by'), createdAt: now('created_at'),
  state: text('state').$type<PtttState>().default('HOAN_TAT').notNull(), approvedAt: at('approved_at'), approvedBy: integer('approved_by'), returned: word('returned'), rule: jsonb('rule').$type<{ name: string; official: boolean; config: PtttConfig }>(),
}, (t) => [uniqueIndex('pttt_sheets_uq').on(t.unitId, t.month), check('pttt_sheets_month', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)]);
/** `team` xếp theo thứ tự PTTT_ROLES; chưa khớp với hồ sơ nhân sự thì `personId` trống, tên giữ như trong tệp. */
export const ptttSheetRows = pgTable('pttt_sheet_rows', {
  id: serial('id').primaryKey(), sheetId: integer('sheet_id').notNull().references(() => ptttSheets.id, { onDelete: 'cascade' }), groupName: text('group_name').notNull(), kcb: word('kcb'), patient: word('patient'), service: word('service'), base: dong('base'),
  mainUnitId: integer('main_unit_id').notNull().references(() => units.id), partnerUnitId: integer('partner_unit_id').references(() => units.id), method: text('method').$type<PtttMethod>().default('CHI_TIET').notNull(), team: jsonb('team').$type<{ personId: number | null; name: string }[]>().notNull(), /** Tiền từng vị trí và quỹ, chỉ có khi tháng đã chốt. */ money: jsonb('money').$type<{ people: number[]; funds: number[] }>(),
}, (t) => [index('pttt_sheet_rows_sheet_idx').on(t.sheetId), check('pttt_sheet_rows_base', sql`${t.base} > 0`)]);
/** Mỗi lần chốt một tháng là một dòng; mở lại thì ghi người, giờ, lý do chứ không xoá. */
export const ptttMonths = pgTable('pttt_months', {
  id: serial('id').primaryKey(), month: text('month').notNull(), peopleTotal: dong('people_total'), fundTotal: dong('fund_total'), closedBy: integer('closed_by').references(() => people.id), closedAt: now('closed_at'), openedBy: integer('opened_by').references(() => people.id), openedAt: at('opened_at'), reason: word('reason'),
}, (t) => [uniqueIndex('pttt_months_closed_uq').on(t.month).where(sql`${t.openedAt} is null`), check('pttt_months_month', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)]);
