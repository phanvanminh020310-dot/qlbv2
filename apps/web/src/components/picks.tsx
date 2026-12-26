import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { UnitItem } from '@qlbs/contracts';
import { namesQuery } from '../lib/asset.ts';
import { PersonPick } from './person-pick.tsx';
import { Field } from './ui.tsx';

export const NumField = ({ value, onChange, ...p }: { label: string; value: number | null; onChange: (n: number) => void; error?: string; hint?: string; min?: number; max?: number; step?: string; disabled?: boolean }) => <Field type="number" inputMode="decimal" {...p} value={value === null || Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} />;
export const DayField = ({ value, onChange, ...p }: { label: string; value: string | null; onChange: (d: string | null) => void; error?: string; hint?: string; max?: string; disabled?: boolean }) => <Field type="date" {...p} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />;
export const UnitOptions = ({ units, keep }: { units: UnitItem[] | undefined; keep?: number | null }) => <>{units?.filter((u) => u.active || u.id === keep).map((u) => <option key={u.id} value={u.id}>{'\u2003'.repeat(u.depth)}{u.name}</option>)}</>;
/** Chọn một người theo tên; chọn rồi thì hiện tên kèm nút bỏ. */
export function HolderPick({ label, value, name, onChange, unitId, error, placeholder = 'Gõ tên, để trống nếu chưa giao riêng ai' }: { label: string; placeholder?: string; value: number | null; name?: string; onChange: (id: number | null) => void; unitId?: number | null; error?: string }) {
  const { data } = useQuery(namesQuery), one = data?.find((x) => x.id === value);
  if (value) return <div><p className="mb-1.5 font-medium">{label}</p><div className="flex h-11 items-center gap-2 rounded-md border lg:h-9 border-vien-o pl-3"><span className="min-w-0 flex-1 truncate">{one?.name ?? name ?? 'Đang tải tên'}{one?.unit && <span className="text-mo">, {one.unit}</span>}</span><button type="button" aria-label={`Bỏ ${one?.name ?? 'người này'}`} onClick={() => onChange(null)} className="grid size-11 place-items-center rounded-md hover:bg-chim"><X size={17} aria-hidden /></button></div></div>;
  const list = [...(data ?? [])].sort((a, b) => Number(b.unitId === unitId) - Number(a.unitId === unitId));
  return <PersonPick label={label} error={error} items={list.map((x) => ({ id: x.id, name: x.name, note: [x.profession, x.unit].filter(Boolean).join(', ') }))} onPick={onChange} placeholder={placeholder} />;
}
/** Chọn nhiều mục theo tên: mục đã chọn nằm thành hàng phía dưới ô gõ. */
export function ManyPick({ label, items, value, onChange, empty, hint, error }: { label: string; items: { id: number; name: string; note?: ReactNode }[]; value: number[]; onChange: (ids: number[]) => void; empty: string; hint?: string; error?: string }) {
  const name = new Map(items.map((i) => [i.id, i.name]));
  return <div><PersonPick label={label} items={items.filter((i) => !value.includes(i.id))} onPick={(id) => onChange([...value, id])} placeholder={value.length ? 'Thêm nữa' : empty} error={error} />{hint && <p className="mt-1.5 text-sm text-mo">{hint}</p>}
    {value.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{value.map((id) => <li key={id} className="flex items-center rounded-md bg-chim pl-2.5"><span>{name.get(id) ?? 'Mục đã ngừng dùng'}</span><button type="button" aria-label={`Bỏ ${name.get(id) ?? ''}`} onClick={() => onChange(value.filter((x) => x !== id))} className="grid size-11 place-items-center rounded-md hover:text-gap lg:size-8"><X size={15} aria-hidden /></button></li>)}</ul>}</div>;
}
