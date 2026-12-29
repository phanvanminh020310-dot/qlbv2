/** Mọi cột của danh sách tài sản. Ô riêng của từng sổ được ghép thêm lúc chạy. */
import { STATUSES } from './asset.ts';
import type { ColumnDef } from './grid.ts';
import { CONDITIONS } from './stocktake.ts';

const ID = 'Nhận diện', AT = 'Nơi dùng', VALUE = 'Giá trị, hao mòn', FROM = 'Nguồn gốc', LOG = 'Theo dõi';
export const ASSET_COLUMNS: ColumnDef[] = [
  { key: 'code', label: 'Mã', type: 'text', width: 116, group: ID }, { key: 'name', label: 'Tên tài sản', type: 'text', width: 300, group: ID }, { key: 'specs', label: 'Thông số kỹ thuật', type: 'text', width: 240, group: ID },
  { key: 'hostname', label: 'Tên máy BV', type: 'text', width: 130, off: true, group: ID }, { key: 'model', label: 'Mẫu máy', type: 'text', width: 170, off: true, group: ID }, { key: 'serial', label: 'Số máy (serial)', type: 'text', width: 150, off: true, group: ID },
  { key: 'group', label: 'Nhóm', type: 'text', width: 170, off: true, group: ID }, { key: 'book', label: 'Sổ quản lý', type: 'text', width: 150, off: true, group: ID }, { key: 'unitName', label: 'Đơn vị tính', type: 'text', width: 100, off: true, group: ID }, { key: 'quantity', label: 'Số lượng', type: 'number', width: 96, off: true, group: ID, sum: true },
  { key: 'unit', label: 'Khoa, phòng', type: 'text', width: 168, group: AT }, { key: 'place', label: 'Vị trí', type: 'text', width: 140, group: AT }, { key: 'holder', label: 'Người giữ', type: 'text', width: 160, off: true, group: AT }, { key: 'status', label: 'Trạng thái', type: 'pick', width: 118, group: AT, labels: STATUSES }, { key: 'condition', label: 'Tình trạng', type: 'pick', width: 120, off: true, group: AT, labels: CONDITIONS }, { key: 'grade', label: 'Cấp chất lượng', type: 'number', width: 120, off: true, group: AT },
  { key: 'cost', label: 'Nguyên giá', type: 'money', width: 128, group: VALUE, sum: true }, { key: 'worn', label: 'Hao mòn luỹ kế', type: 'money', width: 138, off: true, group: VALUE, sum: true }, { key: 'left', label: 'Còn lại', type: 'money', width: 128, group: VALUE, sum: true }, { key: 'rate', label: 'Tỉ lệ hao mòn (%)', type: 'number', width: 130, off: true, group: VALUE }, { key: 'lifeMonths', label: 'Số tháng sử dụng', type: 'number', width: 130, off: true, group: VALUE }, { key: 'wornYear', label: 'Đã tính hao mòn đến năm', type: 'year', width: 140, off: true, group: VALUE },
  { key: 'maker', label: 'Hãng', type: 'text', width: 120, off: true, group: FROM }, { key: 'madeIn', label: 'Nước sản xuất', type: 'text', width: 120, off: true, group: FROM }, { key: 'madeYear', label: 'Năm sản xuất', type: 'year', width: 110, off: true, group: FROM }, { key: 'gotOn', label: 'Ngày nhận', type: 'date', width: 116, off: true, group: FROM }, { key: 'usedOn', label: 'Ngày sử dụng', type: 'date', width: 116, off: true, group: FROM }, { key: 'fund', label: 'Nguồn vốn', type: 'text', width: 160, off: true, group: FROM }, { key: 'supplier', label: 'Nhà cung cấp', type: 'text', width: 180, off: true, group: FROM }, { key: 'papers', label: 'Hồ sơ gốc', type: 'text', width: 160, off: true, group: FROM },
  { key: 'dueOn', label: 'Hạn gần nhất', type: 'date', width: 120, off: true, group: LOG }, { key: 'countedAt', label: 'Kiểm kê gần nhất', type: 'time', width: 140, off: true, group: LOG }, { key: 'note', label: 'Ghi chú', type: 'text', width: 220, off: true, group: LOG }, { key: 'createdAt', label: 'Ngày nhập sổ', type: 'time', width: 130, off: true, group: LOG }, { key: 'updatedAt', label: 'Sửa gần nhất', type: 'time', width: 130, off: true, group: LOG },
];
export const MONEY_COLUMNS = ['cost', 'worn', 'left'];
interface Own { key: string; label: string; type: 'text' | 'number' | 'date' | 'select' }
/** Ô riêng của các sổ thành cột `x.<mã ô>`. Hai sổ dùng chung một mã ô thì chỉ ra một cột. */
export function ownColumns(books: { name: string; fields: Own[] }[]): ColumnDef[] {
  const out = new Map<string, ColumnDef>();
  for (const b of books) for (const f of b.fields) if (!out.has(f.key)) out.set(f.key, { key: `x.${f.key}`, label: f.label, type: f.type === 'select' ? 'text' : f.type, width: 150, off: true, group: `Riêng của ${b.name}` });
  return [...out.values()];
}
/** Các cột hồ sơ tài sản gắn thêm vào một bảng khác có thiết bị, tên `a.<cột>`, lúc đầu ẩn. `skip` là những cột bảng đó đã có sẵn. */
export function attachedColumns(base: ColumnDef[], all: ColumnDef[], skip: string[]): ColumnDef[] {
  const taken = new Set(base.map((c) => c.label)), no = new Set(skip);
  return all.filter((c) => !no.has(c.key)).map(({ sum: _, ...c }) => ({ ...c, key: `a.${c.key}`, off: true, label: taken.has(c.label) ? `${c.label} (hồ sơ)` : c.label, group: `Hồ sơ: ${(c.group ?? '').replace(/^./u, (x) => x.toLowerCase())}` }));
}
