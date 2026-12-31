/** Các mẩu dùng chung của PT/TT: ô tiền, ô chọn kỹ thuật, bảng tiền chia, bảng tỷ lệ. */
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { PtttServiceName } from '@qlbs/contracts';
import { ALLOWANCE_ROWS, EXTRA_BASIS, EXTRA_INTO, HOSPITAL, PTTT_ROLES, PTTT_SPLITS, PTTT_STATES, extraOf, hospitalPercent, isHospital, sectionName, splitTotal, withHospital, type ExtraBasis, type ExtraInto, type PtttConfig, type PtttExtra, type PtttState } from '@qlbs/rules';
import { Button, Field, Tag, box, cx, when } from '../../components/ui.tsx';
import { Select } from '../../components/select.tsx';
import { count } from '../../lib/asset.ts';
import { serviceNamesQuery, serviceOnQuery } from '../../lib/pttt.ts';

const TONE = { NHAP: 'mo', HOAN_TAT: 'canh', DA_DUYET: 'tot', DA_CHOT: 'mo' } as const;
export const CaseTag = ({ s, returned }: { s: PtttState; returned?: string }) => (s === 'NHAP' && returned ? <Tag tone="gap">Bị trả lại</Tag> : <Tag tone={TONE[s]}>{PTTT_STATES[s]}</Tag>);
/** Số liệu khoa nhập từ Excel không có bước nháp: nhập là chờ duyệt. */
export const SheetTag = ({ s }: { s: PtttState }) => (s === 'NHAP' ? <Tag tone="gap">Bị trả lại</Tag> : <Tag tone={TONE[s]}>{s === 'HOAN_TAT' ? 'Chờ duyệt' : PTTT_STATES[s]}</Tag>);
export const options = <T extends string>(o: Record<T, string>) => Object.entries(o).map(([id, label]) => ({ id: id as T, label: label as string }));
/** Không ghi giờ thì chỉ hiện ngày. */
export const onDay = (x: { startAt: string; timed: boolean }) => (x.timed ? when(x.startAt) : new Date(x.startAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }));
/** Dấu * đỏ ở ô bắt buộc. */
export const Must = ({ children }: { children: ReactNode }) => <div className="[&_:is(label,p.font-medium)]:after:ml-1 [&_:is(label,p.font-medium)]:after:font-semibold [&_:is(label,p.font-medium)]:after:text-gap [&_:is(label,p.font-medium)]:after:content-['*'] [&_li_*]:after:content-none!">{children}</div>;
export const dong = (n: number) => `${count(n)} đ`;
const digits = (raw: string) => { const s = raw.replace(/\D/g, '').slice(0, 13); return s ? Number(s) : null; };
/** Ô tiền đồng nguyên; để trống khác với số 0. */
export const Dong = ({ value, onChange, ...p }: { label: string; value: number | null; onChange: (n: number | null) => void; error?: string; hint?: string; placeholder?: string }) => <Field inputMode="numeric" autoComplete="off" {...p} value={value === null ? '' : count(value)} onChange={(e) => onChange(digits(e.target.value))} />;

/** Gõ mã hoặc tên dịch vụ; danh mục có hàng nghìn mục nên máy chủ tìm. */
export function ServicePick({ value, day, error, onPick }: { value: number | null; day: string; error?: string; onPick: (x: PtttServiceName | null) => void }) {
  const id = useId(), [q, setQ] = useState(''), [word, setWord] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef<HTMLUListElement>(null), one = useQuery(serviceOnQuery(value, day)), { data, isFetching } = useQuery({ ...serviceNamesQuery(word, day), enabled: open }), list = data ?? [], now = Math.min(at, list.length - 1);
  useEffect(() => { const t = setTimeout(() => setWord(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const pick = (x: PtttServiceName | undefined) => { if (!x) return; onPick(x); setQ(''); setAt(0); setOpen(false); }, move = (d: number) => { const n = Math.max(0, Math.min(list.length - 1, now + d)); setAt(n); box.current?.children[n]?.scrollIntoView({ block: 'nearest' }); };
  if (value) return <div><p className="mb-1.5 font-medium">Dịch vụ</p><div className={cx('flex min-h-11 items-center gap-2 rounded-md border pl-3 lg:min-h-9', error ? 'border-gap' : 'border-vien-o')}><span className="min-w-0 flex-1 py-1.5">{one.data ? <><span className="font-hep font-semibold">{one.data.code}</span> {one.data.name}</> : 'Đang tải dịch vụ'}</span><button type="button" aria-label="Chọn dịch vụ khác" onClick={() => onPick(null)} className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={17} aria-hidden /></button></div>{error && <p className="mt-1.5 text-sm text-gap">{error}</p>}</div>;
  return <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id} className="mb-1.5 block font-medium">Dịch vụ</label>
    <input id={id} role="combobox" autoComplete="off" aria-expanded={open} aria-controls={`${id}-l`} aria-activedescendant={open && list[now] ? `${id}-${list[now].id}` : undefined} aria-invalid={!!error} value={q} placeholder="Gõ mã hoặc tên dịch vụ" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
      onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); if (open) move(1); else setOpen(true); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter') { e.preventDefault(); if (open && word === q.trim() && !isFetching) pick(list[now]); } else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } }} className={cx('h-11 w-full rounded-md border bg-mat px-3 lg:h-9', error ? 'border-gap' : 'border-vien-o')} />
    {error && <p className="mt-1.5 text-sm text-gap">{error}</p>}
    {open && <ul ref={box} id={`${id}-l`} role="listbox" aria-label="Dịch vụ" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-md border border-vien bg-mat p-1 shadow-xl">
      {list.map((x, n) => <li key={x.id} id={`${id}-${x.id}`} role="option" aria-selected={n === now} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)} onMouseMove={() => setAt(n)} className={cx('min-h-11 cursor-pointer rounded px-2.5 py-1.5 lg:min-h-8', n === now && 'bg-chim')}><span className="font-hep font-semibold">{x.code}</span> {x.name}<span className="block text-sm text-mo">{[x.groupName, x.request ? `giá yêu cầu ${dong(x.request)}` : x.hospital ? `viện phí ${dong(x.hospital)}` : 'chưa có giá'].filter(Boolean).join(', ')}</span></li>)}
      {!list.length && <li className="px-2.5 py-3 text-mo">{data ? 'Không có dịch vụ nào khớp' : 'Đang tìm dịch vụ'}</li>}
    </ul>}
  </div>;
}

export interface MoneyRow { name: string; note?: string; percent: number | null; amount: number }
const pct = (n: number | null) => (n === null ? '' : `${n.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}%`);
/** Bảng tiền chia: ai, bao nhiêu phần trăm, bao nhiêu tiền; từng nhóm có dòng cộng. */
export function MoneyTable({ groups, total }: { groups: { title: string; rows: MoneyRow[] }[]; total?: string }) {
  const all = groups.flatMap((g) => g.rows), sum = (l: MoneyRow[]) => l.reduce((n, x) => n + x.amount, 0), per = (l: MoneyRow[]) => (l.length && l.every((x) => x.percent !== null) ? l.reduce((n, x) => n + x.percent!, 0) : null), cell = 'py-1.5 pl-3 text-right whitespace-nowrap tabular-nums', named = per(all), rest = total && named !== null ? Math.round((100 - named) * 1e4) / 1e4 : 0;
  return <table className="w-full text-left"><tbody>{groups.filter((g) => g.rows.length).map((g) => [
    <tr key={g.title} className="border-b border-vien-o"><th scope="rowgroup" className="py-1.5 font-semibold">{g.title}</th><td className={cx(cell, 'text-mo')}>{pct(per(g.rows))}</td><td className={cx(cell, 'font-semibold')}>{dong(sum(g.rows))}</td></tr>,
    ...g.rows.map((x, i) => <tr key={`${g.title}${i}`} className="border-b border-vien"><td className="py-1.5">{x.name}{x.note !== undefined && <span className={cx('block', x.note ? 'text-mo' : 'text-canh')}>{x.note || 'Chưa chọn người'}</span>}</td><td className={cx(cell, 'align-top text-mo')}>{pct(x.percent)}</td><td className={cx(cell, 'align-top')}>{dong(x.amount)}</td></tr>)])}
    {total && <tr><th scope="row" className="py-2 font-semibold">{total}</th><td className={cell}>{pct(per(all))}</td><td className={cx(cell, 'font-semibold')}>{dong(sum(all))}</td></tr>}{rest > 0 && <tr><td colSpan={3} className="text-canh">Còn {pct(rest)} chưa ghi vào đâu. Điền thêm ở trang Tỷ lệ chia.</td></tr>}</tbody></table>;
}

const HEADS = ['Trọn gói', 'Theo yêu cầu', 'Quỹ khoa'], num = (n: number) => (Number.isFinite(n) ? n.toLocaleString('vi-VN', { maximumFractionDigits: 4 }) : ''), cellBox = 'h-9 w-full min-w-16 rounded-md border border-vien-o bg-mat px-2 text-right tabular-nums';
export const NumCell = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => <input type="number" step="any" min={0} inputMode="decimal" aria-label={label} className={cellBox} value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.valueAsNumber)} />;
/** Tỷ lệ của sáu cách chia. Có `onChange` thì sửa được từng ô. */
export function RatioTable({ c, onChange }: { c: PtttConfig; onChange?: (c: PtttConfig) => void }) {
  const put = (s: number, part: 'people' | 'funds', i: number, n: number) => { const next = structuredClone(c); PTTT_SPLITS[s]![part](next)[i] = n; onChange!(next); }, td = 'border-b border-vien px-1.5 py-1 text-right tabular-nums', th = 'sticky left-0 z-[1] border-b border-vien bg-mat py-1 pr-3 text-left font-normal min-w-36';
  const row = (name: string, part: 'people' | 'funds', i: number) => <tr key={name}><th scope="row" className={th}>{name}</th>{PTTT_SPLITS.map((s, k) => { const v = s[part](c)[i]; return <td key={s.name} className={td}>{v === undefined ? <span className="text-mo">–</span> : onChange ? <NumCell label={`${s.name}: ${name}`} value={v} onChange={(n) => put(k, part, i, n)} /> : num(v)}</td>; })}</tr>;
  return <div className="overflow-x-auto [contain:inline-size]"><table className="w-full border-separate border-spacing-0"><thead className="text-sm text-mo"><tr><td className={th} />{HEADS.map((h) => <th key={h} colSpan={2} className="border-b border-vien px-1.5 py-1 text-center font-medium whitespace-nowrap">{h}</th>)}</tr><tr><th scope="col" className={cx(th, 'font-medium')}>Phần trăm</th>{PTTT_SPLITS.map((s, i) => <th key={s.name} scope="col" className={cx(td, 'font-medium whitespace-nowrap')}>{i % 2 ? '2 khoa' : '1 khoa'}</th>)}</tr></thead>
    <tbody>{PTTT_ROLES.map((r, i) => row(r, 'people', i))}{row('Quỹ khoa chính', 'funds', 0)}{row('Quỹ khoa phối hợp', 'funds', 1)}
      <tr className="bg-chinh-nhat"><th scope="row" className={cx(th, 'bg-chinh-nhat font-medium')}>{HOSPITAL}</th>{([['goi', 2, 'Trọn gói'], ['yeuCau', 4, 'Theo yêu cầu']] as const).map(([k, span, name]) => <td key={k} colSpan={span} className={cx(td, 'text-center! font-medium')}>{onChange ? <span className="mx-auto block w-24"><NumCell label={`${name}: ${HOSPITAL}`} value={hospitalPercent(c, k)} onChange={(n) => onChange(withHospital(c, k, n))} /></span> : num(hospitalPercent(c, k))}</td>)}</tr>
      <tr><th scope="row" className={th}>Các ban, phòng</th>{([['goi', 2], ['yeuCau', 4]] as const).map(([k, span]) => <td key={k} colSpan={span} className={cx(td, 'text-center! text-mo')}>{num(c.outer[k].filter((x) => !isHospital(x.name)).reduce((n, x) => n + x.percent, 0))}</td>)}</tr>
      <tr className="font-semibold"><th scope="row" className={cx(th, 'font-semibold')}>Cộng</th>{PTTT_SPLITS.map((s) => { const n = splitTotal(c, s), ok = Math.abs(n - 100) < 0.0001; return <td key={s.name} className={cx(td, ok ? 'text-tot' : 'text-gap')}>{num(n) || '?'}%</td>; })}</tr></tbody></table></div>;
}
const KINDS = ['Đặc biệt', 'Loại 1', 'Loại 2', 'Loại 3'];
/** `klass` là loại của phiếu đang lập, để làm nổi cột đang dùng. */
export function AllowanceTable({ a, klass = '', onChange }: { a: PtttConfig['allowance']; klass?: string; onChange?: (a: PtttConfig['allowance']) => void }) {
  const td = 'border-b border-vien px-1.5 py-1 text-right tabular-nums', mine = ['DB', '1', '2', '3'].indexOf(klass.slice(1));
  return <div className="overflow-x-auto [contain:inline-size]"><table className="w-full border-separate border-spacing-0"><thead className="text-sm text-mo"><tr><th scope="col" className="border-b border-vien py-1 text-left font-medium">Đồng một người một ca</th>{KINDS.map((k, i) => <th key={k} scope="col" className={cx(td, 'font-medium whitespace-nowrap', i === mine && 'bg-chinh-nhat')}>{k}</th>)}</tr></thead><tbody>{ALLOWANCE_ROWS.map(([k, name]) => <tr key={k}><th scope="row" className="border-b border-vien py-1 pr-3 text-left font-normal whitespace-nowrap">{name}</th>{KINDS.map((x, i) => <td key={x} className={cx(td, i === mine && 'bg-chinh-nhat font-semibold')}>{onChange ? <input inputMode="numeric" aria-label={`${name}, ${x}`} className={cx(cellBox, 'min-w-24')} value={count(a[k][i]!)} onChange={(e) => onChange({ ...a, [k]: a[k].map((n, j) => (j === i ? digits(e.target.value) ?? 0 : n)) })} /> : count(a[k][i]!)}</td>)}</tr>)}</tbody></table></div>;
}
/** Bộ tỷ lệ đang dùng để tính, kèm nhắc khi chưa có văn bản chính thức. */
export const RuleNote = ({ r }: { r: { name: string; basis: string; official: boolean } }) => <div className={cx('rounded-md px-3.5 py-2.5', r.official ? 'bg-chim' : 'bg-canh-nhat')}><p>Tính theo bộ <span className="font-semibold">{r.name}</span></p>{r.basis && <p className="text-mo">{r.basis}</p>}{!r.official && <p className="text-canh">Bộ này là bản tham khảo, chưa có văn bản chính thức.</p>}</div>;

export const rateText = (x: Pick<PtttExtra, 'rate' | 'basis'>) => (x.basis === 'DONG' ? `${count(x.rate)} ${EXTRA_BASIS.DONG}` : `${num(x.rate)}${EXTRA_BASIS[x.basis]}`);
/** Các dòng gom theo mục rồi theo nội dung, giữ thứ tự đã ghi. */
const grouped = (l: PtttExtra[]) => { const m = new Map<string, { section: string; name: string; rows: { x: PtttExtra; i: number }[] }>(); l.forEach((x, i) => { const k = `${x.section}|${x.name}`, g = m.get(k) ?? { section: x.section, name: x.name, rows: [] }; g.rows.push({ x, i }); m.set(k, g); }); return [...m.values()]; };
/** Tiền giường, bồi dưỡng dịch vụ kỹ thuật, các khoản khác: mục, nội dung, khoa hoặc đối tượng, tỷ lệ. */
export function ExtraTable({ c }: { c: PtttConfig }) {
  const td = 'border-b border-vien px-2 py-1.5 align-top';
  return <div className="overflow-x-auto [contain:inline-size]"><table className="w-full border-separate border-spacing-0 text-left"><thead className="text-sm text-mo"><tr>{['Mục', 'Nội dung', 'Khoa, đối tượng', 'Tỷ lệ', 'Tiền vào'].map((h) => <th key={h} scope="col" className={cx(td, 'font-medium whitespace-nowrap')}>{h}</th>)}</tr></thead><tbody>{grouped(extraOf(c)).map((g) => <Fragment key={g.section + g.name}>{g.rows.map(({ x, i }, n) => <tr key={i}>{n === 0 && <><td rowSpan={g.rows.length} className={cx(td, 'font-semibold whitespace-nowrap')}>{sectionName(g.section)}</td><td rowSpan={g.rows.length} className={cx(td, 'min-w-48')}>{g.name}</td></>}<td className={cx(td, 'min-w-40')}>{x.to}</td><td className={cx(td, 'whitespace-nowrap tabular-nums')}>{!x.rate ? <span className="text-canh">Chưa điền</span> : x.basis === 'CHUA_RO' ? <>{num(x.rate)}% <span className="text-canh">chưa rõ tính trên gì</span></> : rateText(x)}</td><td className={cx(td, 'whitespace-nowrap', x.into === 'VIEN' && 'font-medium')}>{EXTRA_INTO[x.into]}</td></tr>)}</Fragment>)}</tbody></table></div>;
}
/** Sửa các dòng trên: mỗi nội dung một khối, thêm bớt được dòng nhận và cả nội dung. */
export function ExtraEdit({ c, onChange }: { c: PtttConfig; onChange: (c: PtttConfig) => void }) {
  const l = extraOf(c), set = (extra: PtttExtra[]) => onChange({ ...c, extra }), field = cx(box, 'w-full min-w-0');
  // Khoá theo vị trí đầu tiên để đang gõ tên mục, nội dung thì con trỏ không nhảy.
  return <div className="flex flex-col gap-3">{grouped(l).map((g) => { const at = new Set(g.rows.map((r) => r.i)), all = (p: Partial<PtttExtra>) => set(l.map((x, i) => (at.has(i) ? { ...x, ...p } : x))), last = Math.max(...at), name = g.name || 'nội dung mới', basis = g.rows[0]!.x.basis; return <div key={g.rows[0]!.i} className="rounded-md border border-vien p-3">
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[5.5rem_minmax(0,1fr)_16rem]"><label className="text-sm text-mo">Mục<input className={cx(field, 'mt-1 block text-base text-chu')} value={g.section} maxLength={20} onChange={(e) => all({ section: e.target.value })} /></label><label className="text-sm text-mo">Nội dung<input className={cx(field, 'mt-1 block text-base text-chu')} value={g.name} maxLength={300} onChange={(e) => all({ name: e.target.value })} /></label><label className="text-sm text-mo max-sm:col-span-2">Tỷ lệ tính trên<Select aria-label={`${name}: tỷ lệ tính trên`} className={cx(field, 'mt-1 text-base text-chu')} value={basis} onChange={(e) => all({ basis: e.target.value as ExtraBasis })}>{options(EXTRA_BASIS).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></label></div>
    <ul className="mt-2.5 flex flex-col gap-1.5">{g.rows.map(({ x, i }) => { const one = (p: Partial<PtttExtra>) => set(l.map((y, j) => (j === i ? { ...y, ...p } : y))); return <li key={i} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_7rem_16rem_auto]"><input aria-label={`${name}: khoa, đối tượng`} placeholder="Khoa, đối tượng" className={field} value={x.to} maxLength={200} onChange={(e) => one({ to: e.target.value })} /><NumCell label={`${name}: tỷ lệ của ${x.to || 'dòng mới'}`} value={x.rate} onChange={(rate) => one({ rate })} /><span className="max-sm:order-last max-sm:col-span-3"><Select aria-label={`${name}: tiền của ${x.to || 'dòng mới'} vào đâu`} className={field} value={x.into} onChange={(e) => one({ into: e.target.value as ExtraInto })}>{options(EXTRA_INTO).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></span><button type="button" aria-label={`Bỏ ${x.to || 'dòng này'}`} onClick={() => set(l.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={16} aria-hidden /></button></li>; })}</ul>
    <Button kind="quiet" className="mt-1.5" onClick={() => set([...l.slice(0, last + 1), { section: g.section, name: g.name, to: '', rate: 0, basis, into: 'BAN' }, ...l.slice(last + 1)])}><Plus size={16} aria-hidden />Thêm nơi nhận</Button></div>; })}
    <Button className="self-start" onClick={() => set([...l, { section: '', name: '', to: '', rate: 0, basis: 'LOI_NHUAN', into: 'KHOA' }])}><Plus size={16} aria-hidden />Thêm nội dung</Button></div>;
}
