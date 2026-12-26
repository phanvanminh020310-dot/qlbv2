import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BarChart3, ChevronDown, Download, FileSpreadsheet, FileUp, Plus, Printer } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useMemo, useState } from 'react';
import { AssetPage, AssetQuery, GridValues, type AssetDetail, type AssetItem, type VoucherKind } from '@qlbs/contracts';
import { ASSET_COLUMNS, MONEY_COLUMNS, ownColumns, today } from '@qlbs/rules';
import { Grid, type Preset } from '../../components/grid/grid.tsx';
import { Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Dock, Failed, Loading, PageHeader, SearchBox, Segment, Toast, box, buttonClass, cx, menuBox, menuRow } from '../../components/ui.tsx';
import { api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { assetsQuery, condition, count, optionsQuery, params, short } from '../../lib/asset.ts';
import { dmy } from '../../lib/labels.ts';
import { can } from '../../lib/nav.ts';
import { AssetForm } from './form.tsx';
import { ImportSheet } from './import.tsx';
import { AssetPanel } from './panel.tsx';
import { LabelSheet, StatusTag, VoucherMenu } from './parts.tsx';
import { VoucherForm, type Chosen } from './voucher-form.tsx';

const LIMIT = 2000, chosen = (a: AssetItem): Chosen => ({ ...a });
/** Các bộ cột dựng sẵn cho từng việc. */
const PRESETS: Preset[] = [
  { label: 'Thường dùng', cols: ASSET_COLUMNS.filter((c) => !c.off).map((c) => c.key) }, { label: 'Cấu hình máy', cols: ['code', 'name', 'specs', 'hostname', 'model', 'serial', 'x.ram', 'x.drive', 'x.monitor', 'x.os', 'x.ipAddress', 'unit', 'place'] },
  { label: 'Giá trị', cols: ['code', 'name', 'unit', 'usedOn', 'fund', 'cost', 'rate', 'worn', 'left', 'wornYear'] }, { label: 'Nguồn gốc', cols: ['code', 'name', 'serial', 'maker', 'madeIn', 'madeYear', 'gotOn', 'usedOn', 'supplier', 'fund', 'papers'] }];
export function AssetsPage() {
  const search = useSearch({ from: '/khung/tai-san' }), go = useNavigate({ from: '/tai-san' }), me = useSuspenseQuery(meQuery).data!, { mo, ...query } = search, list = useQuery(assetsQuery(query)), opt = useQuery(optionsQuery), units = useQuery(unitsQuery), d = list.data, o = opt.data, edit = can(me, 'asset.edit');
  const [text, setText] = useState(search.q), [picked, setPicked] = useState<Map<number, AssetItem>>(new Map()), [toast, setToast] = useState<{ message: string; print?: number[] } | null>(null);
  const [form, setForm] = useState<{ asset?: AssetDetail; copy?: boolean } | null>(null), [voucher, setVoucher] = useState<{ kind: VoucherKind; list: Chosen[] } | null>(null), [label, setLabel] = useState<number[] | null>(null), [importing, setImporting] = useState(false);
  const set = (v: Partial<AssetQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  /** Máy quét gõ mã rồi tự nhấn Enter: đúng một tài sản thì mở luôn hồ sơ. */
  const find = useMutation({ mutationFn: (code: string) => api(null, `/assets/find?code=${encodeURIComponent(code)}`) as Promise<{ id: number }>, onSuccess: (r) => { setText(''); void go({ search: { ...query, q: '', page: 1, mo: r.id }, replace: true }); } });
  const every = useMutation({ mutationFn: async () => { const m = new Map<number, AssetItem>(); for (let page = 1; m.size < LIMIT; page++) { const r = await api(AssetPage, `/assets?${params({ ...query, page, pageSize: 200 })}`); r.items.forEach((x) => m.set(x.id, x)); if (page * 200 >= r.total) break; } return m; }, onSuccess: setPicked });
  const toggle = (l: AssetItem[], on: boolean) => setPicked((m) => { const n = new Map(m); for (const x of l) if (on) n.set(x.id, x); else n.delete(x.id); return n; });
  const page = d?.items ?? [], allOn = page.length > 0 && page.every((x) => picked.has(x.id)), money = d?.cost !== null && d !== undefined, one = page.find((x) => x.id === mo), sel = [...picked.values()], where = [...new Set(sel.map((x) => x.unit))], narrowed = !!(search.q || search.bookId || search.groupId || search.unitId !== undefined || search.condition || search.placeId || search.modelId || search.status || search.show !== 'ACTIVE');
  const seesMoney = can(me, 'asset.edit') || can(me, 'asset.approve') || can(me, 'asset.finance'), defs = useMemo(() => [...ASSET_COLUMNS, ...ownColumns((o?.books ?? []).map((b) => ({ name: b.shortName || b.name, fields: b.fields })))].filter((c) => seesMoney || !MONEY_COLUMNS.includes(c.key)), [o, seesMoney]);
  const note = d && [`${count(d.total)} tài sản`, money && d.cost ? `nguyên giá ${short(d.cost)}, còn lại ${short(d.left ?? 0)}` : ''].filter(Boolean).join(', ');
  return <>
    <PageHeader title="Tài sản" note={note}>
      <DropdownMenu.Root><DropdownMenu.Trigger className={buttonClass()}>Bảng tính, báo cáo<ChevronDown size={16} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
        <DropdownMenu.Item asChild className={menuRow}><a href={`/api/assets/export?${params(query)}`}><Download size={17} aria-hidden />Tải đủ thông tin để sửa và nhập lại</a></DropdownMenu.Item>{edit && <DropdownMenu.Item className={menuRow} onSelect={() => setImporting(true)}><FileUp size={17} aria-hidden />Nhập, cập nhật từ Excel…</DropdownMenu.Item>}
        <DropdownMenu.Item asChild className={menuRow}><Link to="/tai-san/bao-cao"><BarChart3 size={17} aria-hidden />Báo cáo tài sản</Link></DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
      {edit && <Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />Thêm tài sản</Button>}
    </PageHeader>
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <form className="col-span-2 lg:w-80" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !find.isPending) find.mutate(text.trim()); }}><SearchBox className="w-full" value={text} onChange={(e) => { setText(e.target.value); if (find.error) find.reset(); }} aria-label="Tìm hoặc quét tem" placeholder="Tên, mã, số máy, cấu hình; quét tem" enterKeyHint="search" /></form>
        <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-60', !(search.unitId !== undefined) && 'max-lg:hidden')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: e.target.value === '' ? undefined : Number(e.target.value), placeId: undefined })}><option value="">Mọi khoa, phòng</option><option value={0}>Trong kho</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        {(o?.books.length ?? 0) > 1 && <Select aria-label="Sổ" className={cx(box, 'min-w-0 lg:max-w-52', !search.bookId && 'max-lg:hidden')} value={search.bookId ?? ''} onChange={(e) => set({ bookId: Number(e.target.value) || undefined, groupId: undefined, modelId: undefined })}><option value="">Mọi sổ</option>{o?.books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}
        <Select aria-label="Nhóm" className={cx(box, 'min-w-0 lg:max-w-52', (o?.books.length ?? 0) > 1 && 'max-lg:col-span-2', !search.groupId && 'max-lg:hidden')} value={search.groupId ?? ''} onChange={(e) => set({ groupId: Number(e.target.value) || undefined })}><option value="">Mọi nhóm</option>{o?.groups.filter((g) => !search.bookId || g.bookId === search.bookId).map((g) => <option key={g.id} value={g.id}>{'\u2003'.repeat(g.depth)}{g.name}</option>)}</Select>
        <Segment className="col-span-2 max-w-full lg:ml-auto" label="Nhóm hồ sơ" value={search.show} options={[{ id: 'ACTIVE', label: 'Đang theo dõi' }, { id: 'FLAW', label: 'Hồ sơ còn thiếu' }, { id: 'GONE', label: 'Đã thanh lý, mất' }]} onChange={(show) => set({ show, status: undefined })} />
      </div>
      {find.error && <p role="alert" className="text-gap">{find.error.message}</p>}
      {search.show === 'FLAW' && <p className="text-mo">Chưa có nguyên giá, chưa có ngày sử dụng, chưa rõ khoa đang dùng, hoặc vị trí thuộc khoa khác.</p>}
    </div>
    <Split title={one?.name ?? 'Hồ sơ tài sản'} note={one && <span className="font-hep">{one.code}</span>} onClose={() => open()} side={mo ? <AssetPanel key={mo} id={mo} canPrint={edit} onOpen={open} onEdit={(asset) => setForm({ asset })} onCopy={(asset) => setForm({ asset, copy: true })} onVoucher={(kind, a) => setVoucher({ kind, list: [{ ...a, unit: a.unit || 'Trong kho' }] })} onLabel={(id) => setLabel([id])} onDone={(message, gone) => { if (gone) open(); setToast({ message }); }} /> : null}>
      {list.error && !d ? <div className="khoi"><Failed error={list.error} retry={() => void list.refetch()} /></div> : !d || !o ? <div className="khoi"><Loading label="Đang tải tài sản" /></div> : <Grid name="tai-san" label="Danh sách tài sản" defs={defs} rows={page} id={(a) => a.id} state={{ filter: search.filter, order: search.order }} onState={(s) => set({ filter: s.filter, order: s.order })} ask={(col, find) => api(GridValues, `/assets/values?${params({ ...query, col, find })}`)}
        busy={list.isPlaceholderData} openId={mo} onOpen={(a) => open(a.id)} picked={picked as Map<never, AssetItem>} onPick={edit ? toggle : undefined} presets={PRESETS} totals={{ quantity: d.quantity, cost: d.cost, worn: d.worn, left: d.left }} narrowed={narrowed} onWiden={() => { setText(''); void go({ search: { ...AssetQuery.parse({}), order: search.order, pageSize: search.pageSize }, replace: true }); }}
        pager={{ page: d.page, pageSize: d.pageSize, total: d.total, onPage: (p) => set({ page: p }), onSize: (pageSize) => set({ pageSize }) }} empty={<p>Chưa có tài sản nào. Thêm từng chiếc, hoặc nhập cả danh sách từ Excel.</p>}
        tools={(cols) => <a href={`/api/assets/export?${params({ ...query, cols: cols.map((c) => c.key).join() })}`} title="Tải Excel đúng các cột đang hiện và phần đang lọc" className={cx(buttonClass(), 'max-sm:w-11 max-sm:px-0 lg:min-h-8')}><FileSpreadsheet size={17} aria-hidden /><span className="max-sm:sr-only">Tải Excel</span></a>}
        draw={{ code: (a) => <span className="font-hep whitespace-nowrap">{a.code}</span>, name: (a) => <span className="line-clamp-2 font-semibold">{a.name}</span>, hostname: (a) => <span className="font-hep">{a.hostname}</span>, serial: (a) => <span className="font-hep break-all">{a.serial}</span>, status: (a) => a.status === 'USED' ? 'Đang dùng' : <StatusTag s={a.status} />, condition: (a) => condition(a.condition), cost: (a) => a.cost ? count(a.cost) : <span className="text-mo">Chưa có</span>, unit: (a) => a.unitId ? a.unit : <span className="text-mo">{a.unit}</span>, dueOn: (a) => a.dueOn && <span className={cx(a.dueOn < today() && 'font-semibold text-gap')}>{dmy(a.dueOn)}</span> }}
        card={(a) => <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{a.name}{a.hostname && <span className="font-normal text-mo"> {a.hostname}</span>}</span>{a.specs && <span className="line-clamp-2">{a.specs}</span>}<span className="block truncate text-mo">{[a.unit, a.place].filter(Boolean).join(', ')}</span><span className="block font-hep text-sm text-mo">{a.code}</span></span><StatusTag s={a.status} /></span>} />}
    </Split>
    {sel.length > 0 && <Dock title={`Đang chọn ${count(sel.length)} tài sản`} note={where.length > 3 ? `Ở ${where.length} khoa, phòng` : where.join(', ')} onClose={() => setPicked(new Map())}>
      {d && allOn && sel.length < d.total && sel.length < LIMIT && <Button kind="dock" busy={every.isPending} onClick={() => every.mutate()}>Chọn cả {count(Math.min(d.total, LIMIT))}</Button>}
      <Button kind="dock" onClick={() => setLabel(sel.map((x) => x.id))}><Printer size={17} aria-hidden />In tem</Button>{o && <VoucherMenu kind="dock" align="end" list={sel} books={o.books} onPick={(kind) => setVoucher({ kind, list: sel.map(chosen) })} />}</Dock>}
    {form && <AssetForm key={form.asset ? `${form.asset.id}${form.copy}` : 'moi'} {...form} bookId={search.bookId} onClose={() => setForm(null)} onSaved={async (r) => { const isNew = !form.asset || form.copy; setForm(null); setToast({ message: r.message, print: isNew ? r.ids : undefined }); if (isNew && r.id) open(r.id); await refresh('asset'); }} />}
    {voucher && <VoucherForm kind={voucher.kind} chosen={voucher.list} onClose={() => setVoucher(null)} onSaved={async (r) => { setVoucher(null); setPicked(new Map()); setToast({ message: r.message }); await refresh('asset', 'notices'); }} />}
    {label && <LabelSheet ids={label} onClose={() => setLabel(null)} />}{importing && o && <ImportSheet books={o.books} bookId={search.bookId} onClose={() => setImporting(false)} onDone={async (message) => { setImporting(false); setToast({ message }); await refresh('asset'); }} />}
    {toast && <Toast action={toast.print ? 'In tem' : undefined} onAction={() => { setLabel(toast.print!); setToast(null); }} onClose={() => setToast(null)}>{toast.message}</Toast>}
  </>;
}
