import { z } from 'zod';
import { Day, id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';

const Money = z.number('Nhập số tiền').min(0, 'Số tiền không âm').max(9_000_000_000_000, 'Số tiền quá lớn'), Months = z.number('Nhập số tháng').int().min(0).max(1200), Rate = z.number('Nhập tỉ lệ').min(0).max(100, 'Tối đa 100%'), Year = z.number('Nhập năm').int().min(1950, 'Năm chưa đúng').max(2100, 'Năm chưa đúng');
const pick = id.nullable().default(null), sort = z.number().int().min(0).max(1_000_000).default(0), ids = z.array(id).max(2000);
export const AssetStatus = z.enum(['STORED', 'USED', 'REPAIR', 'BROKEN', 'RETIRING', 'SEALED', 'RETIRED', 'LOST']);
export const Condition = z.enum(['GOOD', 'FAIR', 'MEDIUM', 'POOR', 'BROKEN']);
export const DueKind = z.enum(['CARE', 'CALIBRATE', 'WARRANTY', 'LICENSE']);
export type DueKind = z.infer<typeof DueKind>;
export const VoucherKind = z.enum(['RECEIVE', 'ISSUE', 'TRANSFER', 'RETURN', 'BREAK', 'REPAIR', 'REPAIRED', 'MAINTAIN', 'CALIBRATE', 'UPGRADE', 'REVALUE', 'SEAL', 'UNSEAL', 'RETIRE_ASK', 'RETIRE', 'LOSE']);
export type VoucherKind = z.infer<typeof VoucherKind>;
export const VoucherState = z.enum(['DRAFT', 'SENT', 'DONE', 'REJECTED', 'CANCELLED']);
export type VoucherState = z.infer<typeof VoucherState>;

/** Ô thông tin riêng của một sổ, do người dùng tự khai. */
export const AssetField = z.object({
  key: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, 'Mã ô gồm chữ không dấu và số, bắt đầu bằng chữ'), label: need('tên ô', 80), type: z.enum(['text', 'number', 'date', 'select']), options: z.array(text(120).min(1)).max(60).default([]), section: text(60).default(''), inList: z.boolean().default(false),
  /** Tên cột khác vẫn hiểu là ô này khi nhập từ Excel. */ aliases: z.array(text(80)).max(20).default([]),
}).refine((v) => v.type !== 'select' || v.options.length > 0, { path: ['options'], message: 'Nhập các giá trị để chọn' });
export type AssetField = z.infer<typeof AssetField>;
export const BookInput = z.object({
  code: need('mã sổ', 40), name: need('tên sổ', 160), shortName: text(60).default(''), prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/, 'Chữ đầu mã tài sản gồm chữ không dấu và số, tối đa 8 ký tự'), unitId: pick, fields: z.array(AssetField).max(60).refine((l) => new Set(l.map((f) => f.key)).size === l.length, 'Mã ô bị trùng'),
  vouchers: z.array(VoucherKind), note: text(500).default(''), sortOrder: sort, active: z.boolean(), updatedAt: seen,
});
export type BookInput = z.infer<typeof BookInput>;
export const GroupInput = z.object({
  bookId: id, parentId: pick, code: need('mã nhóm', 60), name: need('tên nhóm', 160), prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{0,8}$/, 'Chữ không dấu và số, tối đa 8 ký tự').default(''), nature: z.enum(['FIXED', 'INTANGIBLE', 'TOOL']), lifeMonths: Months, rate: Rate, careMonths: Months.max(240), calibrateMonths: Months.max(240),
  note: text(500).default(''), sortOrder: sort, active: z.boolean(), updatedAt: seen,
});
export type GroupInput = z.infer<typeof GroupInput>;
export const ModelInput = z.object({ bookId: id, groupId: pick, code: need('mã mẫu máy', 60), name: need('tên mẫu máy', 200), section: text(120).default(''), unitName: need('đơn vị tính', 30), price: Money, note: text(500).default(''), sortOrder: sort, active: z.boolean(), updatedAt: seen });
export type ModelInput = z.infer<typeof ModelInput>;
export const PlaceInput = z.object({ unitId: pick, parentId: pick, code: need('mã vị trí', 60), name: need('tên vị trí', 200), kind: z.enum(['ROOM', 'STORE', 'BUILDING', 'OTHER']), note: text(500).default(''), sortOrder: sort, active: z.boolean(), updatedAt: seen });
export type PlaceInput = z.infer<typeof PlaceInput>;
export const SupplierInput = z.object({ name: need('tên nhà cung cấp', 200), taxCode: text(30).default(''), contact: text(120).default(''), phone: text(60).default(''), email: text(120).default(''), address: text(300).default(''), note: text(500).default(''), active: z.boolean(), updatedAt: seen });
export type SupplierInput = z.infer<typeof SupplierInput>;
const item = { id: z.number(), used: z.number(), updatedAt: z.string() };
export const AssetSetup = z.object({ books: z.array(BookInput.safeExtend(item)), groups: z.array(GroupInput.safeExtend(item)), models: z.array(ModelInput.safeExtend(item)), places: z.array(PlaceInput.safeExtend(item)), suppliers: z.array(SupplierInput.safeExtend(item)), funds: z.array(z.object({ id: z.number(), name: z.string(), active: z.boolean() })) });
export type AssetSetup = z.infer<typeof AssetSetup>;

export const DueInput = z.object({ kind: DueKind, everyMonths: Months.max(240), lastOn: Day.nullable(), dueOn: Day.nullable() });
export type DueInput = z.infer<typeof DueInput>;
export const AssetInput = z.object({
  bookId: id, groupId: z.number('Chọn nhóm').int().positive('Chọn nhóm'), modelId: pick, name: need('tên tài sản', 200), hostname: text(80).default(''), modelName: text(200).default(''), serial: text(120).default(''), maker: text(120).default(''), madeIn: text(80).default(''), madeYear: Year.nullable().default(null), specs: text(2000).default(''),
  extra: z.record(z.string().max(40), text(500)).default({}), unitName: need('đơn vị tính', 30), quantity: z.number().int().min(1, 'Ít nhất 1').max(100_000), condition: Condition, grade: z.number().int().min(1).max(5).nullable().default(null), /** Phòng và người giữ trong khoa đang dùng; đổi khoa thì lập chứng từ. */ placeId: pick, holderId: pick, gotOn: Day.nullable(), usedOn: Day.nullable(), fundId: pick, supplierId: pick, papers: text(500).default(''),
  cost: Money, wearFrom: Day.nullable().default(null), lifeMonths: Months, rate: Rate, /** Hao mòn đã có trên sổ kế toán trước khi dùng phần mềm. */ openWorn: Money.default(0), openYear: z.number().int().min(0).max(2100).default(0), note: text(2000).default(''), dues: z.array(DueInput).max(4).default([]), updatedAt: seen,
}).superRefine((v, c) => {
  if (v.openWorn > v.cost) c.addIssue({ code: 'custom', path: ['openWorn'], message: 'Hao mòn đã có không lớn hơn nguyên giá' });
  if (v.openWorn > 0 && !v.openYear) c.addIssue({ code: 'custom', path: ['openYear'], message: 'Nhập năm cuối đã tính' });
  if (v.gotOn && v.usedOn && v.usedOn < v.gotOn) c.addIssue({ code: 'custom', path: ['usedOn'], message: 'Ngày sử dụng không trước ngày nhận' });
});
export type AssetInput = z.infer<typeof AssetInput>;
/** Thêm nhiều chiếc giống nhau một lần: mỗi số máy một chiếc, hoặc chỉ nhập số lượng. */
export const NewAssetInput = AssetInput.safeExtend({ copies: z.number().int().min(1, 'Ít nhất 1').max(200, 'Tối đa 200 chiếc một lần').default(1), serials: z.array(text(120)).max(200).default([]), /** Trống là đưa vào kho. */ unitId: pick });
export type NewAssetInput = z.infer<typeof NewAssetInput>;

const num = z.coerce.number().int().positive().optional();
export const AssetQuery = z.object({
  q: text(100).default(''), bookId: num, groupId: num, /** 0 là trong kho. */ unitId: z.coerce.number().int().min(0).optional(), placeId: num, modelId: num, status: AssetStatus.optional(), condition: Condition.optional(), /** ACTIVE đang theo dõi · GONE đã thanh lý, mất · FLAW hồ sơ còn thiếu */ show: z.enum(['ACTIVE', 'GONE', 'FLAW']).default('ACTIVE'),
  ...gridQuery, page, pageSize: z.coerce.number().int().min(10).max(200).default(50),
});
export type AssetQuery = z.infer<typeof AssetQuery>;
export const AssetItem = z.object({
  id: z.number(), code: z.string(), name: z.string(), hostname: z.string(), serial: z.string(), model: z.string(), group: z.string(), bookId: z.number(), unitId: z.number().nullable(), unit: z.string(), place: z.string(), holder: z.string(), status: AssetStatus, condition: Condition, usedOn: z.string().nullable(),
  /** Trống khi người xem không có quyền xem giá trị. */ cost: z.number().nullable(), left: z.number().nullable(), worn: z.number().nullable(), dueOn: z.string().nullable(),
  /** Thông số chung ghép với các ô riêng thuộc phần Cấu hình. */ specs: z.string(), book: z.string(), unitName: z.string(), quantity: z.number(), grade: z.number().nullable(), rate: z.number(), lifeMonths: z.number(), wornYear: z.number().nullable(), maker: z.string(), madeIn: z.string(), madeYear: z.number().nullable(), gotOn: z.string().nullable(), fund: z.string(), supplier: z.string(), papers: z.string(), countedAt: z.string().nullable(), note: z.string(), createdAt: z.string(), updatedAt: z.string(), extra: z.record(z.string(), z.string()),
});
export type AssetItem = z.infer<typeof AssetItem>;
/** Hồ sơ tài sản đi kèm một dòng ở bảng khác: chỉ gồm các ô có dữ liệu. */
export const AssetCells = z.record(z.string(), z.unknown());
export type AssetCells = z.infer<typeof AssetCells>;
export const AssetPage = paged(AssetItem).extend({ cost: z.number().nullable(), left: z.number().nullable(), worn: z.number().nullable(), quantity: z.number() });
export type AssetPage = z.infer<typeof AssetPage>;
export const AssetDetail = AssetInput.safeExtend({
  id: z.number(), code: z.string(), status: AssetStatus, unitId: z.number().nullable(), unit: z.string(), place: z.string(), holder: z.string(), book: z.string(), group: z.string(), model: z.string(), fund: z.string(), supplier: z.string(), fields: z.array(AssetField),
  worn: z.number(), wornYear: z.number(), left: z.number(), money: z.boolean(), countedAt: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(), siblings: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })),
  vouchers: z.array(z.object({ id: z.number(), code: z.string(), kind: VoucherKind, state: VoucherState, day: z.string(), amount: z.number(), note: z.string() })), wear: z.array(z.object({ year: z.number(), amount: z.number(), after: z.number() })), next: z.array(z.object({ year: z.number(), amount: z.number(), left: z.number() })), wearRule: z.string(),
  counting: z.string(), can: z.object({ edit: z.boolean(), voucher: z.boolean(), remove: z.boolean(), /** Đã tính hao mòn thì nguyên giá chỉ đổi bằng chứng từ. */ lockCost: z.boolean() }),
});
export type AssetDetail = z.infer<typeof AssetDetail>;
export const AssetEvent = z.object({ id: z.number(), at: z.string(), who: z.string(), summary: z.string(), changes: z.array(z.object({ field: z.string(), before: z.string(), after: z.string() })) });
export type AssetEvent = z.infer<typeof AssetEvent>;
export const AssetOptions = z.object({
  books: z.array(z.object({ id: z.number(), name: z.string(), shortName: z.string(), fields: z.array(AssetField), vouchers: z.array(VoucherKind) })), groups: z.array(z.object({ id: z.number(), bookId: z.number(), parentId: z.number().nullable(), name: z.string(), depth: z.number(), nature: z.string(), lifeMonths: z.number(), rate: z.number(), careMonths: z.number(), calibrateMonths: z.number() })),
  models: z.array(z.object({ id: z.number(), bookId: z.number(), groupId: z.number().nullable(), code: z.string(), name: z.string(), unitName: z.string(), price: z.number() })), places: z.array(z.object({ id: z.number(), unitId: z.number().nullable(), name: z.string() })), funds: z.array(z.object({ id: z.number(), name: z.string() })), suppliers: z.array(z.object({ id: z.number(), name: z.string() })),
});
export type AssetOptions = z.infer<typeof AssetOptions>;
export const LabelInput = z.object({ ids: ids.min(1, 'Chưa chọn tài sản'), copies: z.number().int().min(1).max(10).default(1), /** Khổ tem và cách dàn. */ layout: z.enum(['ROLL', 'A4']), width: z.number().min(20).max(120), height: z.number().min(15).max(90), skip: z.number().int().min(0).max(200).default(0) });
export type LabelInput = z.infer<typeof LabelInput>;
export const DueQuery = z.object({ days: z.coerce.number().int().min(0).max(730).default(60), kind: DueKind.optional(), unitId: num });
export const DueItem = z.object({ assetId: z.number(), code: z.string(), name: z.string(), unit: z.string(), place: z.string(), kind: DueKind, dueOn: z.string(), lastOn: z.string().nullable(), everyMonths: z.number(), daysLeft: z.number(), bookId: z.number(), unitId: z.number().nullable(), asset: AssetCells.nullable() });
export type DueItem = z.infer<typeof DueItem>;

export const VoucherInput = z.object({
  kind: VoucherKind, day: Day, toUnitId: pick, toPlaceId: pick, toHolderId: pick, supplierId: pick, decisionNo: text(200).default(''), reason: text(500).default(''), note: text(1000).default(''),
  lines: z.array(z.object({ assetId: id, amount: Money.default(0), condition: Condition.nullable().default(null), note: text(500).default('') })).min(1, 'Chứng từ chưa có tài sản nào').max(2000, 'Tối đa 2.000 tài sản một chứng từ').refine((l) => new Set(l.map((x) => x.assetId)).size === l.length, 'Có tài sản bị trùng'),
  /** Lưu xong gửi duyệt luôn. */ send: z.boolean().default(false), updatedAt: seen,
});
export type VoucherInput = z.infer<typeof VoucherInput>;
export const VoucherQuery = z.object({ q: text(100).default(''), state: VoucherState.optional(), kind: VoucherKind.optional(), page, pageSize: z.coerce.number().int().min(10).max(200).default(50), ...gridQuery });
export type VoucherQuery = z.infer<typeof VoucherQuery>;
export const VoucherItem = z.object({ id: z.number(), code: z.string(), kind: VoucherKind, state: VoucherState, day: z.string(), count: z.number(), amount: z.number(), toUnit: z.string(), reason: z.string(), createdBy: z.string(), decidedBy: z.string(), first: z.string(), book: z.string(), toPlace: z.string(), toHolder: z.string(), supplier: z.string(), decisionNo: z.string(), decidedAt: z.string().nullable() });
export type VoucherItem = z.infer<typeof VoucherItem>;
export const VoucherPage = paged(VoucherItem).extend({ waiting: z.number() });
export type VoucherPage = z.infer<typeof VoucherPage>;
export const VoucherDetail = VoucherItem.extend({
  bookId: z.number(), toUnitId: z.number().nullable(), toPlaceId: z.number().nullable(), toHolderId: z.number().nullable(), supplierId: z.number().nullable(), note: z.string(), createdAt: z.string(), sentAt: z.string().nullable(), decision: z.string(), updatedAt: z.string(),
  lines: z.array(z.object({ assetId: z.number(), code: z.string(), name: z.string(), serial: z.string(), fromUnit: z.string(), fromPlace: z.string(), status: AssetStatus, amount: z.number(), condition: Condition.nullable(), note: z.string() })), stocktakeId: z.number().nullable(),
  can: z.object({ edit: z.boolean(), send: z.boolean(), decide: z.boolean(), undo: z.boolean(), remove: z.boolean() }), /** Vì sao người này chưa duyệt được. */ blocked: z.string(),
});
export type VoucherDetail = z.infer<typeof VoucherDetail>;
export const DecideInput = z.object({ ok: z.boolean(), note: text(500).default('') }).refine((v) => v.ok || v.note, { path: ['note'], message: 'Nhập lý do không duyệt' });
export const ReasonInput = z.object({ reason: need('lý do', 500) });

export const CountScope = z.object({ bookIds: ids.default([]), groupIds: ids.default([]), unitIds: ids.default([]), placeIds: ids.default([]), store: z.boolean().default(true) });
export type CountScope = z.infer<typeof CountScope>;
export const CommitteeMember = z.object({ personId: id.optional(), name: need('họ tên', 120), rank: text(40).default(''), position: text(120).default(''), role: text(120).default(''), signTitle: text(120).default(''), slot: text(40).default(''), showName: z.boolean().default(true) });
export const StocktakeInput = z.object({ name: need('tên đợt kiểm kê', 200), scope: CountScope, plannedOn: Day.nullable(), blind: z.boolean().default(false), committee: z.array(CommitteeMember).max(30).default([]), memberIds: z.array(id).max(200).default([]), decisionNo: text(200).default(''), conclusion: text(3000).default(''), note: text(1000).default(''), updatedAt: seen });
export type StocktakeInput = z.infer<typeof StocktakeInput>;
export const StocktakeState = z.enum(['DRAFT', 'COUNTING', 'REVIEW', 'DONE', 'CANCELLED']);
export type StocktakeState = z.infer<typeof StocktakeState>;
const Tally = z.object({ expected: z.number(), checked: z.number(), seen: z.number(), match: z.number(), moved: z.number(), worn: z.number(), missing: z.number(), extra: z.number(), unknown: z.number() });
export type Tally = z.infer<typeof Tally>;
export const StocktakeItem = Tally.extend({ id: z.number(), code: z.string(), name: z.string(), state: StocktakeState, scopeText: z.string(), plannedOn: z.string().nullable(), startedAt: z.string().nullable(), completedAt: z.string().nullable() });
export type StocktakeItem = z.infer<typeof StocktakeItem>;
export const StocktakeDetail = StocktakeItem.extend({
  scope: CountScope, blind: z.boolean(), committee: z.array(CommitteeMember), memberIds: z.array(z.number()), members: z.array(z.object({ id: z.number(), name: z.string() })), decisionNo: z.string(), conclusion: z.string(), note: z.string(), finishedAt: z.string().nullable(), createdBy: z.string(), approvedBy: z.string(), updatedAt: z.string(),
  units: z.array(Tally.extend({ unitId: z.number().nullable(), name: z.string() })), people: z.array(z.object({ name: z.string(), count: z.number(), last: z.string() })), changed: z.object({ added: z.number(), deleted: z.number(), out: z.number() }), unsettled: z.number(),
  can: z.object({ edit: z.boolean(), start: z.boolean(), count: z.boolean(), finish: z.boolean(), reopen: z.boolean(), settle: z.boolean(), complete: z.boolean(), cancel: z.boolean(), remove: z.boolean(), seeBook: z.boolean(), /** Xem được mọi ô của hồ sơ tài sản ngay trong bảng dòng kiểm kê. */ full: z.boolean(), print: z.boolean() }), blocked: z.string(),
});
export type StocktakeDetail = z.infer<typeof StocktakeDetail>;
export const LineShow = z.enum(['ALL', 'WAIT', 'SEEN', 'DIFF', 'MATCH', 'MOVED', 'WORN', 'MISSING', 'EXTRA', 'UNKNOWN', 'CHANGED']);
export type LineShow = z.infer<typeof LineShow>;
export const LineQuery = z.object({ q: text(100).default(''), unitId: z.coerce.number().int().min(0).optional(), placeId: num, show: LineShow.default('ALL'), page, pageSize: z.coerce.number().int().min(10).max(200).default(50), ...gridQuery });
export type LineQuery = z.infer<typeof LineQuery>;
export const CountLine = z.object({
  id: z.number(), assetId: z.number().nullable(), code: z.string(), name: z.string(), serial: z.string(), hostname: z.string(), specs: z.string(), expected: z.boolean(), bookUnitId: z.number().nullable(), bookUnit: z.string(), bookPlaceId: z.number().nullable(), bookPlace: z.string(), bookCondition: z.string(),
  state: z.enum(['WAIT', 'SEEN', 'ABSENT']), unitId: z.number().nullable(), unit: z.string(), placeId: z.number().nullable(), place: z.string(), condition: z.string(), result: z.enum(['', 'MATCH', 'MOVED', 'WORN', 'MISSING', 'EXTRA', 'UNKNOWN']), by: z.string(), at: z.string().nullable(), note: z.string(), settle: z.enum(['', 'MOVE', 'LOST', 'BROKEN', 'ACCEPT']), voucherId: z.number().nullable(), voucher: z.string(), sync: z.enum(['', 'ADDED', 'DELETED', 'OUT']), asset: AssetCells.nullable(),
});
export type CountLine = z.infer<typeof CountLine>;
export const LinePage = paged(CountLine);
export type LinePage = z.infer<typeof LinePage>;
/** Nơi đang đứng: khác với sổ thì tính là sai vị trí. Không gửi thì coi như đúng chỗ ghi trên sổ. */
const Here = { unitId: id.nullable().optional(), placeId: id.nullable().optional(), condition: Condition.optional() };
export const ScanInput = z.object({ scans: z.array(z.object({ clientId: z.string().min(8).max(64), code: z.string().trim().min(1).max(300), at: z.iso.datetime(), note: text(500).optional(), ...Here })).min(1).max(500) });
export type ScanInput = z.infer<typeof ScanInput>;
export const ScanResult = z.object({ results: z.array(z.object({ clientId: z.string(), outcome: z.enum(['FOUND', 'AGAIN', 'EXTRA', 'UNKNOWN']), line: CountLine.nullable() })), tally: Tally });
export type ScanResult = z.infer<typeof ScanResult>;
export const LinesInput = z.object({ ids: ids.min(1, 'Chưa chọn dòng nào'), state: z.enum(['WAIT', 'SEEN', 'ABSENT']).optional(), note: text(500).optional(), ...Here });
export type LinesInput = z.infer<typeof LinesInput>;
export const SettleInput = z.object({ ids: ids.min(1, 'Chưa chọn dòng nào'), how: z.enum(['MOVE', 'LOST', 'BROKEN', 'ACCEPT']) });
export type SettleInput = z.infer<typeof SettleInput>;
export const FinishInput = z.object({ conclusion: text(3000).optional(), /** Ghi tình trạng thực tế vào hồ sơ. */ updateCondition: z.boolean().default(true) });

export const WearRuleInput = z.object({ id: z.number().int().min(0), name: need('tên nhóm tài sản', 200), years: z.number('Nhập số năm').min(0).max(200), rate: Rate, keywords: z.array(text(80).min(1)).max(60), groupIds: ids, noThreshold: z.boolean(), useAssetLife: z.boolean(), isDefault: z.boolean() });
export const WearPolicyInput = z.object({
  name: need('tên quy định', 200), basis: text(300).default(''), fromYear: z.number('Nhập năm').int().min(1900).max(2100), bookIds: ids, threshold: Money, firstYear: z.enum(['FULL', 'MONTHLY']), useAssetRate: z.boolean(), spread: z.boolean(), active: z.boolean(), rules: z.array(WearRuleInput).max(100), updatedAt: seen,
}).superRefine((v, c) => { if (!v.useAssetRate && !v.rules.length) c.addIssue({ code: 'custom', path: ['rules'], message: 'Thêm ít nhất một nhóm tài sản, hoặc chọn theo hồ sơ' }); if (v.rules.filter((r) => r.isDefault).length > 1) c.addIssue({ code: 'custom', path: ['rules'], message: 'Chỉ một nhóm được dùng cho tài sản không khớp nhóm nào' });
  v.rules.forEach((r, i) => { if (!r.useAssetLife && !r.years && !r.rate) c.addIssue({ code: 'custom', path: ['rules', i, 'years'], message: `${r.name}: nhập số năm sử dụng` }); }); });
export type WearPolicyInput = z.infer<typeof WearPolicyInput>;
export const WearPolicyItem = WearPolicyInput.safeExtend({ id: z.number(), used: z.boolean(), updatedAt: z.string() });
export type WearPolicyItem = z.infer<typeof WearPolicyItem>;
export const WearQuery = z.object({ year: z.coerce.number().int().min(1950).max(2100), bookId: num });
export const WearLine = z.object({ assetId: z.number(), code: z.string(), name: z.string(), unit: z.string(), cost: z.number(), before: z.number(), catchUp: z.number(), amount: z.number(), after: z.number(), left: z.number(), rule: z.string(), rate: z.number(), note: z.string(), asset: AssetCells.nullable() });
export type WearLine = z.infer<typeof WearLine>;
export const WearRunItem = z.object({ id: z.number(), year: z.number(), book: z.string(), state: z.enum(['DONE', 'CANCELLED']), count: z.number(), total: z.number(), catchUp: z.number(), note: z.string(), by: z.string(), byId: z.number().nullable(), at: z.string(), policy: z.string() });
export type WearRunItem = z.infer<typeof WearRunItem>;
export const WearPreview = z.object({ year: z.number(), lines: z.array(WearLine), total: z.number(), catchUp: z.number(), units: z.array(z.object({ name: z.string(), count: z.number(), amount: z.number(), catchUp: z.number() })), policy: z.string(), skipped: z.object({ noCost: z.number(), noDate: z.number(), later: z.number(), done: z.number(), small: z.number(), full: z.number() }), runs: z.array(WearRunItem) });
export type WearPreview = z.infer<typeof WearPreview>;
export const WearRunInput = z.object({ year: z.number().int().min(1950).max(2100), bookId: pick, note: text(500).default(''), /** Tổng đang thấy trên màn hình; khác đi thì sổ vừa đổi. */ total: z.number() });

/** CHANGES gộp theo nhóm, CHANGE_ITEMS là từng tài sản tăng, giảm trong cùng khoảng ngày. */
export const ReportKind = z.enum(['LEDGER', 'UNITS', 'GROUPS', 'CHANGES', 'CHANGE_ITEMS', 'WEAR', 'RETIRED']);
export type ReportKind = z.infer<typeof ReportKind>;
export const ReportQuery = z.object({ kind: ReportKind, from: Day, to: Day, bookId: num, unitId: z.coerce.number().int().min(0).optional() }).refine((v) => v.from <= v.to, { path: ['to'], message: 'Đến ngày phải sau từ ngày' });
export type ReportQuery = z.infer<typeof ReportQuery>;
export const AssetReport = z.object({ title: z.string(), note: z.string(), columns: z.array(z.object({ key: z.string(), label: z.string(), type: z.enum(['text', 'number', 'money', 'date']), width: z.number(), /** Lúc đầu ẩn, người xem tự bật. */ off: z.boolean().optional(), group: z.string().optional() })), rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))), total: z.record(z.string(), z.number()) });
export type AssetReport = z.infer<typeof AssetReport>;
export const ImportResult = z.object({ message: z.string(), add: z.number(), change: z.number(), same: z.number(), errors: z.array(z.object({ row: z.number(), text: z.string() })), sample: z.array(z.object({ row: z.number(), code: z.string(), name: z.string(), what: z.string() })), unknown: z.array(z.string()) });
export type ImportResult = z.infer<typeof ImportResult>;

