/** Chia tiền phẫu thuật, thủ thuật (PT/TT). Hàm thuần, giữ nguyên công thức của phần mềm PT/TT bản 1.9.
 *  Tỷ lệ và mức phụ cấp không nằm trong mã nguồn: lấy từ bộ tỷ lệ có hiệu lực vào ngày thực hiện. */
import { foldVi } from './grid.ts';

/** KHOAN chia theo mục của quyết định (tiền giường, bồi dưỡng, khoản khác). PHU_CAP chỉ tính phụ cấp, dùng cho ca không chia kích cầu. */
/** Người lập phiếu chọn phiếu hưởng loại tiền nào. CHUA_CHON là phiếu nháp nhập từ sổ phẫu thuật, sổ không ghi nên để khoa chọn. */
export const PTTT_MODES = { GOI: 'Trọn gói', YEU_CAU: 'Theo yêu cầu', KHOAN: 'Theo mục', PHU_CAP: 'Phụ cấp PT/TT', CHUA_CHON: 'Chưa chọn' } as const;
export type PtttMode = keyof typeof PTTT_MODES;
/** CHI_TIET chia từng vị trí · QUY đưa cả phần của khoa vào quỹ (chỉ khoản theo yêu cầu). */
export const PTTT_METHODS = { CHI_TIET: 'Từng vị trí', QUY: 'Quỹ khoa' } as const;
export type PtttMethod = keyof typeof PTTT_METHODS;
/** Lập, hoàn tất, duyệt, chốt tháng; ai làm bước nào là do quyền được giao. Số liệu khoa nhập từ Excel đi cùng các bước, bắt đầu từ HOAN_TAT; bị trả lại thì về NHAP. */
export const PTTT_STATES = { NHAP: 'Nháp', HOAN_TAT: 'Hoàn tất', DA_DUYET: 'Đã duyệt', DA_CHOT: 'Đã chốt' } as const;
export type PtttState = keyof typeof PTTT_STATES;
export const PTTT_PAID = { CHO: 'Chờ xác nhận', TU_TRA: 'Tự trả đủ 100%, ngoài gói', BHYT: 'Có BHYT', TRONG_GOI: 'Đã nằm trong gói' } as const;
export type PtttPaid = keyof typeof PTTT_PAID;
/** Sáu vị trí của ê-kíp; một khoa chỉ dùng ba vị trí đầu. */
/** Chỗ còn thiếu của phiếu nháp nhập từ sổ phẫu thuật. */
/** Phiếu từ đâu ra, để biết phiếu nào nhập sổ mới được ghi đè. */
export const PTTT_FROM = { SO: 'Từ sổ, chưa ai sửa', SO_SUA: 'Từ sổ, khoa đã sửa', TAY: 'Khoa tự lập' } as const;
export type PtttFrom = keyof typeof PTTT_FROM;
export const PTTT_TODO = { service: 'Dịch vụ', mode: 'Hình thức', people: 'Người trong ê-kíp' } as const;
export const PTTT_ROLES = ['Tư vấn', 'Phẫu thuật, thủ thuật chính', 'Phụ phẫu thuật, thủ thuật', 'Gây mê chính, chính phối hợp', 'Phụ gây mê, phụ 1', 'KTV dụng cụ, phụ 2'] as const;
export const PTTT_CLASSES: Record<string, string> = { PDB: 'Phẫu thuật đặc biệt', P1: 'Phẫu thuật loại 1', P2: 'Phẫu thuật loại 2', P3: 'Phẫu thuật loại 3', TDB: 'Thủ thuật đặc biệt', T1: 'Thủ thuật loại 1', T2: 'Thủ thuật loại 2', T3: 'Thủ thuật loại 3' };

/** Tiền một dòng tính trên cái gì. TONG là lợi nhuận toàn viện, chỉ để ghi lại, không chia theo từng phiếu; DONG là số đồng cố định một lần; CHUA_RO là quyết định chỉ ghi phần trăm, phải chọn lại thì phiếu mới hoàn tất được. */
export const EXTRA_BASIS = { GIA: '% giá dịch vụ', DOANH_THU: '% doanh thu', LOI_NHUAN: '% lợi nhuận', TONG: '% tổng lợi nhuận toàn viện', DONG: 'đồng một lần', CHUA_RO: '%, chưa rõ tính trên gì' } as const;
export type ExtraBasis = keyof typeof EXTRA_BASIS;
/** Tiền của dòng đi đâu. */
export const EXTRA_INTO = { KHOA: 'Quỹ khoa thực hiện', KHOA2: 'Quỹ khoa phối hợp, chỉ định', VIEN: 'Quỹ bệnh viện', NGUOI: 'Người thực hiện', BAN: 'Ban, phòng khác' } as const;
export type ExtraInto = keyof typeof EXTRA_INTO;
/** Một dòng của phần tiền giường, bồi dưỡng dịch vụ kỹ thuật và khoản khác. Các dòng cùng mục, cùng nội dung là một cách chia. */
export interface PtttExtra { section: string; name: string; to: string; rate: number; basis: ExtraBasis; into: ExtraInto }

export interface PtttShare { /** % từng vị trí, theo thứ tự PTTT_ROLES. */ people: number[]; /** % quỹ: khoa chính, rồi khoa phối hợp. */ funds: number[] }
export interface PtttConfig {
  goi: { one: PtttShare; two: PtttShare };
  yeuCau: { one: PtttShare; two: PtttShare; fundOne: number[]; fundTwo: number[] };
  /** Phần ngoài khối điều trị: Quỹ bệnh viện và các ban. */
  outer: { goi: { name: string; percent: number }[]; yeuCau: { name: string; percent: number }[] };
  /** Phụ cấp, đồng một người một ca phẫu thuật; cột: đặc biệt, loại 1, 2, 3. */
  allowance: { main: number[]; assistant: number[]; helper: number[]; procedureFactor: number };
  /** Bộ lưu từ trước chưa có phần này thì theo PTTT_EXTRA. */ extra?: PtttExtra[];
}
type ExtraSeed = [to: string, rate: number, into: ExtraInto];
const group = (section: string, name: string, basis: ExtraBasis, ...l: ExtraSeed[]): PtttExtra[] => l.map(([to, rate, into]) => ({ section, name, to, rate, basis, into }));
/** Chép từ dự thảo quyết định 2027, mục 1, 3, 4, 6. Chỗ quyết định không ghi phần của bệnh viện thì để 0 cho người dùng điền. */
export const PTTT_EXTRA: PtttExtra[] = [
  ...group('I', 'Tiền giường khối ngoại', 'LOI_NHUAN', ['Khoa điều trị', 12, 'KHOA'], ['Quỹ bệnh viện', 0, 'VIEN']), ...group('I', 'Tiền giường khối nội', 'LOI_NHUAN', ['Khoa điều trị', 20, 'KHOA'], ['Quỹ bệnh viện', 0, 'VIEN']), ...group('I', 'Giường vượt định mức', 'CHUA_RO', ['Khoa điều trị', 35, 'KHOA'], ['Quỹ bệnh viện', 65, 'VIEN']),
  ...group('I', 'Tiền giường toàn viện', 'TONG', ['Ban Giám đốc', 2, 'BAN'], ['Tổ BHYT', 1, 'BAN'], ['Ban ĐD-DD', 1.5, 'BAN'], ['Ban TMHC', 4.5, 'BAN'], ['Ban KHTH', 4, 'BAN'], ['Ban Chính trị', 1.5, 'BAN'], ['Tài chính', 1.5, 'BAN'], ['Khoa Dược-TB', 4, 'BAN'], ['Khoa Khám bệnh', 2.5, 'BAN'], ['Khoa Cấp cứu', 2.5, 'BAN'], ['Khoa C1', 1.5, 'BAN'], ['Khoa C2', 1.5, 'BAN']),
  ...group('3.1', 'Siêu âm, điện tim, điện não, điện cơ, đo chức năng hô hấp, thăm dò chức năng Mắt, RHM, TMH', 'GIA', ['Khoa thực hiện', 5, 'KHOA'], ['Khoa chỉ định', 5, 'KHOA2']), ...group('3.2', 'Xét nghiệm, X-quang', 'GIA', ['Khoa thực hiện', 3, 'KHOA'], ['Khoa chỉ định', 3, 'KHOA2']),
  ...group('3.3', 'Xét nghiệm theo yêu cầu', 'LOI_NHUAN', ['Khoa chính', 20, 'KHOA'], ['Khoa phối hợp', 10, 'KHOA2'], ['Tài chính', 2, 'BAN'], ['Ban KHTH', 3, 'BAN'], ['Quỹ bệnh viện', 65, 'VIEN']), ...group('3.4', 'Chụp CT, MRI', 'LOI_NHUAN', ['Khoa', 5, 'KHOA'], ['Bác sĩ chỉ định', 5, 'NGUOI'], ['Bác sĩ đọc phim', 2, 'NGUOI']),
  ...group('3.5', 'Truyền dịch theo yêu cầu, công tiêm', 'DOANH_THU', ['Khoa', 35, 'KHOA'], ['Quỹ bệnh viện', 65, 'VIEN']), ...group('3.6', 'Tiêm vắc xin', 'LOI_NHUAN', ['Khoa tiêm', 5, 'KHOA'], ['Khoa chỉ định', 20, 'KHOA2'], ['Ban KHTH', 3, 'BAN'], ['Tài chính', 2, 'BAN'], ['Khoa Dược', 5, 'BAN'], ['Quỹ bệnh viện', 65, 'VIEN']),
  ...group('4.1', 'Phí giấy tờ hành chính', 'DOANH_THU', ['Khối điều trị, KHTH, Tài chính', 20, 'KHOA']), ...group('4.2', 'Nhà thuốc dịch vụ', 'LOI_NHUAN', ['Khoa Dược-TB', 20, 'KHOA']), ...group('4.3', 'Thù lao bán bảo hiểm', 'CHUA_RO', ['Người bán', 5, 'NGUOI'], ['Ban ĐD-DD', 20, 'BAN'], ['Tài chính', 10, 'BAN'], ['Quỹ bệnh viện', 65, 'VIEN']),
  ...group('4.4', 'Nước tinh khiết 500ml, nước dịch vụ', 'CHUA_RO', ['Ban TMHC', 50, 'BAN']), ...group('4.5', 'Tiền xe đưa đón người bệnh', 'CHUA_RO', ['Ban KHTH', 40, 'BAN']), ...group('4.6', 'Xe chuyển bệnh', 'DONG', ['Khối điều trị, Ban TMHC', 20_000, 'KHOA']), ...group('4.7', 'Tư vấn, chỉ định nhập viện', 'DONG', ['Bác sĩ tư vấn, chỉ định', 20_000, 'NGUOI']),
  ...group('6', 'Phiếu khám sức khỏe', 'CHUA_RO', ['Khoa Khám bệnh', 8, 'KHOA'], ['Khoa chuyên khoa', 3, 'BAN'], ['Ban Giám đốc', 2, 'BAN'], ['Ban KHTH', 1.5, 'BAN'], ['Tài chính', 1.5, 'BAN'], ['Khoa A5', 1.5, 'BAN'], ['Khoa B1', 1.5, 'BAN']),
];
export const extraOf = (c: PtttConfig): PtttExtra[] => c.extra ?? PTTT_EXTRA;
/** Các nội dung của một mục chia được theo từng phiếu; mục có nhiều nội dung thì người lập phiếu chọn. */
export const extraItems = (c: PtttConfig, section: string) => [...new Set(extraOf(c).filter((x) => section && x.section === section && x.basis !== 'TONG').map((x) => x.name))];
export const extraLines = (c: PtttConfig, section: string, item: string) => extraOf(c).filter((x) => x.section === section && x.name === item && x.basis !== 'TONG');
export const PTTT_DEPTS: Record<string, string> = { '': 'Chưa ghi', 1: 'DVKT 1 khoa', 2: 'DVKT 2 khoa' };
/** Mục "không chia kích cầu" trong danh mục. */
export const NO_SHARE = 'KO';
export const sectionName = (s: string) => (s === NO_SHARE ? 'Không chia' : s ? `Mục ${s}` : '');
/** Cột Nhóm của danh mục cũ trộn hai điều khác nhau: mục trong quyết định, và dịch vụ kỹ thuật một khoa hay hai khoa. Tách ra; ghi cả hai thì nhận cả hai. */
export function parseGroup(raw: string): { section: string; depts: 1 | 2 | null } {
  const s = foldKey(raw), m = /(?:^|muc )(i|\d(?:\.\d{1,2})?)(?![\d.a-z])/.exec(s.replace(/(dvkt )?[12] khoa/, ' ').trim()), k = /([12]) khoa/.exec(s);
  return { section: /^(ko|khong) chia/.test(s) ? NO_SHARE : /xe chuyen/.test(s) ? '4.6' : m ? m[1]!.toUpperCase() : '', depts: k ? (Number(k[1]) as 1 | 2) : null };
}
export const groupText = (section: string, depts: number | null) => [sectionName(section), depts ? `DVKT ${depts} khoa` : ''].filter(Boolean).join(', ');
/** Tên phần của bệnh viện trong các bộ đã lưu: "Bệnh viện", "Bệnh viện, phần còn lại". Màn hình gọi chung là Quỹ bệnh viện. */
export const HOSPITAL = 'Quỹ bệnh viện';
export const isHospital = (name: string) => /^(quy )?benh vien/.test(foldKey(name));
/** % của Quỹ bệnh viện ở phần trọn gói hoặc theo yêu cầu. */
export const hospitalPercent = (c: PtttConfig, k: 'goi' | 'yeuCau') => sum(c.outer[k].filter((x) => isHospital(x.name)).map((x) => x.percent));
export const withHospital = (c: PtttConfig, k: 'goi' | 'yeuCau', percent: number): PtttConfig => ({ ...c, outer: { ...c.outer, [k]: [{ name: HOSPITAL, percent }, ...c.outer[k].filter((x) => !isHospital(x.name))] } });

/** Hai bộ lúc mới cài, đều là bản tham khảo; bệnh viện sửa trên màn hình Tỷ lệ chia. */
const START: Omit<PtttConfig, 'allowance'> = {
  goi: { one: { people: [3, 13, 3], funds: [6] }, two: { people: [2, 13, 3, 2, 1, 1], funds: [2, 1] } },
  yeuCau: { one: { people: [5, 15, 5], funds: [5] }, two: { people: [2, 13, 3, 5, 1, 1], funds: [3, 2] }, fundOne: [30], fundTwo: [21, 9] },
  outer: { goi: [{ name: HOSPITAL, percent: 65 }, { name: 'Ban Giám đốc', percent: 2 }, { name: 'Ban Tham mưu - Hành chính', percent: 3 }, { name: 'Ban KHTH', percent: 3 }, { name: 'Tài chính', percent: 2 }], yeuCau: [{ name: HOSPITAL, percent: 65 }, { name: 'Ban KHTH', percent: 3 }, { name: 'Tài chính', percent: 2 }] },
};
export const PTTT_START: { name: string; fromDay: string; basis: string; config: PtttConfig }[] = [
  { name: 'Mức trước 11/12/2026', fromDay: '2000-01-01', basis: 'Tỷ lệ: dự thảo quyết định 2027. Phụ cấp: Quyết định 73/2011/QĐ-TTg', config: { ...START, allowance: { main: [280_000, 125_000, 65_000, 50_000], assistant: [200_000, 90_000, 50_000, 30_000], helper: [120_000, 70_000, 30_000, 15_000], procedureFactor: 0.3 } } },
  { name: 'Mức phụ cấp theo Thông tư 224/2026/TT-BQP', fromDay: '2026-12-11', basis: 'Tỷ lệ: dự thảo quyết định 2027. Phụ cấp: Thông tư 224/2026/TT-BQP, hiệu lực từ 11/12/2026', config: { ...START, allowance: { main: [280_000, 125_000, 65_000, 50_000], assistant: [200_000, 90_000, 50_000, 30_000], helper: [120_000, 70_000, 30_000, 15_000], procedureFactor: 0.3 } } },
];
type Shape = { mode: PtttMode; method: PtttMethod; deptCount: number; /** Chỉ dùng với KHOAN. */ section?: string; item?: string };

export const positionCount = (c: Shape) => (byPay(c.mode) || c.mode === 'KHOAN' || (c.mode === 'YEU_CAU' && c.method === 'QUY') ? 0 : c.deptCount === 2 ? 6 : 3);
export function percentsOf(rule: PtttConfig, c: Shape): { people: (number | null)[]; funds: number[] } {
  if (byPay(c.mode) || c.mode === 'KHOAN') return { people: [], funds: [] }; const two = c.deptCount === 2; if (c.mode === 'GOI') return two ? rule.goi.two : rule.goi.one;
  return c.method === 'QUY' ? { people: [], funds: two ? rule.yeuCau.fundTwo : rule.yeuCau.fundOne } : two ? rule.yeuCau.two : rule.yeuCau.one;
}
/** Tiền từng phần = tiền đem chia × tỷ lệ, làm tròn đến đồng. */
const cut = (base: number, percent: number) => Math.round((base * percent) / 100), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** Người nhận theo mục (bác sĩ chỉ định, đọc phim…) đứng sau sáu vị trí của ê-kíp. */
export const EXTRA_AT = 6;
/** Tiền một dòng theo mục. */
const extraMoney = (x: PtttExtra, base: number, qty: number) => (x.basis === 'DONG' ? Math.round(x.rate * qty) : cut(base, x.rate));
/** Từ ngày này mỗi phiếu chỉ hưởng một loại tiền, đúng loại người lập phiếu chọn; ca thực hiện trước đó thì phiếu theo yêu cầu, theo mục còn được cộng phụ cấp. */
export const ONE_KIND_FROM = '2027-01-01';
/** Phiếu có phụ cấp PT/TT hay không. `day` là ngày thực hiện; không ghi ngày thì tính theo cách mới. */
export const hasAllowance = (mode: PtttMode, day = ONE_KIND_FROM) => mode === 'PHU_CAP' || ((mode === 'YEU_CAU' || mode === 'KHOAN') && day.slice(0, 10) < ONE_KIND_FROM);
/** `side`: 0 khoa chính, 1 khoa phối hợp. Phụ cấp tính theo loại PT/TT, chỉ cho vị trí đã có người (`filled`), không nằm trong tiền đem chia.
 *  Vị trí có `percent` null là chỉ để nhận phụ cấp. */
export function calculate(rule: PtttConfig, c: Shape & { base: number; qty?: number; klass?: string; /** Ngày thực hiện. */ day?: string; filled?: (position: number) => boolean }) {
  if (byPay(c.mode)) {
    // Không truyền `filled` là tính thử: mỗi nhóm một người.
    const rates = c.mode === 'PHU_CAP' ? payRates(rule, c.klass ?? '') : null, l = Array.from({ length: PAY_END - PAY_AT }, (_, i) => PAY_AT + i).filter((x) => (c.filled ? c.filled(x) : (x - PAY_AT) % PAY_SIZE === 0));
    const people = l.map((position) => ({ position, role: payRole(position), percent: null as number | null, amount: rates?.[payGroup(position)] ?? 0, allowance: 0, side: 0 })); return { people, funds: [] as { side: number; name: string; percent: number; amount: number }[], peopleTotal: sum(people.map((x) => x.amount)), fundTotal: 0, allowanceTotal: 0 };
  }
  const p = percentsOf(rule, c), rate = hasAllowance(c.mode, c.day) ? allowanceRates(rule, c.klass ?? '', c.deptCount) : null, extra = (position: number) => (rate?.[position] && (!c.filled || c.filled(position)) ? rate[position]! : 0), lines = c.mode === 'KHOAN' ? extraLines(rule, c.section ?? '', c.item ?? '') : [], qty = c.qty ?? 1;
  const people = p.people.map((percent, position) => ({ position, role: PTTT_ROLES[position]! as string, percent, amount: percent === null ? extra(position) : cut(c.base, percent), allowance: extra(position), side: position < 3 ? 0 : 1 }));
  if (rate && !people.length) for (let i = 1; i < rate.length; i++) if (rate[i]) people.push({ position: i, role: PTTT_ROLES[i]!, percent: null, amount: 0, allowance: extra(i), side: i < 3 ? 0 : 1 });
  for (const [i, x] of lines.filter((y) => y.into === 'NGUOI').entries()) people.push({ position: EXTRA_AT + i, role: x.to, percent: x.basis === 'DONG' ? 0 : x.rate, amount: extraMoney(x, c.base, qty), allowance: 0, side: 0 });
  const funds = [...p.funds.map((percent, side) => ({ side, name: '', percent, amount: cut(c.base, percent) })), ...lines.filter((y) => y.into === 'KHOA' || y.into === 'KHOA2').map((x) => ({ side: x.into === 'KHOA' ? 0 : 1, name: x.to, percent: x.basis === 'DONG' ? 0 : x.rate, amount: extraMoney(x, c.base, qty) }))];
  return { people, funds, peopleTotal: sum(people.map((x) => x.amount)), fundTotal: sum(funds.map((x) => x.amount)), allowanceTotal: sum(people.map((x) => x.allowance)) };
}
/** Phần của Quỹ bệnh viện và các ban, phòng; cộng với phần của khoa là đủ 100%. */
export function outerShares(rule: PtttConfig, mode: PtttMode, base: number, by: { section?: string; item?: string; qty?: number } = {}): { name: string; percent: number; amount: number; hospital: boolean }[] {
  if (mode === 'PHU_CAP' || mode === 'CHUA_CHON') return []; if (mode === 'KHOAN') return extraLines(rule, by.section ?? '', by.item ?? '').filter((x) => x.into === 'VIEN' || x.into === 'BAN').map((x) => ({ name: x.into === 'VIEN' ? HOSPITAL : x.to, percent: x.basis === 'DONG' ? 0 : x.rate, amount: extraMoney(x, base, by.qty ?? 1), hospital: x.into === 'VIEN' }));
  return (mode === 'GOI' ? rule.outer.goi : rule.outer.yeuCau).map((x) => ({ name: isHospital(x.name) ? HOSPITAL : x.name, percent: x.percent, amount: cut(base, x.percent), hospital: isHospital(x.name) }));
}
/** Tiền đem chia của khoản theo mục: tính trên lợi nhuận thì phải biết chi phí, tính trên giá hay doanh thu thì không trừ. */
export function extraBase(lines: PtttExtra[], qty: number, unitPrice: number, cost: number | null) {
  const price = Math.round(qty * unitPrice); return { price, base: !lines.length || lines.some((x) => x.basis === 'CHUA_RO') ? 0 : !lines.some((x) => x.basis === 'LOI_NHUAN') ? price : cost === null ? 0 : Math.max(price - cost, 0) };
}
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
  { name: 'Theo yêu cầu, quỹ khoa, một khoa', people: () => [], funds: (c) => c.yeuCau.fundOne, outer: 'yeuCau' },
  { name: 'Theo yêu cầu, quỹ khoa, hai khoa', people: () => [], funds: (c) => c.yeuCau.fundTwo, outer: 'yeuCau' },
];
/** Cộng cả phần của người, của quỹ và phần ngoài khối điều trị; đúng thì bằng 100. */
export const splitTotal = (c: PtttConfig, s: (typeof PTTT_SPLITS)[number]) => sum(s.people(c)) + sum(s.funds(c)) + sum(c.outer[s.outer].map((x) => x.percent));
export const ALLOWANCE_ROWS = [['main', 'Mổ chính, gây mê hồi sức chính, châm tê chính'], ['assistant', 'Phụ mổ, phụ gây mê hồi sức, phụ châm tê'], ['helper', 'Người giúp việc cho ca mổ']] as const;
/** Người trên phiếu phụ cấp xếp theo ba nhóm trên, mỗi nhóm tối đa mười người, nhập cho ai thì người đó hưởng đủ mức. Vị trí là `PAY_AT + nhóm × PAY_SIZE + thứ tự`, tách hẳn vị trí ê-kíp của trọn gói và yêu cầu. */
export const PAY_AT = 20, PAY_SIZE = 10, PAY_END = PAY_AT + ALLOWANCE_ROWS.length * PAY_SIZE;
const PAY_ROLES = [['Mổ chính', 'Gây mê hồi sức chính', 'Châm tê chính', 'Người chính khác'], ['Phụ mổ', 'Phụ gây mê hồi sức', 'Phụ châm tê', 'Người phụ khác'], ['Người giúp việc']] as const;
export const payGroup = (position: number) => Math.floor((position - PAY_AT) / PAY_SIZE);
export const payRole = (position: number): string => { const l = PAY_ROLES[payGroup(position)] ?? [], i = (position - PAY_AT) % PAY_SIZE; return l[Math.min(i, l.length - 1)] ?? ''; };
/** Phiếu xếp người theo ba nhóm phụ cấp; phiếu chưa chọn hình thức cũng vậy vì sổ phẫu thuật ghi đúng các nhóm này. */
export const byPay = (mode: PtttMode) => mode === 'PHU_CAP' || mode === 'CHUA_CHON';
/** Vị trí ê-kíp ứng với vị trí nào trên phiếu phụ cấp, để đổi hình thức không phải gõ lại tên. */
export const TEAM_TO_PAY = [[1, 20], [3, 21], [2, 30], [4, 31], [5, 40]] as const;
/** Mức phụ cấp một người của từng nhóm; chưa rõ loại thì là null. */
export const payRates = (rule: PtttConfig, klass: string): number[] | null => { const l = allowanceRates(rule, klass, 2); return l && [l[1]!, l[2]!, l[5]!]; };
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Kiểm tra bộ tỷ lệ người dùng nhập; đúng thì trả null. */
export function configProblem(c: PtttConfig): string | null {
  const pct = (l: number[], n: number) => l.length === n && l.every((x) => Number.isFinite(x) && x >= 0 && x <= 100);
  for (const [i, s] of PTTT_SPLITS.entries()) if (!pct(s.people(c), i > 3 ? 0 : i % 2 ? 6 : 3) || !pct(s.funds(c), i % 2 ? 2 : 1)) return `Tỷ lệ "${s.name}" chưa đủ hoặc chưa đúng`;
  for (const l of [c.outer.goi, c.outer.yeuCau]) {
    if (l.length > 20 || l.some((x) => !x.name.trim()) || !pct(l.map((x) => x.percent), l.length)) return 'Phần ngoài khối điều trị còn dòng thiếu tên hoặc sai tỷ lệ';
    if (new Set(l.map((x) => foldKey(x.name))).size !== l.length) return 'Phần ngoài khối điều trị có hai dòng trùng tên';
  }
  for (const k of ['goi', 'yeuCau'] as const) if (c.outer[k].filter((x) => isHospital(x.name)).length > 1) return 'Quỹ bệnh viện chỉ ghi một dòng ở mỗi hình thức';
  const by = new Map<string, PtttExtra[]>(), l = extraOf(c); if (l.length > 200) return 'Tối đa 200 dòng tiền giường, bồi dưỡng và khoản khác';
  for (const x of l) { const at = `"${x.name || x.to || 'chưa có tên'}"`; if (!x.section.trim() || !x.name.trim() || !x.to.trim()) return `Dòng ${at} thiếu mục, nội dung hoặc nơi nhận`; if (!(x.rate >= 0) || (x.basis === 'DONG' ? !Number.isSafeInteger(x.rate) || x.rate > 1e9 : x.rate > 100)) return `Dòng ${at} chưa đúng tỷ lệ`; const k = `${x.section}|${x.name}`; by.set(k, [...(by.get(k) ?? []), x]); }
  for (const g of by.values()) {
    const at = `"${sectionName(g[0]!.section)}, ${g[0]!.name}"`; if (new Set(g.map((x) => x.basis)).size > 1) return `${at} phải tính trên cùng một thứ`; if (g[0]!.basis !== 'DONG' && sum(g.map((x) => x.rate)) > 100.0001) return `${at} cộng lại quá 100%`;
    for (const into of ['KHOA', 'KHOA2', 'VIEN'] as const) if (g.filter((x) => x.into === into).length > 1) return `${at} có hai dòng cùng vào ${EXTRA_INTO[into].toLowerCase()}`; if (g.filter((x) => x.into === 'NGUOI').length > 6) return `${at} có quá nhiều người nhận`;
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
    ...Object.fromEntries(ALLOWANCE_ROWS.map(([k, name]) => [`Phụ cấp ${name.toLowerCase()}`, l(c.allowance[k])])), 'Hệ số thủ thuật': l([c.allowance.procedureFactor]),
    'Tiền giường, bồi dưỡng, khoản khác': extraOf(c).map((x) => `${sectionName(x.section)} ${x.name}: ${x.to} ${l([x.rate])} ${EXTRA_BASIS[x.basis]}, vào ${EXTRA_INTO[x.into].toLowerCase()}`).join('; ') };
}

/** Bỏ dấu, chữ thường, gộp khoảng trắng: dùng để so mã và tên. */
export const foldKey = (v: string) => foldVi(v).replace(/\s+/g, ' ').trim();
/** Mã phụ thu chênh lệch gói, không phải kỹ thuật. */
export const PACKAGE_FEE = 'THU009';
const noShare = (group: string) => parseGroup(group).section === NO_SHARE;

export interface PtttDraft {
  id: number; kcb: string; patient: string; birth: string; gender: string; ref: string; unitId: number; partnerUnitId: number | null; deptCount: number; startAt: string; endAt: string | null;
  mode: PtttMode; method: PtttMethod; serviceHh: string; serviceCode: string; serviceGroup: string; /** Giá theo yêu cầu trong danh mục vào ngày thực hiện. */ catalogPrice: number;
  section: string; item: string; klass: string; /** Các dòng chia của mục, chỉ có với KHOAN. */ lines: PtttExtra[]; qty: number; price: number; /** Trống là chưa biết chi phí. */ cost: number | null; paid: PtttPaid; base: number; note: string; peopleTotal: number; allowanceTotal: number;
  people: { position: number; role: string; personId: number | null; staffCode: string; name: string; amount: number; allowance: number }[];
}
/** Phiếu khác có cùng mã KCB trong toàn viện. */
export type PtttSibling = Pick<PtttDraft, 'id' | 'mode' | 'ref' | 'startAt' | 'serviceHh' | 'patient' | 'birth' | 'gender'>;
export interface PtttProof { amount: number; kcb: string; patient: string }
export interface Problem { text: string; field: string }

/** Phiếu không ghi giờ thì `startAt` chỉ có ngày; một bên không có giờ thì so theo ngày. */
const sameTime = (a: string, b: string) => { const n = Math.min(a.length, b.length); return a.slice(0, n) === b.slice(0, n); };
/** Cùng một dịch vụ của cùng người bệnh mà hai phiếu hưởng hai loại tiền khác nhau. Phiếu chưa chọn hình thức thì chưa tính. */
export const otherKind = (c: PtttSibling, d: PtttSibling) => c.id !== d.id && !!c.serviceHh && c.serviceHh === d.serviceHh && c.mode !== d.mode && c.mode !== 'CHUA_CHON' && d.mode !== 'CHUA_CHON';
/** Mỗi ca chỉ hưởng một loại tiền, nên đã có phiếu yêu cầu hay trọn gói thì không lập thêm phiếu phụ cấp cho đúng ca đó. */
export const isTwin = (c: PtttSibling, d: PtttSibling) => c.id !== d.id && ((!!foldKey(c.ref) && foldKey(c.ref) === foldKey(d.ref)) || (sameTime(c.startAt, d.startAt) && c.serviceHh === d.serviceHh) || (c.mode === 'GOI' && d.mode === 'GOI'));
export const proofFits = (c: Pick<PtttDraft, 'base' | 'kcb' | 'patient'>, p: PtttProof | null) => !!p && p.amount === c.base && foldKey(p.kcb) === foldKey(c.kcb) && foldKey(p.patient) === foldKey(c.patient);

/** Điều cần nhắc người lập phiếu; còn điều cần nhắc thì khi hoàn tất phải ghi căn cứ ở ô Ghi chú. */
export function ptttWarnings(c: Pick<PtttDraft, 'mode' | 'method' | 'serviceGroup' | 'deptCount' | 'catalogPrice' | 'paid' | 'cost' | 'klass' | 'allowanceTotal' | 'lines' | 'startAt'>): string[] {
  if (c.mode === 'CHUA_CHON') return ['Chưa chọn hình thức hưởng tiền: trọn gói, theo yêu cầu hay phụ cấp.']; if (c.mode === 'PHU_CAP') return []; const w: string[] = [], { depts } = parseGroup(c.serviceGroup);
  if (noShare(c.serviceGroup)) w.push('Mã thuộc nhóm không chia kích cầu, chỉ lưu nháp được.');
  else if (c.mode === 'YEU_CAU' && depts !== c.deptCount) w.push(depts ? `Danh mục ghi dịch vụ này ${depts === 1 ? 'một khoa' : 'hai khoa'} làm, khác số khoa đang chọn.` : 'Danh mục chưa ghi dịch vụ này một khoa hay hai khoa làm.');
  if (c.klass && !c.allowanceTotal && hasAllowance(c.mode, c.startAt) && (c.mode === 'KHOAN' || c.method === 'QUY')) w.push('Dịch vụ có loại PT/TT nhưng chưa chọn người nên chưa có phụ cấp cho ai.');
  if (c.mode === 'KHOAN' && c.cost === null && c.lines.some((x) => x.basis === 'LOI_NHUAN')) w.push('Khoản này chia trên lợi nhuận. Chưa nhập chi phí nên tiền đem chia là 0.');
  if (c.mode === 'YEU_CAU') {
    if (!c.catalogPrice) w.push('Dịch vụ chưa có giá theo yêu cầu. Báo Kế hoạch tổng hợp.');
    if (c.paid === 'BHYT') w.push('Dịch vụ có BHYT. Không tính kích cầu trên phần người bệnh tự trả.');
    else if (c.paid !== 'TU_TRA') w.push('Chưa xác nhận người bệnh tự trả đủ 100% ngoài gói nên tiền đem chia là 0.');
    else if (c.cost === null) w.push('Chưa nhập chi phí. Nếu không phát sinh thì nhập 0 sau khi xác minh.');
  }
  return w;
}
const dong = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 1e13;
/** Lỗi đầu tiên khiến phiếu chưa lưu được, hoặc chưa hoàn tất được khi `done`. */
export function ptttProblem(c: PtttDraft, siblings: PtttSibling[], done: boolean, proof: PtttProof | null): Problem | null {
  const no = (field: string, text: string): Problem => ({ field, text }), others = siblings.filter((x) => x.id !== c.id);
  if (done && !c.serviceHh) return no('serviceId', 'Chưa chọn dịch vụ trong danh mục');
  if (done && c.mode === 'CHUA_CHON') return no('mode', 'Chưa chọn hình thức: trọn gói, theo yêu cầu hay phụ cấp');
  if (c.serviceCode === PACKAGE_FEE) return no('serviceId', `${PACKAGE_FEE} là mã phụ thu, không phải dịch vụ chính. Chọn dịch vụ chính.`);
  if (c.endAt && c.endAt < c.startAt) return no('endAt', 'Giờ kết thúc trước giờ bắt đầu');
  if (c.mode === 'GOI' && others.some((x) => x.mode === 'GOI')) return no('kcb', 'Mã KCB này đã có phiếu trọn gói');
  // So theo ngày chứ không theo giờ, để ghi lệch giờ cũng không hưởng được hai loại tiền.
  const mixed = others.filter((x) => otherKind(c, x)), on = mixed.find((x) => x.startAt.slice(0, 10) === c.startAt.slice(0, 10)), name = (x: PtttSibling) => `phiếu ${x.ref || 'khác'} hưởng ${PTTT_MODES[x.mode][0]!.toLowerCase()}${PTTT_MODES[x.mode].slice(1)}`; if (on) return no('mode', `Dịch vụ này cùng ngày đã có ${name(on)}. Một dịch vụ chỉ hưởng một loại tiền.`);
  if (others.some((x) => isTwin(c, x))) return no('kcb', 'Người bệnh này đã có phiếu cùng dịch vụ, cùng ngày giờ. Làm nhiều lần trong ngày thì ghi số lượng, hoặc ghi giờ bắt đầu ở từng phiếu.');
  for (const x of others) for (const [f, a, b, name] of [['patient', c.patient, x.patient, 'họ tên'], ['birth', c.birth, x.birth, 'ngày sinh'], ['gender', c.gender, x.gender, 'giới tính']] as const)
    if (a && b && foldKey(a) !== foldKey(b)) return no(f, `Cùng mã KCB nhưng khác ${name} với phiếu đã có. Đối chiếu lại với HIS.`);
  if (![c.price, c.cost ?? 0, c.base, ...c.people.map((p) => p.amount)].every(dong)) return no('base', 'Số tiền phải là số đồng nguyên, không âm');
  if (!done) return null;
  if (mixed.length && !c.note.trim()) return no('note', `Người bệnh có ${name(mixed[0]!)} cho chính dịch vụ này ở ngày khác. Nếu đúng là làm nhiều lần thì ghi lý do ở ô Ghi chú.`);

  if (c.mode === 'YEU_CAU') {
    if (!c.catalogPrice) return no('serviceId', 'Dịch vụ chưa có giá theo yêu cầu trong danh mục. Báo Kế hoạch tổng hợp.');
    if (c.paid !== 'TU_TRA' || c.cost === null || c.price <= c.cost) return no('paid', 'Chỉ hoàn tất khi người bệnh tự trả đủ 100% ngoài gói, đã nhập chi phí và số tiền còn lại lớn hơn 0');
  }
  if (c.mode === 'KHOAN') {
    if (!c.lines.length) return no('item', 'Chọn nội dung chia theo mục'); if (c.lines.some((x) => x.basis === 'CHUA_RO')) return no('item', 'Chưa rõ khoản này tính trên giá, doanh thu hay lợi nhuận. Chọn ở trang Tỷ lệ chia trước.'); if (!c.lines.some((x) => x.rate > 0)) return no('item', 'Mục này chưa có tỷ lệ. Điền ở trang Tỷ lệ chia trước.');
    if (c.lines.some((x) => x.basis === 'LOI_NHUAN') && c.cost === null) return no('cost', 'Khoản này chia trên lợi nhuận nên phải nhập chi phí');
  }
  if (c.mode === 'GOI') {
    if (!proofFits(c, proof)) return no('proof', 'Cần gắn ảnh minh chứng đúng người bệnh và đúng số tiền chênh lệch');
    if (c.price && c.cost && c.price - c.cost !== c.base) return no('base', 'Tiền chênh lệch không khớp giá thu trừ chi phí');
  }
  if (c.deptCount === 2 && (!c.partnerUnitId || c.partnerUnitId === c.unitId)) return no('partnerUnitId', 'Chọn khoa phối hợp khác khoa chính');
  if (c.mode !== 'PHU_CAP') { if (noShare(c.serviceGroup)) return no('serviceId', 'Mã thuộc nhóm không chia kích cầu, chỉ lưu nháp được'); if (c.base <= 0 && !c.lines.some((x) => x.basis === 'DONG')) return no('base', 'Tiền đem chia phải lớn hơn 0'); }
  if (ptttWarnings(c).length && !c.note.trim()) return no('note', 'Ghi căn cứ áp dụng hoặc lý do ở ô Ghi chú');
  if (c.mode === 'PHU_CAP') { if (!c.klass) return no('klass', 'Chọn loại PT/TT để tính phụ cấp'); if (!c.peopleTotal) return no('members', 'Chọn người nhận phụ cấp'); }
  const used = new Set<number>();
  for (const p of c.people) {
    if (!p.amount && !p.allowance) continue; if (!p.personId) return no('members', `Chưa chọn người ở vị trí ${p.role}`); if (!p.staffCode) return no('members', `${p.name} chưa có mã nhân viên trong hồ sơ nhân sự`);
    if (used.has(p.personId) && c.mode === 'PHU_CAP') return no('members', `${p.name} được nhập hai lần. Mỗi người chỉ hưởng một mức phụ cấp trong một ca.`);
    if (used.has(p.personId) && !c.note.trim()) return no('note', 'Một người giữ nhiều vị trí, ghi căn cứ ở ô Ghi chú'); used.add(p.personId);
  }
  const open = c.people.find((p) => p.name && !p.personId); if (open) return no('members', `Sổ phẫu thuật ghi ${open.name} ở vị trí ${open.role}. Chọn đúng người, hoặc bỏ tên này.`);
  return null;
}
/** "1.234.567", "1,234,567 đ" thành số đồng nguyên; ô trống là 0, không đọc được là null. */
export function parseDong(raw: string): number | null { const s = raw.replace(/[\s₫đ]/gi, ''); if (!s) return 0; if (!/^(\d+|\d{1,3}([.,]\d{3})+)$/.test(s)) return null; const n = Number(s.replace(/[.,]/g, '')); return dong(n) ? n : null; }
/** Nhận mã (P1, TDB) hoặc tên ("Thủ thuật loại 2"); ô trống là chuỗi rỗng, không nhận ra là null. */
export function parseClass(raw: string): string | null { const s = foldKey(raw); return s ? Object.entries(PTTT_CLASSES).find(([k, v]) => foldKey(k) === s || foldKey(v) === s)?.[0] ?? null : ''; }
/** Giờ Việt Nam dạng 2026-12-31T08:30, đúng dạng của ô chọn ngày giờ. */
export const vnMinute = (at: string | Date) => new Date(new Date(at).getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
export const fromVnMinute = (v: string) => new Date(`${v}:00+07:00`);
