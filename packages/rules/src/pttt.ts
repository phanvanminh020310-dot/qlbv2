/** Chia tiền phẫu thuật, thủ thuật (PT/TT). Hàm thuần, giữ nguyên công thức của phần mềm PT/TT bản 1.9.
 *  Tỷ lệ và mức phụ cấp không nằm trong mã nguồn: lấy từ bộ tỷ lệ có hiệu lực vào ngày thực hiện. */
import { foldVi } from './grid.ts';

export const PTTT_MODES = { GOI: 'Trọn gói', YEU_CAU: 'Theo yêu cầu', PHU_CAP: 'Phụ cấp PT/TT' } as const;
export type PtttMode = keyof typeof PTTT_MODES;
/** CHI_TIET chia từng vị trí · QUY chuyển cả phần của khoa vào quỹ (chỉ khoản theo yêu cầu). */
export const PTTT_METHODS = { CHI_TIET: 'Từng vị trí', QUY: 'Chuyển quỹ khoa' } as const;
export type PtttMethod = keyof typeof PTTT_METHODS;
/** Lập, hoàn tất, duyệt, chốt tháng; ai làm bước nào là do quyền được giao. Số liệu khoa nhập từ Excel đi cùng các bước, bắt đầu từ HOAN_TAT; bị trả lại thì về NHAP. */
export const PTTT_STATES = { NHAP: 'Nháp', HOAN_TAT: 'Hoàn tất', DA_DUYET: 'Đã duyệt', DA_CHOT: 'Đã chốt' } as const;
export type PtttState = keyof typeof PTTT_STATES;
export const PTTT_PAID = { CHO: 'Chờ xác nhận', TU_TRA: 'Tự trả đủ 100%, ngoài gói', BHYT: 'Có BHYT', TRONG_GOI: 'Đã nằm trong gói' } as const;
export type PtttPaid = keyof typeof PTTT_PAID;
/** Sáu vị trí của ê-kíp; một khoa chỉ dùng ba vị trí đầu. */
export const PTTT_ROLES = ['Tư vấn', 'Phẫu thuật, thủ thuật chính', 'Phụ phẫu thuật, thủ thuật', 'Gây mê chính, chính phối hợp', 'Phụ gây mê, phụ 1', 'KTV dụng cụ, phụ 2'] as const;
export const PTTT_CLASSES: Record<string, string> = { PDB: 'Phẫu thuật đặc biệt', P1: 'Phẫu thuật loại 1', P2: 'Phẫu thuật loại 2', P3: 'Phẫu thuật loại 3', TDB: 'Thủ thuật đặc biệt', T1: 'Thủ thuật loại 1', T2: 'Thủ thuật loại 2', T3: 'Thủ thuật loại 3' };

export interface PtttShare { /** % từng vị trí, theo thứ tự PTTT_ROLES. */ people: number[]; /** % quỹ: khoa chính, rồi khoa phối hợp. */ funds: number[] }
export interface PtttConfig {
  goi: { one: PtttShare; two: PtttShare };
  yeuCau: { one: PtttShare; two: PtttShare; fundOne: number[]; fundTwo: number[] };
  /** Phần ngoài khối điều trị, chỉ hiện ở Tính thử. */
  outer: { goi: { name: string; percent: number }[]; yeuCau: { name: string; percent: number }[] };
  /** Phụ cấp, đồng một người một ca phẫu thuật; cột: đặc biệt, loại 1, 2, 3. */
  allowance: { main: number[]; assistant: number[]; helper: number[]; procedureFactor: number };
}
/** Hai bộ lúc mới cài, đều là bản tham khảo; bệnh viện sửa trên màn hình Tỷ lệ chia. */
const START: Omit<PtttConfig, 'allowance'> = {
  goi: { one: { people: [3, 13, 3], funds: [6] }, two: { people: [2, 13, 3, 2, 1, 1], funds: [2, 1] } },
  yeuCau: { one: { people: [5, 15, 5], funds: [5] }, two: { people: [2, 13, 3, 5, 1, 1], funds: [3, 2] }, fundOne: [30], fundTwo: [21, 9] },
  outer: { goi: [{ name: 'Bệnh viện, phần còn lại', percent: 65 }, { name: 'Ban Giám đốc', percent: 2 }, { name: 'Ban Tham mưu - Hành chính', percent: 3 }, { name: 'Ban KHTH', percent: 3 }, { name: 'Tài chính', percent: 2 }], yeuCau: [{ name: 'Bệnh viện', percent: 65 }, { name: 'Ban KHTH', percent: 3 }, { name: 'Tài chính', percent: 2 }] },
};
export const PTTT_START: { name: string; fromDay: string; basis: string; config: PtttConfig }[] = [
  { name: 'Mức trước 15/07/2026', fromDay: '2000-01-01', basis: 'Tỷ lệ: dự thảo quyết định 2027. Phụ cấp: Quyết định 73/2011/QĐ-TTg', config: { ...START, allowance: { main: [280_000, 125_000, 65_000, 50_000], assistant: [200_000, 90_000, 50_000, 30_000], helper: [120_000, 70_000, 30_000, 15_000], procedureFactor: 0.3 } } },
  { name: 'Mức từ 15/07/2026', fromDay: '2026-07-15', basis: 'Tỷ lệ: dự thảo quyết định 2027. Phụ cấp: Nghị định 192/2026/NĐ-CP, Điều 4', config: { ...START, allowance: { main: [560_000, 250_000, 130_000, 100_000], assistant: [400_000, 180_000, 100_000, 60_000], helper: [240_000, 140_000, 60_000, 40_000], procedureFactor: 0.3 } } },
];
type Shape = { mode: PtttMode; method: PtttMethod; deptCount: number };

export const positionCount = (c: Shape) => (c.mode === 'YEU_CAU' && c.method === 'QUY' ? 0 : c.deptCount === 2 ? 6 : 3);
export function percentsOf(rule: PtttConfig, c: Shape): { people: (number | null)[]; funds: number[] } {
  if (c.mode === 'PHU_CAP') return { people: Array<null>(positionCount(c)).fill(null), funds: [] };
  const two = c.deptCount === 2; if (c.mode === 'GOI') return two ? rule.goi.two : rule.goi.one;
  return c.method === 'QUY' ? { people: [], funds: two ? rule.yeuCau.fundTwo : rule.yeuCau.fundOne } : two ? rule.yeuCau.two : rule.yeuCau.one;
}
/** Tiền từng phần = tiền đem chia × tỷ lệ, làm tròn đến đồng. */
const cut = (base: number, percent: number) => Math.round((base * percent) / 100), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** `allowances` là tiền phụ cấp từng vị trí, chỉ dùng với PHU_CAP. `side`: 0 khoa chính, 1 khoa phối hợp. */
export function calculate(rule: PtttConfig, c: Shape & { base: number; allowances?: number[] }) {
  const p = percentsOf(rule, c);
  const people = p.people.map((percent, position) => ({ position, role: PTTT_ROLES[position]!, percent, amount: percent === null ? c.allowances?.[position] ?? 0 : cut(c.base, percent), side: position < 3 ? 0 : 1 }));
  const funds = p.funds.map((percent, side) => ({ side, percent, amount: cut(c.base, percent) }));
  return { people, funds, peopleTotal: sum(people.map((x) => x.amount)), fundTotal: sum(funds.map((x) => x.amount)) };
}
/** Phần của bệnh viện và các ban, để Tính thử cho thấy đủ 100%. */
export const outerShares = (rule: PtttConfig, mode: PtttMode, base: number) => (mode === 'PHU_CAP' ? [] : (mode === 'GOI' ? rule.outer.goi : rule.outer.yeuCau).map((x) => ({ ...x, amount: cut(base, x.percent) })));
/** Tiền đem chia của khoản theo yêu cầu = số lượng × đơn giá − chi phí, chỉ tính khi đã xác nhận tự trả và biết chi phí. */
export function requestMoney(qty: number, unitPrice: number, cost: number | null, confirmed: boolean) {
  const price = Math.round(qty * unitPrice); return { price, base: confirmed && cost !== null ? Math.max(price - cost, 0) : 0 };
}
/** Hàng phụ cấp của từng vị trí; tư vấn không có phụ cấp. */
const LEVEL = [null, 'main', 'assistant', 'main', 'assistant', 'helper'] as const;
/** Mức phụ cấp theo loại PT/TT cho từng vị trí; chưa rõ loại thì là null. */
export function allowanceRates(rule: PtttConfig, klass: string, deptCount: number): number[] | null {
  const k = ['DB', '1', '2', '3'].indexOf(klass.slice(1)); if (k < 0 || !Object.hasOwn(PTTT_CLASSES, klass)) return null;
  const factor = klass[0] === 'T' ? rule.allowance.procedureFactor : 1; return LEVEL.slice(0, deptCount === 2 ? 6 : 3).map((l) => (l ? Math.round(rule.allowance[l][k]! * factor) : 0));
}
/** Bộ tỷ lệ áp dụng cho một ngày: ngày hiệu lực gần nhất không sau ngày đó. */
export const ruleOn = <T extends { fromDay: string }>(rules: T[], day: string): T | undefined => rules.filter((r) => r.fromDay <= day).sort((a, b) => (a.fromDay < b.fromDay ? 1 : -1))[0];

/** Sáu cách chia; hàm trả về đúng mảng bên trong cấu hình để màn hình sửa thẳng trên bản sao. */
export const PTTT_SPLITS: { name: string; people: (c: PtttConfig) => number[]; funds: (c: PtttConfig) => number[]; outer: 'goi' | 'yeuCau' }[] = [
  { name: 'Trọn gói, một khoa', people: (c) => c.goi.one.people, funds: (c) => c.goi.one.funds, outer: 'goi' },
  { name: 'Trọn gói, hai khoa', people: (c) => c.goi.two.people, funds: (c) => c.goi.two.funds, outer: 'goi' },
  { name: 'Theo yêu cầu, một khoa', people: (c) => c.yeuCau.one.people, funds: (c) => c.yeuCau.one.funds, outer: 'yeuCau' },
  { name: 'Theo yêu cầu, hai khoa', people: (c) => c.yeuCau.two.people, funds: (c) => c.yeuCau.two.funds, outer: 'yeuCau' },
  { name: 'Theo yêu cầu, chuyển quỹ, một khoa', people: () => [], funds: (c) => c.yeuCau.fundOne, outer: 'yeuCau' },
  { name: 'Theo yêu cầu, chuyển quỹ, hai khoa', people: () => [], funds: (c) => c.yeuCau.fundTwo, outer: 'yeuCau' },
];
/** Cộng cả phần của người, của quỹ và phần ngoài khối điều trị; đúng thì bằng 100. */
export const splitTotal = (c: PtttConfig, s: (typeof PTTT_SPLITS)[number]) => sum(s.people(c)) + sum(s.funds(c)) + sum(c.outer[s.outer].map((x) => x.percent));
export const ALLOWANCE_ROWS = [['main', 'Người chính'], ['assistant', 'Người phụ'], ['helper', 'Giúp việc']] as const;
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Kiểm tra bộ tỷ lệ người dùng nhập; đúng thì trả null. */
export function configProblem(c: PtttConfig): string | null {
  const pct = (l: number[], n: number) => l.length === n && l.every((x) => Number.isFinite(x) && x >= 0 && x <= 100);
  for (const [i, s] of PTTT_SPLITS.entries()) if (!pct(s.people(c), i > 3 ? 0 : i % 2 ? 6 : 3) || !pct(s.funds(c), i % 2 ? 2 : 1)) return `Tỷ lệ "${s.name}" chưa đủ hoặc chưa đúng`;
  for (const l of [c.outer.goi, c.outer.yeuCau]) {
    if (l.length > 20 || l.some((x) => !x.name.trim()) || !pct(l.map((x) => x.percent), l.length)) return 'Phần ngoài khối điều trị còn dòng thiếu tên hoặc sai tỷ lệ';
    if (new Set(l.map((x) => foldKey(x.name))).size !== l.length) return 'Phần ngoài khối điều trị có hai dòng trùng tên';
  }
  const a = c.allowance; if ([a.main, a.assistant, a.helper].some((l) => l.length !== 4 || !l.every((x) => Number.isSafeInteger(x) && x >= 0))) return 'Mức phụ cấp phải đủ 4 loại và là số đồng nguyên';
  if (!(a.procedureFactor >= 0 && a.procedureFactor <= 1)) return 'Hệ số thủ thuật phải từ 0 đến 100%';
  const s = PTTT_SPLITS.find((x) => Math.abs(splitTotal(c, x) - 100) > 0.0001); return s ? `"${s.name}" cộng lại là ${round2(splitTotal(c, s)).toLocaleString('vi-VN')}%, phải bằng 100%` : null;
}
/** Viết bộ tỷ lệ thành chữ để nhật ký cho thấy đã đổi số nào. */
export function configText(c: PtttConfig): Record<string, string> {
  const l = (x: number[]) => x.map((n) => n.toLocaleString('vi-VN')).join(' · ');
  return { ...Object.fromEntries(PTTT_SPLITS.map((s) => [s.name, [s.people(c).length ? `người ${l(s.people(c))}` : '', `quỹ ${l(s.funds(c))}`].filter(Boolean).join('; ')])),
    'Ngoài khối điều trị, trọn gói': c.outer.goi.map((x) => `${x.name} ${l([x.percent])}`).join('; '), 'Ngoài khối điều trị, theo yêu cầu': c.outer.yeuCau.map((x) => `${x.name} ${l([x.percent])}`).join('; '),
    ...Object.fromEntries(ALLOWANCE_ROWS.map(([k, name]) => [`Phụ cấp ${name.toLowerCase()}`, l(c.allowance[k])])), 'Hệ số thủ thuật': l([c.allowance.procedureFactor]) };
}

/** Bỏ dấu, chữ thường, gộp khoảng trắng: dùng để so mã và tên. */
export const foldKey = (v: string) => foldVi(v).replace(/\s+/g, ' ').trim();
/** Mã phụ thu chênh lệch gói, không phải kỹ thuật. */
export const PACKAGE_FEE = 'THU009';
const noShare = (group: string) => foldKey(group).startsWith('ko chia');

export interface PtttDraft {
  id: number; kcb: string; patient: string; birth: string; gender: string; ref: string; unitId: number; partnerUnitId: number | null; deptCount: number; startAt: string; endAt: string | null;
  mode: PtttMode; method: PtttMethod; serviceHh: string; serviceCode: string; serviceGroup: string; /** Giá theo yêu cầu trong danh mục vào ngày thực hiện. */ catalogPrice: number;
  qty: number; price: number; /** Trống là chưa biết chi phí. */ cost: number | null; paid: PtttPaid; base: number; note: string; peopleTotal: number;
  people: { position: number; personId: number | null; staffCode: string; name: string; amount: number }[];
}
/** Phiếu khác có cùng mã KCB trong toàn viện. */
export type PtttSibling = Pick<PtttDraft, 'id' | 'mode' | 'ref' | 'startAt' | 'serviceHh' | 'patient' | 'birth' | 'gender'>;
export interface PtttProof { amount: number; kcb: string; patient: string }
export interface Problem { text: string; field: string }

export const isTwin = (c: PtttSibling, d: PtttSibling) => c.id !== d.id && !((c.mode === 'GOI' && d.mode === 'PHU_CAP') || (c.mode === 'PHU_CAP' && d.mode === 'GOI'))
  && ((!!foldKey(c.ref) && foldKey(c.ref) === foldKey(d.ref)) || (c.startAt === d.startAt && c.serviceHh === d.serviceHh) || (c.mode === 'GOI' && d.mode === 'GOI'));
export const proofFits = (c: Pick<PtttDraft, 'base' | 'kcb' | 'patient'>, p: PtttProof | null) => !!p && p.amount === c.base && foldKey(p.kcb) === foldKey(c.kcb) && foldKey(p.patient) === foldKey(c.patient);

/** Điều cần nhắc người lập phiếu; còn điều cần nhắc thì khi hoàn tất phải ghi căn cứ ở ô Ghi chú. */
export function ptttWarnings(c: Pick<PtttDraft, 'mode' | 'serviceGroup' | 'deptCount' | 'catalogPrice' | 'paid' | 'cost'>): string[] {
  if (c.mode === 'PHU_CAP') return ['Đối chiếu mức bệnh viện duyệt trước khi hoàn tất. Không lấy số tiền BHYT hay tự trả làm mức phụ cấp.'];
  const w: string[] = [];
  if (noShare(c.serviceGroup)) w.push('Mã thuộc nhóm không chia kích cầu, chỉ lưu nháp được.');
  else if (c.mode === 'YEU_CAU' && foldKey(c.serviceGroup) !== `dvkt ${c.deptCount} khoa`) w.push(`Nhóm trong danh mục là "${c.serviceGroup || 'chưa phân nhóm'}", khác số khoa đang chọn.`);
  if (c.mode === 'YEU_CAU') {
    if (!c.catalogPrice) w.push('Kỹ thuật chưa có giá theo yêu cầu. Báo Kế hoạch tổng hợp.');
    if (c.paid === 'BHYT') w.push('Kỹ thuật có BHYT. Không tính kích cầu trên phần người bệnh tự trả.');
    else if (c.paid !== 'TU_TRA') w.push('Chưa xác nhận người bệnh tự trả đủ 100% ngoài gói nên tiền đem chia là 0.');
    else if (c.cost === null) w.push('Chưa nhập chi phí. Nếu không phát sinh thì nhập 0 sau khi xác minh.');
  }
  return w;
}
const dong = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 1e13;
/** Lỗi đầu tiên khiến phiếu chưa lưu được, hoặc chưa hoàn tất được khi `done`. */
export function ptttProblem(c: PtttDraft, siblings: PtttSibling[], done: boolean, proof: PtttProof | null): Problem | null {
  const no = (field: string, text: string): Problem => ({ field, text }), others = siblings.filter((x) => x.id !== c.id);
  if (c.serviceCode === PACKAGE_FEE) return no('serviceId', `${PACKAGE_FEE} là mã phụ thu, không phải kỹ thuật. Chọn kỹ thuật chính.`);
  if (c.endAt && c.endAt < c.startAt) return no('endAt', 'Giờ kết thúc trước giờ bắt đầu');
  if (c.mode === 'GOI' && others.some((x) => x.mode === 'GOI')) return no('kcb', 'Mã KCB này đã có phiếu trọn gói');
  if (others.some((x) => isTwin(c, x))) return no('kcb', 'Trùng số phiếu, hoặc trùng kỹ thuật và giờ bắt đầu với phiếu đã có');
  for (const x of others) for (const [f, a, b, name] of [['patient', c.patient, x.patient, 'họ tên'], ['birth', c.birth, x.birth, 'ngày sinh'], ['gender', c.gender, x.gender, 'giới tính']] as const)
    if (a && b && foldKey(a) !== foldKey(b)) return no(f, `Cùng mã KCB nhưng khác ${name} với phiếu đã có. Đối chiếu lại với HIS.`);
  if (![c.price, c.cost ?? 0, c.base, ...c.people.map((p) => p.amount)].every(dong)) return no('base', 'Số tiền phải là số đồng nguyên, không âm');
  if (!done) return null;

  if (c.mode === 'YEU_CAU') {
    if (!c.catalogPrice) return no('serviceId', 'Kỹ thuật chưa có giá theo yêu cầu trong danh mục. Báo Kế hoạch tổng hợp.');
    if (c.paid !== 'TU_TRA' || c.cost === null || c.price <= c.cost) return no('paid', 'Chỉ hoàn tất khi người bệnh tự trả đủ 100% ngoài gói, đã nhập chi phí và số tiền còn lại lớn hơn 0');
  }
  if (c.mode === 'GOI') {
    if (!proofFits(c, proof)) return no('proof', 'Cần gắn ảnh minh chứng đúng người bệnh và đúng số tiền chênh lệch');
    if (c.price && c.cost && c.price - c.cost !== c.base) return no('base', 'Tiền chênh lệch không khớp giá thu trừ chi phí');
  }
  if (c.deptCount === 2 && (!c.partnerUnitId || c.partnerUnitId === c.unitId)) return no('partnerUnitId', 'Chọn khoa phối hợp khác khoa chính');
  if (c.mode !== 'PHU_CAP') { if (noShare(c.serviceGroup)) return no('serviceId', 'Mã thuộc nhóm không chia kích cầu, chỉ lưu nháp được'); if (c.base <= 0) return no('base', 'Tiền đem chia phải lớn hơn 0'); }
  if (ptttWarnings(c).length && !c.note.trim()) return no('note', 'Ghi căn cứ áp dụng hoặc lý do ở ô Ghi chú');
  if (c.mode === 'PHU_CAP') { if (c.people[0]?.amount) return no('members', 'Vị trí tư vấn không có phụ cấp'); if (!c.peopleTotal) return no('members', 'Chưa nhập mức phụ cấp'); }
  const used = new Set<number>();
  for (const p of c.people) {
    if (c.mode === 'PHU_CAP' && !p.amount) continue; if (!p.personId) return no('members', `Chưa chọn người ở vị trí ${PTTT_ROLES[p.position]}`); if (!p.staffCode) return no('members', `${p.name} chưa có mã nhân viên trong hồ sơ nhân sự`);
    if (used.has(p.personId) && !c.note.trim()) return no('note', 'Một người giữ nhiều vị trí, ghi căn cứ ở ô Ghi chú'); used.add(p.personId);
  }
  return null;
}
/** "1.234.567", "1,234,567 đ" thành số đồng nguyên; ô trống là 0, không đọc được là null. */
export function parseDong(raw: string): number | null { const s = raw.replace(/[\s₫đ]/gi, ''); if (!s) return 0; if (!/^(\d+|\d{1,3}([.,]\d{3})+)$/.test(s)) return null; const n = Number(s.replace(/[.,]/g, '')); return dong(n) ? n : null; }
/** Nhận mã (P1, TDB) hoặc tên ("Thủ thuật loại 2"); ô trống là chuỗi rỗng, không nhận ra là null. */
export function parseClass(raw: string): string | null { const s = foldKey(raw); return s ? Object.entries(PTTT_CLASSES).find(([k, v]) => foldKey(k) === s || foldKey(v) === s)?.[0] ?? null : ''; }
/** Giờ Việt Nam dạng 2026-12-31T08:30, đúng dạng của ô chọn ngày giờ. */
export const vnMinute = (at: string | Date) => new Date(new Date(at).getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
export const fromVnMinute = (v: string) => new Date(`${v}:00+07:00`);
