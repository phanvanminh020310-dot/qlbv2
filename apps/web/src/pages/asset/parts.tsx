import { useQuery } from '@tanstack/react-query';
import { ChevronDown, FilePlus2, X } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useId, useState, type ReactNode } from 'react';
import type { AssetOptions, UnitItem, VoucherKind } from '@qlbs/contracts';
import { VOUCHERS, type AssetStatus } from '@qlbs/rules';
import { PersonPick } from '../../components/person-pick.tsx';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Field, Segment, Tag, buttonClass, cx, menuBox, menuRow } from '../../components/ui.tsx';
import { STATUS_TONE, VOUCHER_KINDS, kindsFor, namesQuery, status, vnd } from '../../lib/asset.ts';

export const StatusTag = ({ s, all }: { s: AssetStatus; /** Nêu cả trạng thái bình thường. */ all?: boolean }) => s === 'USED' && !all ? null : <Tag tone={STATUS_TONE[s]}>{status(s)}</Tag>;

/** Ô tiền: gõ số, tự tách hàng nghìn. */
export function MoneyField({ label, value, onChange, error, hint, disabled, bare }: { label: string; value: number; onChange: (n: number) => void; error?: string; hint?: string; disabled?: boolean; /** Trong bảng thì nhãn chỉ dành cho máy đọc. */ bare?: boolean }) {
  const [t, setT] = useState<string | null>(null), id = useId(), shown = t ?? (value ? vnd(value) : '');
  const type = (raw: string) => { const [a = '', b] = raw.replace(/[^\d,]/g, '').split(','), n = Number(`${a || 0}.${(b ?? '').slice(0, 2) || 0}`); setT(a || b !== undefined ? `${a ? Number(a).toLocaleString('vi-VN') : '0'}${b === undefined ? '' : `,${b.slice(0, 2)}`}` : ''); onChange(n); };
  return <div><label htmlFor={id} className={bare ? 'sr-only' : 'mb-1.5 block font-medium'}>{label}</label><div className={cx('flex items-center gap-2 rounded-md border bg-mat px-3', bare ? 'h-11 lg:h-9' : 'h-11', error ? 'border-gap' : 'border-vien-o', disabled && 'opacity-60')}><input id={id} inputMode="decimal" disabled={disabled} aria-invalid={!!error} value={shown} onChange={(e) => type(e.target.value)} onBlur={() => setT(null)} className="min-w-0 flex-1 bg-transparent text-right outline-none" /><span className="text-mo">đ</span></div>{(error || hint) && <p className={cx('mt-1.5 text-sm', error ? 'text-gap' : 'text-mo')}>{error ?? hint}</p>}</div>;
}
export const NumField = ({ value, onChange, ...p }: { label: string; value: number | null; onChange: (n: number) => void; error?: string; hint?: string; min?: number; max?: number; step?: string; disabled?: boolean }) => <Field type="number" inputMode="decimal" {...p} value={value === null || Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} />;
export const DayField = ({ value, onChange, ...p }: { label: string; value: string | null; onChange: (d: string | null) => void; error?: string; hint?: string; max?: string; disabled?: boolean }) => <Field type="date" {...p} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />;

export const UnitOptions = ({ units, keep }: { units: UnitItem[] | undefined; keep?: number | null }) => <>{units?.filter((u) => u.active || u.id === keep).map((u) => <option key={u.id} value={u.id}>{'\u2003'.repeat(u.depth)}{u.name}</option>)}</>;
/** Phòng của khoa đang chọn; chưa chọn khoa thì chỉ các nơi chung như kho. */
export const PlaceOptions = ({ places, unitId, keep }: { places: AssetOptions['places'] | undefined; unitId: number | null; keep?: number | null }) => <>{places?.filter((p) => p.id === keep || p.unitId === null || p.unitId === unitId).map((p) => <option key={p.id} value={p.id}>{p.name}{p.unitId === null ? ' (dùng chung)' : ''}</option>)}</>;

/** Chọn một người theo tên; chọn rồi thì hiện tên kèm nút bỏ. */
export function HolderPick({ label, value, name, onChange, unitId, error }: { label: string; value: number | null; name?: string; onChange: (id: number | null) => void; unitId?: number | null; error?: string }) {
  const { data } = useQuery(namesQuery), one = data?.find((x) => x.id === value);
  if (value) return <div><p className="mb-1.5 font-medium">{label}</p><div className="flex h-11 items-center gap-2 rounded-md border border-vien-o pl-3"><span className="min-w-0 flex-1 truncate">{one?.name ?? name ?? 'Đang tải tên'}{one?.unit && <span className="text-mo">, {one.unit}</span>}</span><button type="button" aria-label={`Bỏ ${one?.name ?? 'người này'}`} onClick={() => onChange(null)} className="grid size-11 place-items-center rounded-md hover:bg-chim"><X size={17} aria-hidden /></button></div></div>;
  const list = [...(data ?? [])].sort((a, b) => Number(b.unitId === unitId) - Number(a.unitId === unitId));
  return <PersonPick label={label} error={error} items={list.map((x) => ({ id: x.id, name: x.name, note: [x.profession, x.unit].filter(Boolean).join(', ') }))} onPick={onChange} placeholder="Gõ tên, để trống nếu chưa giao riêng ai" />;
}
/** Nút lập chứng từ: chỉ bật loại hợp với tình trạng của mọi tài sản đang chọn. */
export function VoucherMenu({ list, books, onPick, children, className, kind = 'plain', align = 'start' }: { list: { status: AssetStatus; bookId: number }[]; books: AssetOptions['books']; onPick: (k: VoucherKind) => void; children?: ReactNode; className?: string; kind?: 'plain' | 'primary' | 'dock'; align?: 'start' | 'end' }) {
  const ok = new Set(kindsFor(list, books));
  return <DropdownMenu.Root><DropdownMenu.Trigger className={buttonClass(kind, className)}>{children ?? <><FilePlus2 size={17} aria-hidden />Lập chứng từ</>}<ChevronDown size={16} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align={align} sideOffset={6} collisionPadding={8} className={cx(menuBox, 'max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto')}>
    {VOUCHER_KINDS.filter((k) => k !== 'RECEIVE' || !list.length || ok.has(k)).map((k) => <DropdownMenu.Item key={k} disabled={!ok.has(k)} className={cx(menuRow, 'justify-between gap-6')} onSelect={() => onPick(k)}><span>{VOUCHERS[k].label}</span><span className="text-sm text-mo">{VOUCHERS[k].hint}</span></DropdownMenu.Item>)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}

const SIZES = [{ id: '50x30', w: 50, h: 30, label: '50 × 30 mm' }, { id: '40x25', w: 40, h: 25, label: '40 × 25 mm' }, { id: '70x37', w: 70, h: 37, label: '70 × 37 mm' }, { id: '0', w: 0, h: 0, label: 'Tự nhập' }];
interface LabelPref { layout: 'ROLL' | 'A4'; size: string; width: number; height: number }
const saved = (): LabelPref => { try { return { layout: 'ROLL', size: '50x30', width: 50, height: 30, ...JSON.parse(localStorage.getItem('co-tem') ?? '{}') as Partial<LabelPref> }; } catch { return { layout: 'ROLL', size: '50x30', width: 50, height: 30 }; } };
/** In tem QR. Nhớ khổ tem đã dùng trên máy này. */
export function LabelSheet({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const [p, setP] = useState(saved), [copies, setCopies] = useState(1), [skip, setSkip] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const print = async () => {
    // Mở thẻ trước khi chờ máy chủ, nếu không trình duyệt chặn cửa sổ mới.
    const tab = window.open('', '_blank'); setBusy(true); setErr('');
    try {
      const r = await fetch('/api/assets/labels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, copies, layout: p.layout, width: p.width, height: p.height, skip: p.layout === 'A4' ? skip : 0 }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? 'Chưa in được tem. Hãy thử lại.');
      const url = URL.createObjectURL(await r.blob()); if (tab) tab.location.href = url; else location.href = url; setTimeout(() => URL.revokeObjectURL(url), 120_000); localStorage.setItem('co-tem', JSON.stringify(p)); onClose();
    } catch (e) { tab?.close(); setErr(e instanceof TypeError ? 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.' : (e as Error).message); } finally { setBusy(false); }
  };
  return <Sheet title="In tem tài sản" note={`${ids.length.toLocaleString('vi-VN')} tài sản, ${(ids.length * copies).toLocaleString('vi-VN')} tem`} open onClose={onClose} foot={<div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{err && <Alert>{err}</Alert>}<div className="flex justify-end gap-2"><Button onClick={onClose}>Đóng</Button><Button kind="primary" busy={busy} disabled={!(p.width >= 20 && p.height >= 15 && copies >= 1)} onClick={() => void print()}>Mở bản in</Button></div></div>}>
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      <div><p className="mb-1.5 font-medium">Loại giấy</p><Segment label="Loại giấy" value={p.layout} onChange={(layout) => setP({ ...p, layout })} options={[{ id: 'ROLL', label: 'Cuộn tem, mỗi tem một trang' }, { id: 'A4', label: 'Giấy decal A4' }]} /></div>
      <div><p className="mb-1.5 font-medium">Khổ tem</p><Segment label="Khổ tem" value={p.size} onChange={(size) => { const s = SIZES.find((x) => x.id === size)!; setP({ ...p, size, ...(s.w ? { width: s.w, height: s.h } : {}) }); }} options={SIZES.map((s) => ({ id: s.id, label: s.label }))} /></div>
      {p.size === '0' && <div className="grid grid-cols-2 gap-4"><NumField label="Rộng (mm)" min={20} max={120} value={p.width} onChange={(width) => setP({ ...p, width })} /><NumField label="Cao (mm)" min={15} max={90} value={p.height} onChange={(height) => setP({ ...p, height })} /></div>}
      <div className="grid grid-cols-2 gap-4"><NumField label="Số bản mỗi tài sản" min={1} max={10} value={copies} onChange={setCopies} />{p.layout === 'A4' && <NumField label="Bỏ qua số ô đã dùng" min={0} max={200} value={skip} onChange={setSkip} hint="Để dùng tiếp tờ decal in dở" />}</div>
      <p className="text-mo">Tem gồm mã QR, mã tài sản, tên, khoa, tên máy và số máy. Mã QR không đổi khi chuyển khoa nên không cần in lại.</p>
    </div></Sheet>;
}
/** Chọn nhiều mục theo tên: mục đã chọn nằm thành hàng phía dưới ô gõ. */
export function ManyPick({ label, items, value, onChange, empty, hint, error }: { label: string; items: { id: number; name: string; note?: ReactNode }[]; value: number[]; onChange: (ids: number[]) => void; empty: string; hint?: string; error?: string }) {
  const name = new Map(items.map((i) => [i.id, i.name]));
  return <div><PersonPick label={label} items={items.filter((i) => !value.includes(i.id))} onPick={(id) => onChange([...value, id])} placeholder={value.length ? 'Thêm nữa' : empty} error={error} />{hint && <p className="mt-1.5 text-sm text-mo">{hint}</p>}
    {value.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{value.map((id) => <li key={id} className="flex items-center rounded-md bg-chim pl-2.5"><span>{name.get(id) ?? 'Mục đã ngừng dùng'}</span><button type="button" aria-label={`Bỏ ${name.get(id) ?? ''}`} onClick={() => onChange(value.filter((x) => x !== id))} className="grid size-11 place-items-center rounded-md hover:text-gap lg:size-8"><X size={15} aria-hidden /></button></li>)}</ul>}</div>;
}
