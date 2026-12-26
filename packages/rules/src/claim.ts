/** Lỗi giám định BHYT: các bước của một lượt khám, nhận ra cột trong tệp HIS, chống nhập trùng. */
export type ClaimState = 'OPEN' | 'CONFIRMED' | 'FIXED' | 'CLOSED';
export const CLAIM_STATES: Record<ClaimState, string> = { OPEN: 'Chưa xử lý', CONFIRMED: 'Đang sửa', FIXED: 'Chờ đối chiếu', CLOSED: 'Đã xong' };
export const CLAIM_ORDER: readonly ClaimState[] = ['OPEN', 'CONFIRMED', 'FIXED', 'CLOSED'];
export type ClaimMove = 'CONFIRM' | 'FIX' | 'CLOSE' | 'BACK';
export const CLAIM_MOVES: Record<ClaimMove, string> = { CONFIRM: 'Nhận sửa', FIX: 'Đã sửa xong', CLOSE: 'Đối chiếu đạt', BACK: 'Trả lại bước trước' };
/** Bước tới của một thao tác, hoặc null nếu không làm được ở bước này. Sửa xong ngay thì không phải bấm nhận trước. */
export function claimAfter(s: ClaimState, m: ClaimMove): ClaimState | null {
  if (m === 'BACK') return CLAIM_ORDER[CLAIM_ORDER.indexOf(s) - 1] ?? null;
  if (m === 'CONFIRM') return s === 'OPEN' ? 'CONFIRMED' : null;
  if (m === 'FIX') return s === 'OPEN' || s === 'CONFIRMED' ? 'FIXED' : null;
  return s === 'FIXED' ? 'CLOSED' : null;
}

export const CLAIM_FIELDS = { code: 'Mã lượt khám (MA_LK)', error: 'Loại lỗi', detail: 'Mô tả', drugCode: 'Mã thuốc', substance: 'Hoạt chất', drugName: 'Tên thuốc', dxHave: 'Mã bệnh đang ghi', dxRule: 'Mã bệnh theo quy định', doctor: 'Bác sĩ', unit: 'Khoa, phòng' } as const;
export type ClaimField = keyof typeof CLAIM_FIELDS;
export type ClaimMap = Partial<Record<ClaimField, string>>;
const ALSO: Record<ClaimField, string[]> = {
  code: ['ma lk', 'ma kcb', 'ma lien ket', 'ma ho so', 'ma luot kham'], error: ['ma loi', 'ma ly do', 'loai loi', 'loi'], detail: ['mo ta', 'mo ta loi', 'noi dung loi', 'noi dung'],
  drugCode: ['ma thuoc'], substance: ['ten hoat chat', 'hoat chat'], drugName: ['ten thuoc'], dxHave: ['ma benh his', 'benh his', 'ma icd his', 'icd his', 'ma benh dang ghi'], dxRule: ['ma benh yeu cau', 'benh yeu cau', 'ma icd yeu cau', 'ma benh dung', 'ma benh theo quy dinh'],
  doctor: ['bac si', 'ten bac si', 'bac si dieu tri', 'bac si chi dinh', 'nguoi ke don'], unit: ['khoa', 'ten khoa', 'khoa phong', 'khoa dieu tri'],
};
const tidy = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
/** Cột nào của tệp ứng với ô nào. Cách ghép lần trước được ưu tiên nếu cột đó còn trong tệp. */
export function mapClaimColumns(headers: string[], saved: ClaimMap = {}): ClaimMap {
  const h = headers.map(tidy), used = new Set<number>(), out: ClaimMap = {};
  for (const f of Object.keys(CLAIM_FIELDS) as ClaimField[]) {
    const i = [...(saved[f] ? [tidy(saved[f])] : []), ...ALSO[f]].map((x) => h.findIndex((y, n) => y === x && !used.has(n))).find((n) => n >= 0) ?? -1;
    if (i >= 0) { used.add(i); out[f] = headers[i]!; }
  }
  return out;
}
/** Chỉ dòng giống hệt mọi ô mới là trùng: một lượt có thể có nhiều dòng cùng thuốc nhưng khác mã bệnh. */
export const claimKey = (r: { code: string; error: string; detail: string; drugCode: string; substance: string; drugName: string; dxHave: string; dxRule: string }) => [r.code, r.drugCode, r.substance, r.drugName, r.dxHave, r.dxRule, r.error, r.detail].map((x) => x.trim().toUpperCase()).join('|');
export const icdList = (s: string) => [...new Set(s.split(/[;,\s]+/).map((x) => x.trim().toUpperCase()).filter((x) => x && x !== '0'))]; // HIS ghi 0 khi không có mã nào
/** Lỗi chống chỉ định thì mã theo quy định là mã KHÔNG được có, ngược với lỗi thiếu mã bệnh. */
export const isForbidden = (error: string) => tidy(error).includes('chong chi dinh');
export const icdKey = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const CHAPTERS: [string, string, string][] = [ // [mã đầu tiên của chương, số chương, tên]
  ['A00', 'I', 'Bệnh nhiễm trùng và ký sinh trùng'], ['C00', 'II', 'Khối u'], ['D50', 'III', 'Bệnh máu, cơ quan tạo máu và miễn dịch'], ['E00', 'IV', 'Bệnh nội tiết, dinh dưỡng và chuyển hoá'], ['F00', 'V', 'Rối loạn tâm thần và hành vi'], ['G00', 'VI', 'Bệnh hệ thần kinh'],
  ['H00', 'VII', 'Bệnh mắt và phần phụ'], ['H60', 'VIII', 'Bệnh tai và xương chũm'], ['I00', 'IX', 'Bệnh hệ tuần hoàn'], ['J00', 'X', 'Bệnh hệ hô hấp'], ['K00', 'XI', 'Bệnh hệ tiêu hoá'], ['L00', 'XII', 'Bệnh da và mô dưới da'], ['M00', 'XIII', 'Bệnh hệ cơ xương khớp và mô liên kết'],
  ['N00', 'XIV', 'Bệnh hệ tiết niệu, sinh dục'], ['O00', 'XV', 'Thai nghén, sinh đẻ và hậu sản'], ['P00', 'XVI', 'Bệnh lý thời kỳ chu sinh'], ['Q00', 'XVII', 'Dị tật bẩm sinh, bất thường nhiễm sắc thể'], ['R00', 'XVIII', 'Triệu chứng, dấu hiệu bất thường'], ['S00', 'XIX', 'Chấn thương, ngộ độc'],
  ['U00', 'XXII', 'Mã dành cho mục đích đặc biệt'], ['V00', 'XX', 'Nguyên nhân bên ngoài của bệnh tật và tử vong'], ['Z00', 'XXI', 'Yếu tố ảnh hưởng tình trạng sức khoẻ'],
];
export const ICD_CHAPTERS = CHAPTERS.map(([from, code, name]) => ({ from, code, name }));
/** Phân tích một mã ICD-10: chương, nhóm, mã cha, dấu hoa thị/chữ thập. Mã sai dạng trả null. */
export function parseIcd(raw: string) {
  const s = raw.trim().toUpperCase(), marker = /[†*]$/.exec(s)?.[0] ?? '', bare = icdKey(s); if (!/^[A-Z]\d{2}[0-9A-Z]{0,4}$/.test(bare) || !/^[A-Z]\d{2}(\.?[0-9A-Z]{1,4})?[†*]?$/.test(s)) return null;
  const code = bare.length > 3 ? `${bare.slice(0, 3)}.${bare.slice(3)}` : bare, ch = [...ICD_CHAPTERS].reverse().find((x) => x.from <= bare.slice(0, 3))!;
  return { code: code + marker, key: bare, block: bare.slice(0, 3), parent: bare.length > 3 ? bare.slice(0, -1) : '', level: bare.length - 2, marker, chapter: ch.code, chapterName: ch.name };
}
