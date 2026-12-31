/** Phẫu thuật, thủ thuật: danh mục kỹ thuật, bộ tỷ lệ, phiếu. */
import { z } from 'zod';
import { EXTRA_BASIS, EXTRA_INTO, PAY_END, PTTT_CLASSES, PTTT_FROM, PTTT_METHODS, PTTT_MODES, PTTT_PAID, PTTT_STATES, configProblem, groupText, parseGroup, type ExtraBasis, type ExtraInto, type PtttConfig, type PtttFrom, type PtttMethod, type PtttMode, type PtttPaid, type PtttState } from '@qlbs/rules';
import { Day, id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';
import { Month } from './time.ts';

const keys = <T extends string>(o: Record<T, string>) => z.enum(Object.keys(o) as [T, ...T[]]);
export const PtttModeId = keys<PtttMode>(PTTT_MODES), PtttMethodId = keys<PtttMethod>(PTTT_METHODS), PtttStateId = keys<PtttState>(PTTT_STATES), PtttPaidId = keys<PtttPaid>(PTTT_PAID);
const Klass = z.string().refine((v) => !v || Object.hasOwn(PTTT_CLASSES, v), 'Chọn lại loại PT/TT'), pageSize = z.coerce.number().int().min(10).max(200).catch(50).default(50);
const dong = (label: string) => z.number({ error: `Nhập ${label}` }).int('Nhập số đồng nguyên').min(0, 'Không được âm').max(9_999_999_999_999, 'Số tiền quá lớn');
/** Bắt buộc có mốc lúc mở để không ghi đè người khác. */
const fresh = z.iso.datetime();

export const PtttServiceQuery = z.object({ q: z.string().trim().max(100).catch('').default(''), /** Giá vào ngày này; trống là hôm nay. */ day: Day.optional().catch(undefined), off: z.union([z.boolean(), z.stringbool()]).optional().catch(undefined), page, pageSize, ...gridQuery });
export type PtttServiceQuery = z.infer<typeof PtttServiceQuery>;
export const PtttServiceItem = z.object({ id: z.number(), hh: z.string(), code: z.string(), name: z.string(), groupName: z.string(), /** Mục trong quyết định: I, 3.1… hoặc KO là không chia. */ section: z.string(), /** Dịch vụ kỹ thuật một khoa hay hai khoa; trống là danh mục chưa ghi. */ depts: z.number().nullable(), klass: z.string(), pending: z.string(), active: z.boolean(), request: z.number(), hospital: z.number(), updatedAt: z.string() });
export type PtttServiceItem = z.infer<typeof PtttServiceItem>;
export const PtttServicePage = paged(PtttServiceItem);
export type PtttServicePage = z.infer<typeof PtttServicePage>;
export const PtttServiceDetail = PtttServiceItem.extend({ prices: z.array(z.object({ fromDay: z.string(), request: z.number(), hospital: z.number() })) });
export type PtttServiceDetail = z.infer<typeof PtttServiceDetail>;
export const PtttServiceName = PtttServiceItem.omit({ active: true, updatedAt: true });
export type PtttServiceName = z.infer<typeof PtttServiceName>;
export const PtttServiceInput = z.object({ hh: need('mã HH', 30), code: need('mã DV', 50), name: need('tên dịch vụ', 1000), /** Chữ của cột Nhóm cũ, chỉ dùng khi không gửi `section` và `depts`. */ groupName: text(100).default(''), section: text(20).optional(), depts: z.union([z.literal(1), z.literal(2)]).nullable().optional(), klass: Klass.default(''), pending: text(500).default(''), active: z.boolean().default(true), request: dong('giá yêu cầu'), hospital: dong('viện phí'), fromDay: Day, updatedAt: seen })
  .transform((v) => { const g = v.section === undefined && v.depts === undefined ? parseGroup(v.groupName) : { section: v.section ?? '', depts: v.depts ?? null }; return { ...v, ...g, groupName: groupText(g.section, g.depts) || v.groupName }; });
export type PtttServiceInput = z.infer<typeof PtttServiceInput>;
export const PtttImport = z.object({ message: z.string(), add: z.number(), price: z.number(), info: z.number(), same: z.number(), errors: z.array(z.object({ row: z.number(), text: z.string() })) });
export type PtttImport = z.infer<typeof PtttImport>;

const nums = z.array(z.number()).max(20), Share = z.object({ people: nums, funds: nums }), Outer = z.array(z.object({ name: z.string().trim().max(100), percent: z.number() }));
export const PtttConfigShape: z.ZodType<PtttConfig> = z.object({ goi: z.object({ one: Share, two: Share }), yeuCau: z.object({ one: Share, two: Share, fundOne: nums, fundTwo: nums }), outer: z.object({ goi: Outer, yeuCau: Outer }), allowance: z.object({ main: nums, assistant: nums, helper: nums, procedureFactor: z.number() }),
  extra: z.array(z.object({ section: z.string().trim().max(20), name: z.string().trim().max(300), to: z.string().trim().max(200), rate: z.number(), basis: keys<ExtraBasis>(EXTRA_BASIS), into: keys<ExtraInto>(EXTRA_INTO) })).max(200).optional() });
export const PtttRuleItem = z.object({ id: z.number(), name: z.string(), fromDay: z.string(), basis: z.string(), official: z.boolean(), config: PtttConfigShape, /** Số phiếu hoàn tất đã dùng bộ này. */ used: z.number(), updatedAt: z.string() });
export type PtttRuleItem = z.infer<typeof PtttRuleItem>;
export const PtttRuleInput = z.object({ name: need('tên bộ tỷ lệ', 200), fromDay: Day, basis: text(500).default(''), official: z.boolean().default(false), config: PtttConfigShape, updatedAt: seen })
  .superRefine((v, c) => { const message = configProblem(v.config); if (message) c.addIssue({ code: 'custom', path: ['config'], message }); });
export type PtttRuleInput = z.infer<typeof PtttRuleInput>;

export const PtttQuery = z.object({ q: z.string().trim().max(100).catch('').default(''), month: Month.optional().catch(undefined), state: PtttStateId.optional().catch(undefined), unitId: z.coerce.number().int().positive().optional().catch(undefined), page, pageSize, ...gridQuery });
export type PtttQuery = z.infer<typeof PtttQuery>;
export const PtttItem = z.object({ id: z.number(), state: PtttStateId, kcb: z.string(), patient: z.string(), startAt: z.string(), serviceCode: z.string(), serviceName: z.string(), mode: PtttModeId, unit: z.string(), partner: z.string(), base: z.number(), peopleTotal: z.number(), fundTotal: z.number(), allowanceTotal: z.number(), /** Có ghi giờ bắt đầu; không thì chỉ biết ngày. */ timed: z.boolean(), ref: z.string(), klass: z.string(), paid: PtttPaidId, note: z.string(), doneAt: z.string().nullable(), /** Lý do bị trả lại, còn hiện khi phiếu đang nháp. */ returned: z.string(), /** Chỗ còn thiếu của phiếu nháp nhập từ sổ phẫu thuật, theo PTTT_TODO. */ todo: z.array(z.string()), origin: z.enum(Object.keys(PTTT_FROM) as [PtttFrom, ...PtttFrom[]]) });
export type PtttItem = z.infer<typeof PtttItem>;
export const PtttPage = paged(PtttItem).extend({ sums: z.object({ peopleTotal: z.number(), fundTotal: z.number(), allowanceTotal: z.number() }) });
export type PtttPage = z.infer<typeof PtttPage>;
export const PtttDetail = PtttItem.extend({
  birth: z.string(), gender: z.string(), room: z.string(), unitId: z.number(), partnerUnitId: z.number().nullable(), deptCount: z.number(), endAt: z.string().nullable(), method: PtttMethodId, /** Trống khi tên trong sổ phẫu thuật chưa khớp danh mục. */ serviceId: z.number().nullable(), serviceHh: z.string(), serviceGroup: z.string(), section: z.string(), item: z.string(),
  qty: z.number(), unitPrice: z.number(), price: z.number(), cost: z.number().nullable(), updatedAt: z.string(), creator: z.string(),
  members: z.array(z.object({ position: z.number(), role: z.string(), personId: z.number().nullable(), staffCode: z.string(), name: z.string(), percent: z.number().nullable(), amount: z.number(), allowance: z.number() })), funds: z.array(z.object({ side: z.number(), unit: z.string(), percent: z.number(), amount: z.number() })), /** Quỹ bệnh viện và các ban, phòng. */ outer: z.array(z.object({ name: z.string(), percent: z.number(), amount: z.number(), hospital: z.boolean() })),
  rule: z.object({ name: z.string(), basis: z.string(), official: z.boolean() }), warnings: z.array(z.string()), proof: z.object({ amount: z.number(), /** Còn khớp số tiền, mã KCB, họ tên đang ghi trên phiếu. */ fits: z.boolean() }).nullable(), approvedAt: z.string().nullable(), can: z.object({ edit: z.boolean(), reopen: z.boolean(), approve: z.boolean(), giveBack: z.boolean() }),
});
export type PtttDetail = z.infer<typeof PtttDetail>;

const Minute = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/, 'Chọn đủ ngày và giờ').refine((v) => !Number.isNaN(Date.parse(`${v}:00Z`)) && new Date(`${v}:00Z`).toISOString().startsWith(v), 'Ngày chưa đúng');
export const PtttInput = z.object({
  kcb: need('mã KCB', 50), patient: need('họ tên người bệnh', 200), birth: text(20).default(''), gender: z.enum(['', 'Nam', 'Nữ']).default(''), ref: text(50).default(''), room: text(50).default(''),
  unitId: z.number({ error: 'Chọn khoa chính' }).int().positive(), partnerUnitId: id.nullable().default(null), deptCount: z.union([z.literal(1), z.literal(2)]), /** Có giờ, hoặc chỉ có ngày. */ startAt: z.union([Minute, Day], { error: 'Chọn ngày thực hiện' }), endAt: Minute.nullable().default(null),
  mode: PtttModeId, method: PtttMethodId.default('CHI_TIET'), serviceId: z.number({ error: 'Chọn dịch vụ' }).int().positive(), klass: Klass.default(''), /** Nội dung của mục, khi chia theo mục. */ item: text(300).default(''),
  qty: z.number({ error: 'Nhập số lượng' }).positive('Số lượng phải lớn hơn 0').max(100_000, 'Số lượng quá lớn').refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Tối đa 3 chữ số thập phân').default(1),
  /** Trống là chưa biết chi phí. */ cost: dong('chi phí').nullable().default(null), /** Giá thu của gói, chỉ để đối chiếu. */ packagePrice: dong('giá thu').default(0), /** Tiền chênh lệch trọn gói. */ base: dong('tiền chênh lệch').default(0),
  paid: PtttPaidId.default('CHO'), note: text(2000).default(''),
  /** Chỉ gửi ai ở vị trí nào; tiền chia và phụ cấp đều do máy chủ tính. */
  members: z.array(z.object({ position: z.number().int().min(0).max(PAY_END - 1), personId: id.nullable(), /** Tên sổ phẫu thuật ghi mà chưa chọn được người; không gửi là bỏ tên đó. */ name: text(150).optional() })).max(60), updatedAt: seen,
});
export type PtttInput = z.infer<typeof PtttInput>;
export const PtttMove = z.object({ updatedAt: fresh });
/** Xoá nhiều phiếu: chọn từng phiếu, hoặc mọi phiếu khớp bộ lọc đang xem. Chỉ phiếu nháp mới xoá được. `count` là số phiếu người dùng đã đồng ý; không gửi thì chỉ đếm. */
export const PtttDrop = z.object({ ids: z.array(id).max(5000).default([]), all: PtttQuery.omit({ page: true, pageSize: true }).optional(), /** Giữ lại phiếu khoa đã sửa hoặc tự lập. */ keep: z.boolean().default(true), count: z.number().int().positive().optional() }).refine((v) => v.ids.length || v.all, 'Chọn ít nhất một phiếu');
export type PtttDrop = z.input<typeof PtttDrop>;
export const PtttDropped = z.object({ message: z.string(), /** Phiếu nháp nhập từ sổ, chưa ai sửa. */ fresh: z.number(), /** Phiếu nháp khoa đã sửa hoặc tự lập. */ touched: z.number(), /** Không xoá được: đã hoàn tất, đã duyệt, đã chốt hoặc của khoa khác. */ locked: z.number() });
export type PtttDropped = z.infer<typeof PtttDropped>;
export const PtttReopen = PtttMove.extend({ reason: need('lý do mở lại', 500) });

const MonthOr = Month.optional().catch(undefined);
/** Tổng hợp theo khoa, theo tháng. Để trống tháng là tháng này. */
export const PtttSumQuery = z.object({ from: MonthOr, to: MonthOr, unitId: z.coerce.number().int().positive().optional().catch(undefined) });
export type PtttSumQuery = z.infer<typeof PtttSumQuery>;
const Named = z.array(z.object({ name: z.string(), amount: z.number() }));
export const PtttBlock = z.object({
  unitId: z.number(), unit: z.string(), code: z.string(), month: z.string(), /** Số dòng khoa gửi và số phiếu hoàn tất trên hệ thống. */ rows: z.number(), cases: z.number(), base: z.number(), named: z.number(), unnamed: z.number(), funds: Named, outer: Named, rule: z.string(), official: z.boolean(), sheetId: z.number().nullable(), /** Bước của số liệu khoa nhập từ Excel: HOAN_TAT là chờ duyệt, NHAP là bị trả lại. */ sheetState: PtttStateId.nullable(), returned: z.string(), canEdit: z.boolean(),
  /** Nhóm kỹ thuật có trong tháng; các mảng `by` xếp theo đúng thứ tự này. */ groups: z.array(z.string()), unnamedBy: z.array(z.number()), fundBy: z.array(z.number()), people: z.array(z.object({ name: z.string(), staffCode: z.string(), unit: z.string(), /** Đã khớp với hồ sơ nhân sự. */ known: z.boolean(), total: z.number(), by: z.array(z.number()) })),
});
export type PtttBlock = z.infer<typeof PtttBlock>;
export const PtttSum = z.object({ from: z.string(), to: z.string(), blocks: z.array(PtttBlock) });
export type PtttSum = z.infer<typeof PtttSum>;
export const PtttSheetImport = z.object({
  message: z.string(), blocks: z.array(z.object({ unit: z.string(), month: z.string(), rows: z.number(), base: z.number(), /** Tháng này khoa đã có bảng, lưu là thay. */ replace: z.boolean(), /** Lý do không lưu được: đã duyệt hoặc đã chốt tháng. */ stop: z.string() })),
  /** Tên trùng, đã chọn người theo khoa của vị trí; người dùng xem lại trước khi lưu. */ matched: z.array(z.object({ name: z.string(), unit: z.string(), count: z.number() })),
  /** Tên chưa gắn được với hồ sơ nhân sự. */ unknown: z.array(z.object({ name: z.string(), count: z.number(), why: z.string() })), errors: z.array(z.object({ row: z.number(), text: z.string() })),
});
export type PtttSheetImport = z.infer<typeof PtttSheetImport>;

/** Duyệt phiếu và số liệu khoa. */
export const PtttReviewQuery = z.object({ month: MonthOr, unitId: z.coerce.number().int().positive().optional().catch(undefined) });
export type PtttReviewQuery = z.infer<typeof PtttReviewQuery>;
export const PtttReview = z.object({
  sheets: z.array(z.object({ id: z.number(), unit: z.string(), month: z.string(), state: PtttStateId, returned: z.string(), createdAt: z.string(), rows: z.number(), base: z.number() })),
  /** Phiếu chờ duyệt, nhiều quá thì chỉ gửi phần đầu; `casesTotal` là đủ. */ cases: z.array(PtttItem.pick({ id: true, kcb: true, patient: true, startAt: true, serviceName: true, mode: true, unit: true, base: true, peopleTotal: true, fundTotal: true, allowanceTotal: true, timed: true }).extend({ updatedAt: z.string() })), casesTotal: z.number(),
});
export type PtttReview = z.infer<typeof PtttReview>;
export const PtttApprove = z.object({ cases: z.array(z.object({ id, updatedAt: fresh })).max(500).default([]), sheets: z.array(id).max(500).default([]) }).refine((v) => v.cases.length + v.sheets.length > 0, 'Chưa chọn gì để duyệt').refine((v) => new Set(v.cases.map((x) => x.id)).size === v.cases.length, 'Có phiếu chọn hai lần');
const why = need('lý do trả lại', 500);
export const PtttReturn = z.discriminatedUnion('kind', [z.object({ kind: z.literal('case'), id, updatedAt: fresh, reason: why }), z.object({ kind: z.literal('sheet'), id, reason: why })]);

/** Bảng chi toàn viện của một tháng. */
export const PtttPayQuery = z.object({ month: MonthOr });
export type PtttPayQuery = z.infer<typeof PtttPayQuery>;
const Sums = z.array(z.object({ unit: z.string(), amount: z.number() }));
export const PtttPay = z.object({
  month: z.string(), closed: z.boolean(), ended: z.boolean(), official: z.boolean(), /** Số ca đã duyệt. */ cases: z.number(),
  people: z.array(z.object({ name: z.string(), staffCode: z.string(), unit: z.string(), known: z.boolean(), request: z.number(), pack: z.number(), /** Chia theo mục: tiền giường, bồi dưỡng, khoản khác. */ other: z.number(), allowance: z.number(), total: z.number() })), unnamed: Sums, funds: Sums, /** Phần của Quỹ bệnh viện, các ban, phòng; không nằm trong tổng phải chi cho khoa. */ outer: Named, hospital: z.object({ income: z.number(), allowance: z.number(), left: z.number() }), totals: z.object({ named: z.number(), unnamed: z.number(), funds: z.number(), all: z.number() }),
  /** Còn những gì chưa xong trong tháng. */ waiting: z.number(), drafts: z.number(), sheetsWaiting: z.array(z.string()), sheetsReturned: z.array(z.string()),
  log: z.array(z.object({ closedAt: z.string(), closedBy: z.string(), openedAt: z.string().nullable(), openedBy: z.string(), reason: z.string() })), can: z.object({ close: z.boolean(), reopen: z.boolean() }),
});
export type PtttPay = z.infer<typeof PtttPay>;
/** `total` là tổng người chốt đang nhìn thấy, khác với máy chủ thì không chốt. */
export const PtttPayClose = z.object({ month: Month, total: z.number().int() });
export const PtttPayOpen = z.object({ month: Month, reason: need('lý do mở lại tháng', 500) });
/** Kết quả đọc sổ phẫu thuật, thủ thuật xuất từ phần mềm bệnh viện. */
export const PtttBookImport = z.object({
  message: z.string(), /** Số phiếu nháp sẽ lập. */ add: z.number(), /** Phiếu cũ chưa ai sửa, sẽ ghi theo sổ mới. */ update: z.number(), /** Phiếu cũ khoa đã sửa hoặc tự lập, giữ nguyên. */ kept: z.number(), /** Phiếu cũ giống hệt sổ mới. */ same: z.number(), /** Của khoa người nhập không phụ trách. */ other: z.number(), /** Chưa biết của khoa nào, phải chọn khoa. */ homeless: z.number(),
  /** Ca nên xem lại: sổ mới khác phiếu đang giữ, hoặc phiếu cũ không còn trong sổ. */ odd: z.array(z.object({ ref: z.string(), kcb: z.string(), text: z.string() })), oddTotal: z.number(),
  units: z.array(z.object({ unit: z.string(), rows: z.number() })), /** Tên trong ê-kíp để riêng cho người dùng chọn. */ names: z.array(z.object({ name: z.string(), count: z.number(), why: z.string() })), /** Dịch vụ chưa khớp danh mục. */ services: z.array(z.object({ name: z.string(), count: z.number() })), skipped: z.array(z.object({ row: z.number(), text: z.string() })), skippedTotal: z.number(),
});
export type PtttBookImport = z.infer<typeof PtttBookImport>;
