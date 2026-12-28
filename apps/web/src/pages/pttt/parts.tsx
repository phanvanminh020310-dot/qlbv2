/** Các mẩu dùng chung của PT/TT: ô tiền, ô chọn kỹ thuật, bảng tiền chia, bảng tỷ lệ. */
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { PtttServiceName } from '@qlbs/contracts';
import { ALLOWANCE_ROWS, PTTT_ROLES, PTTT_SPLITS, PTTT_STATES, splitTotal, type PtttConfig, type PtttState } from '@qlbs/rules';
import { Field, Tag, cx } from '../../components/ui.tsx';
import { count } from '../../lib/asset.ts';
import { serviceNamesQuery, serviceOnQuery } from '../../lib/pttt.ts';

const TONE = { NHAP: 'mo', HOAN_TAT: 'canh', DA_DUYET: 'tot', DA_CHOT: 'mo' } as const;
export const CaseTag = ({ s, returned }: { s: PtttState; returned?: string }) => (s === 'NHAP' && returned ? <Tag tone="gap">Bị trả lại</Tag> : <Tag tone={TONE[s]}>{PTTT_STATES[s]}</Tag>);
/** Số liệu khoa nhập từ Excel không có bước nháp: nhập là chờ duyệt. */
export const SheetTag = ({ s }: { s: PtttState }) => (s === 'NHAP' ? <Tag tone="gap">Bị trả lại</Tag> : <Tag tone={TONE[s]}>{s === 'HOAN_TAT' ? 'Chờ duyệt' : PTTT_STATES[s]}</Tag>);
export const dong = (n: number) => `${count(n)} đ`;
const digits = (raw: string) => { const s = raw.replace(/\D/g, '').slice(0, 13); return s ? Number(s) : null; };
/** Ô tiền đồng nguyên; để trống khác với số 0. */
export const Dong = ({ value, onChange, ...p }: { label: string; value: number | null; onChange: (n: number | null) => void; error?: string; hint?: string; placeholder?: string }) => <Field inputMode="numeric" autoComplete="off" {...p} value={value === null ? '' : count(value)} onChange={(e) => onChange(digits(e.target.value))} />;

/** Gõ mã hoặc tên kỹ thuật; danh mục có hàng nghìn mục nên máy chủ tìm. */
export function ServicePick({ value, day, error, onPick }: { value: number | null; day: string; error?: string; onPick: (x: PtttServiceName | null) => void }) {
  const id = useId(), [q, setQ] = useState(''), [word, setWord] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef<HTMLUListElement>(null), one = useQuery(serviceOnQuery(value, day)), { data, isFetching } = useQuery({ ...serviceNamesQuery(word, day), enabled: open }), list = data ?? [], now = Math.min(at, list.length - 1);
  useEffect(() => { const t = setTimeout(() => setWord(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const pick = (x: PtttServiceName | undefined) => { if (!x) return; onPick(x); setQ(''); setAt(0); setOpen(false); }, move = (d: number) => { const n = Math.max(0, Math.min(list.length - 1, now + d)); setAt(n); box.current?.children[n]?.scrollIntoView({ block: 'nearest' }); };
  if (value) return <div><p className="mb-1.5 font-medium">Kỹ thuật</p><div className={cx('flex min-h-11 items-center gap-2 rounded-md border pl-3 lg:min-h-9', error ? 'border-gap' : 'border-vien-o')}><span className="min-w-0 flex-1 py-1.5">{one.data ? <><span className="font-hep font-semibold">{one.data.code}</span> {one.data.name}</> : 'Đang tải kỹ thuật'}</span><button type="button" aria-label="Chọn kỹ thuật khác" onClick={() => onPick(null)} className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={17} aria-hidden /></button></div>{error && <p className="mt-1.5 text-sm text-gap">{error}</p>}</div>;
  return <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id} className="mb-1.5 block font-medium">Kỹ thuật</label>
    <input id={id} role="combobox" autoComplete="off" aria-expanded={open} aria-controls={`${id}-l`} aria-activedescendant={open && list[now] ? `${id}-${list[now].id}` : undefined} aria-invalid={!!error} value={q} placeholder="Gõ mã hoặc tên kỹ thuật" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
      onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); if (open) move(1); else setOpen(true); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter') { e.preventDefault(); if (open && word === q.trim() && !isFetching) pick(list[now]); } else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } }} className={cx('h-11 w-full rounded-md border bg-mat px-3 lg:h-9', error ? 'border-gap' : 'border-vien-o')} />
    {error && <p className="mt-1.5 text-sm text-gap">{error}</p>}
    {open && <ul ref={box} id={`${id}-l`} role="listbox" aria-label="Kỹ thuật" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-md border border-vien bg-mat p-1 shadow-xl">
      {list.map((x, n) => <li key={x.id} id={`${id}-${x.id}`} role="option" aria-selected={n === now} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)} onMouseMove={() => setAt(n)} className={cx('min-h-11 cursor-pointer rounded px-2.5 py-1.5 lg:min-h-8', n === now && 'bg-chim')}><span className="font-hep font-semibold">{x.code}</span> {x.name}<span className="block text-sm text-mo">{[x.groupName, x.request ? `giá yêu cầu ${dong(x.request)}` : 'chưa có giá yêu cầu'].filter(Boolean).join(', ')}</span></li>)}
      {!list.length && <li className="px-2.5 py-3 text-mo">{data ? 'Không có kỹ thuật nào khớp' : 'Đang tìm kỹ thuật'}</li>}
    </ul>}
  </div>;
}

export interface MoneyRow { name: string; note?: string; percent: number | null; amount: number }
const pct = (n: number | null) => (n === null ? '' : `${n.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}%`);
/** Bảng tiền chia: ai, bao nhiêu phần trăm, bao nhiêu tiền; từng nhóm có dòng cộng. */
export function MoneyTable({ groups, total }: { groups: { title: string; rows: MoneyRow[] }[]; total?: string }) {
  const all = groups.flatMap((g) => g.rows), sum = (l: MoneyRow[]) => l.reduce((n, x) => n + x.amount, 0), per = (l: MoneyRow[]) => (l.length && l.every((x) => x.percent !== null) ? l.reduce((n, x) => n + x.percent!, 0) : null), cell = 'py-1.5 pl-3 text-right whitespace-nowrap tabular-nums';
  return <table className="w-full text-left"><tbody>{groups.filter((g) => g.rows.length).map((g) => [
    <tr key={g.title} className="border-b border-vien-o"><th scope="rowgroup" className="py-1.5 font-semibold">{g.title}</th><td className={cx(cell, 'text-mo')}>{pct(per(g.rows))}</td><td className={cx(cell, 'font-semibold')}>{dong(sum(g.rows))}</td></tr>,
    ...g.rows.map((x, i) => <tr key={`${g.title}${i}`} className="border-b border-vien"><td className="py-1.5">{x.name}{x.note !== undefined && <span className={cx('block', x.note ? 'text-mo' : 'text-canh')}>{x.note || 'Chưa chọn người'}</span>}</td><td className={cx(cell, 'align-top text-mo')}>{pct(x.percent)}</td><td className={cx(cell, 'align-top')}>{dong(x.amount)}</td></tr>)])}
    {total && <tr><th scope="row" className="py-2 font-semibold">{total}</th><td className={cell}>{pct(per(all))}</td><td className={cx(cell, 'font-semibold')}>{dong(sum(all))}</td></tr>}</tbody></table>;
}

const HEADS = ['Trọn gói', 'Theo yêu cầu', 'Chuyển quỹ khoa'], num = (n: number) => (Number.isFinite(n) ? n.toLocaleString('vi-VN', { maximumFractionDigits: 4 }) : ''), cellBox = 'h-9 w-full min-w-16 rounded-md border border-vien-o bg-mat px-2 text-right tabular-nums';
export const NumCell = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => <input type="number" step="any" min={0} inputMode="decimal" aria-label={label} className={cellBox} value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} />;
/** Tỷ lệ của sáu cách chia. Có `onChange` thì sửa được từng ô. */
export function RatioTable({ c, onChange }: { c: PtttConfig; onChange?: (c: PtttConfig) => void }) {
  const put = (s: number, part: 'people' | 'funds', i: number, n: number) => { const next = structuredClone(c); PTTT_SPLITS[s]![part](next)[i] = n; onChange!(next); }, td = 'border-b border-vien px-1.5 py-1 text-right tabular-nums', th = 'sticky left-0 z-[1] border-b border-vien bg-mat py-1 pr-3 text-left font-normal min-w-36';
  const row = (name: string, part: 'people' | 'funds', i: number) => <tr key={name}><th scope="row" className={th}>{name}</th>{PTTT_SPLITS.map((s, k) => { const v = s[part](c)[i]; return <td key={s.name} className={td}>{v === undefined ? <span className="text-mo">–</span> : onChange ? <NumCell label={`${s.name}: ${name}`} value={v} onChange={(n) => put(k, part, i, n)} /> : num(v)}</td>; })}</tr>;
  return <div className="overflow-x-auto [contain:inline-size]"><table className="w-full border-separate border-spacing-0"><thead className="text-sm text-mo"><tr><td className={th} />{HEADS.map((h) => <th key={h} colSpan={2} className="border-b border-vien px-1.5 py-1 text-center font-medium whitespace-nowrap">{h}</th>)}</tr><tr><th scope="col" className={cx(th, 'font-medium')}>Phần trăm</th>{PTTT_SPLITS.map((s, i) => <th key={s.name} scope="col" className={cx(td, 'font-medium whitespace-nowrap')}>{i % 2 ? '2 khoa' : '1 khoa'}</th>)}</tr></thead>
    <tbody>{PTTT_ROLES.map((r, i) => row(r, 'people', i))}{row('Quỹ khoa chính', 'funds', 0)}{row('Quỹ khoa phối hợp', 'funds', 1)}
      <tr><th scope="row" className={th}>Ngoài khối điều trị</th>{PTTT_SPLITS.map((s) => <td key={s.name} className={cx(td, 'text-mo')}>{num(c.outer[s.outer].reduce((n, x) => n + x.percent, 0))}</td>)}</tr>
      <tr className="font-semibold"><th scope="row" className={cx(th, 'font-semibold')}>Cộng</th>{PTTT_SPLITS.map((s) => { const n = splitTotal(c, s), ok = Math.abs(n - 100) < 0.0001; return <td key={s.name} className={cx(td, ok ? 'text-tot' : 'text-gap')}>{num(n) || '?'}%</td>; })}</tr></tbody></table></div>;
}
const KINDS = ['Đặc biệt', 'Loại 1', 'Loại 2', 'Loại 3'];
export function AllowanceTable({ a, onChange }: { a: PtttConfig['allowance']; onChange?: (a: PtttConfig['allowance']) => void }) {
  const td = 'border-b border-vien px-1.5 py-1 text-right tabular-nums';
  return <div className="overflow-x-auto [contain:inline-size]"><table className="w-full border-separate border-spacing-0"><thead className="text-sm text-mo"><tr><th scope="col" className="border-b border-vien py-1 text-left font-medium">Đồng một người một ca</th>{KINDS.map((k) => <th key={k} scope="col" className={cx(td, 'font-medium whitespace-nowrap')}>{k}</th>)}</tr></thead><tbody>{ALLOWANCE_ROWS.map(([k, name]) => <tr key={k}><th scope="row" className="border-b border-vien py-1 pr-3 text-left font-normal whitespace-nowrap">{name}</th>{KINDS.map((x, i) => <td key={x} className={td}>{onChange ? <input inputMode="numeric" aria-label={`${name}, ${x}`} className={cx(cellBox, 'min-w-24')} value={count(a[k][i]!)} onChange={(e) => onChange({ ...a, [k]: a[k].map((n, j) => (j === i ? digits(e.target.value) ?? 0 : n)) })} /> : count(a[k][i]!)}</td>)}</tr>)}</tbody></table></div>;
}
/** Bộ tỷ lệ đang dùng để tính, kèm nhắc khi chưa có văn bản chính thức. */
export const RuleNote = ({ r }: { r: { name: string; basis: string; official: boolean } }) => <div className={cx('rounded-md px-3.5 py-2.5', r.official ? 'bg-chim' : 'bg-canh-nhat')}><p>Tính theo bộ <span className="font-semibold">{r.name}</span></p>{r.basis && <p className="text-mo">{r.basis}</p>}{!r.official && <p className="text-canh">Bộ này là bản tham khảo, chưa có văn bản chính thức.</p>}</div>;
