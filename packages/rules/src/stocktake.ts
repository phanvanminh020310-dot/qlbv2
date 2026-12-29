/** Bảng tổng hợp kiểm kê: gộp theo nhóm rồi theo mẫu máy, hoặc theo tên khi chưa gắn mẫu máy. */
export const CONDITIONS = { GOOD: 'Tốt', FAIR: 'Khá', MEDIUM: 'Trung bình', POOR: 'Kém', BROKEN: 'Hỏng' } as const;
export type Condition = keyof typeof CONDITIONS;
/** MATCH khớp · MOVED sai vị trí · WORN khác tình trạng · MISSING thiếu · EXTRA thừa · UNKNOWN mã chưa có hồ sơ · '' chưa kiểm */
export type CountResult = '' | 'MATCH' | 'MOVED' | 'WORN' | 'MISSING' | 'EXTRA' | 'UNKNOWN';
export type AssetStatus = 'STORED' | 'USED' | 'REPAIR' | 'BROKEN' | 'RETIRING' | 'SEALED' | 'RETIRED' | 'LOST';
interface What { modelId: number | null; modelCode: string; modelName: string; modelGroup: string; modelPrice: number; groupCode: string; groupName: string; name: string; unit: string; qty: number; /** Có thì tài sản đứng một dòng riêng thay vì gộp theo mẫu máy. */ own?: { code: string; detail: string; note: string; price: number } }
export interface CountedItem extends What { cost: number; expected: boolean; found: boolean; result: CountResult; /** Ghi tăng từ đầu năm đến ngày chốt sổ. */ added: boolean; condition: Condition | ''; bookCondition: Condition | ''; grade: number | null; bookStatus: AssetStatus | ''; settle: '' | 'MOVE' | 'LOST' | 'BROKEN' | 'ACCEPT' }
export const SUMMARY_KEYS = ['opening', 'increase', 'decrease', 'book', 'real', 'realCost', 'surplus', 'shortage', 'g1', 'g2', 'g3', 'g4', 'g5', 'storeTop', 'storeUnit', 'factory', 'transfer', 'dispose'] as const;
export type SummaryKey = (typeof SUMMARY_KEYS)[number];
export type SummaryNumbers = Record<SummaryKey, number>;
export interface SummaryRow extends SummaryNumbers { code: string; name: string; unit: string; unitPrice: number; note: string; /** Dòng chữ nhỏ dưới tên: số máy, nơi đặt theo sổ. */ detail?: string }
export interface SummarySection extends SummaryNumbers { name: string; rows: SummaryRow[] }

const GRADE: Record<Condition, number> = { GOOD: 1, FAIR: 2, MEDIUM: 3, POOR: 4, BROKEN: 5 }, zero = () => Object.fromEntries(SUMMARY_KEYS.map((k) => [k, 0])) as SummaryNumbers, natural = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' }), whole = (n: number) => Math.max(1, Math.trunc(n) || 1);
/** Cấp chất lượng: tình trạng thấy khi kiểm, rồi cấp ghi ở hồ sơ, rồi tình trạng trên sổ. */
export const gradeOf = (i: Pick<CountedItem, 'condition' | 'grade' | 'bookCondition'>) => (i.condition ? GRADE[i.condition] : i.grade && i.grade >= 1 && i.grade <= 5 ? i.grade : i.bookCondition ? GRADE[i.bookCondition] : null);
function identity(i: What & { result?: CountResult }) {
  if (i.result === 'UNKNOWN' && i.own) return { key: `a${i.own.code}`, section: 'Tài sản chưa có hồ sơ', sort: '2|', code: i.own.code, name: 'Chưa có hồ sơ tài sản', unit: 'Cái', price: 0 };
  if (i.result === 'UNKNOWN') return { key: 'UNKNOWN', section: 'Tài sản chưa có hồ sơ', sort: '2|', code: '', name: 'Mã quét được nhưng chưa có hồ sơ tài sản', unit: 'Cái', price: 0 };
  const section = i.modelGroup.trim() || i.groupName.trim() || 'Khác', sort = i.groupCode ? `0|${i.groupCode}|${section}` : `1|${section}`;
  if (i.own) return { key: `a${i.own.code}`, section, sort, code: i.own.code, name: i.name.trim() || i.modelName || 'Không tên', unit: i.unit || 'Cái', price: i.own.price };
  if (i.modelId) return { key: `m${i.modelId}`, section, sort, code: i.modelCode, name: i.modelName || i.name, unit: i.unit || 'Cái', price: i.modelPrice };
  const name = i.name.trim() || 'Không tên'; return { key: `n${section}|${name.toLowerCase()}|${i.unit}`, section, sort, code: '', name, unit: i.unit || 'Cái', price: 0 };
}
/** `byBook`: đợt chưa kiểm chiếc nào thì thành tiền tạm lấy theo sổ thay vì để trống. */
export function summarize(items: CountedItem[], gone: What[] = [], byBook = false): { sections: SummarySection[]; total: SummaryNumbers } {
  type Work = { row: SummaryRow; cost: number; qty: number; bookCost: number; bookQty: number; moved: number; worn: number };
  const sections = new Map<string, { name: string; sort: string; rows: Map<string, Work> }>();
  const at = (i: What & { result?: CountResult }) => {
    const id = identity(i); let s = sections.get(id.section); if (!s) sections.set(id.section, s = { name: id.section, sort: id.sort, rows: new Map() }); if (id.sort < s.sort) s.sort = id.sort;
    let w = s.rows.get(id.key); if (!w) s.rows.set(id.key, w = { row: { ...zero(), code: id.code, name: id.name, unit: id.unit, unitPrice: id.price, note: i.own?.note ?? '', ...(i.own ? { detail: i.own.detail } : {}) }, cost: 0, qty: 0, bookCost: 0, bookQty: 0, moved: 0, worn: 0 }); return w;
  };
  for (const i of items) {
    const w = at(i), r = w.row, q = whole(i.qty);
    if (i.expected) { r.book += q; w.bookCost += i.cost; w.bookQty += q; if (byBook) r.realCost += i.cost; if (i.added) r.increase += q; }
    if (i.result === 'MISSING') r.shortage += q; if (i.result === 'EXTRA' || i.result === 'UNKNOWN') r.surplus += q; if (i.result === 'MOVED') w.moved += q; if (i.result === 'WORN') w.worn += q;
    if (i.found) { r.real += q; r.realCost += i.cost; w.cost += i.cost; w.qty += q; const g = gradeOf(i); if (g) r[`g${g}` as SummaryKey] += q; if (i.bookStatus === 'STORED' || i.bookStatus === 'SEALED') r.storeUnit += q; if (i.bookStatus === 'REPAIR') r.factory += q; }
    if (i.settle === 'MOVE') r.transfer += q; if (i.bookStatus === 'RETIRING' || i.settle === 'BROKEN') r.dispose += q;
  }
  for (const g of gone) at(g).row.decrease += whole(g.qty);
  const add = (to: SummaryNumbers, l: SummaryNumbers[]) => { for (const x of l) for (const k of SUMMARY_KEYS) to[k] += x[k]; return to; };
  const out = [...sections.values()].sort((a, b) => natural(a.sort, b.sort)).map((s): SummarySection => {
    const rows = [...s.rows.values()].map((w) => { const r = w.row; r.opening = Math.max(0, r.book - r.increase + r.decrease); if (!r.unitPrice && w.qty) r.unitPrice = Math.round(w.cost / w.qty); if (!r.unitPrice && w.bookQty) r.unitPrice = Math.round(w.bookCost / w.bookQty); if (r.detail === undefined) r.note = [w.moved && `Sai vị trí ${w.moved}`, w.worn && `Khác tình trạng ${w.worn}`].filter(Boolean).join('; '); return r; })
      .sort((a, b) => (a.code && b.code ? natural(a.code, b.code) : a.code ? -1 : b.code ? 1 : natural(a.name, b.name)));
    return { name: s.name, rows, ...add(zero(), rows) };
  });
  return { sections: out, total: add(zero(), out) };
}
export interface CommitteeMember { personId?: number; name: string; rank?: string; position?: string; role?: string; signTitle?: string; slot?: string; /** false: giữ vị trí ký trên biên bản nhưng không in tên người ký. Dữ liệu cũ không có trường này thì vẫn hiện tên. */ showName?: boolean }
const SLOT = /^[a-z][a-z0-9_]{0,39}$/, CHAIR = /chủ tịch|trưởng ban/i;
/** Năm vị trí ký của mẫu bảng tổng hợp. */
export const SIGN_SLOTS = [{ key: 'secretary', title: 'THƯ KÝ TỔ KIỂM KÊ', role: 'Thư ký' }, { key: 'team', title: 'TỔ KIỂM KÊ', role: 'Uỷ viên' }, { key: 'finance', title: 'BAN TÀI CHÍNH', role: 'Uỷ viên' }, { key: 'it', title: 'PHỤ TRÁCH CNTT', role: 'Uỷ viên' }, { key: 'chair', title: 'CHỦ TỊCH HĐKK', role: 'Chủ tịch hội đồng' }] as const;
/** Khối ký theo thứ tự khai báo, gộp người cùng chức danh ký; chủ tịch đứng cuối bên phải. */
export function signatures(committee: CommitteeMember[], creator: string, approver: string): { title: string; names: string[] }[] {
  const groups = new Map<string, { title: string; names: string[]; chair: boolean }>();
  for (const m of committee) {
    const name = m.name?.trim(); if (!name) continue;
    const slot = SIGN_SLOTS.find((s) => s.key === m.slot), title = (m.signTitle || slot?.title || m.role || m.position || 'Thành viên').trim().replace(/\s+/g, ' '), own = !!m.slot && SLOT.test(m.slot), key = own ? `k:${m.slot}` : title.toLowerCase();
    const chair = own ? (slot ? slot.key === 'chair' : CHAIR.test(title)) || CHAIR.test(m.role ?? '') : CHAIR.test(`${title} ${m.role ?? ''}`), g = groups.get(key) ?? { title, names: [], chair: false };
    g.chair ||= chair; if (m.showName !== false) g.names.push([m.rank?.trim(), name].filter(Boolean).join(' ')); groups.set(key, g);
  }
  const l = [...groups.values()]; if (!l.length) return [{ title: 'Người lập', names: [creator] }, { title: 'Thủ trưởng đơn vị', names: [approver] }];
  return [...l.filter((g) => !g.chair), ...l.filter((g) => g.chair)].map(({ title, names }) => ({ title, names }));
}
