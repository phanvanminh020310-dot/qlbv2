import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BarChart3, ChevronDown, Download, FileUp, Plus, Printer, SlidersHorizontal } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useState } from 'react';
import { AssetPage, AssetQuery, type AssetDetail, type AssetItem, type VoucherKind } from '@qlbs/contracts';
import { CONDITIONS, STATUSES, today } from '@qlbs/rules';
import { Split } from '../../components/side.tsx';
import { Button, Dock, Failed, Loading, PageHeader, Pager, SearchBox, Segment, Tag, Toast, box, buttonClass, cx, menuBox, menuRow, table } from '../../components/ui.tsx';
import { api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { assetsQuery, count, optionsQuery, params, short, vnd } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { AssetForm } from './form.tsx';
import { ImportSheet } from './import.tsx';
import { AssetPanel } from './panel.tsx';
import { LabelSheet, StatusTag, VoucherMenu } from './parts.tsx';
import { VoucherForm, type Chosen } from './voucher-form.tsx';

const LIMIT = 2000, chosen = (a: AssetItem): Chosen => ({ ...a, unit: a.unit || 'Trong kho' });
export function AssetsPage() {
  const search = useSearch({ from: '/khung/tai-san' }), go = useNavigate({ from: '/tai-san' }), me = useSuspenseQuery(meQuery).data!, { mo, ...query } = search, list = useQuery(assetsQuery(query)), opt = useQuery(optionsQuery), units = useQuery(unitsQuery), d = list.data, o = opt.data, edit = can(me, 'asset.edit');
  const [text, setText] = useState(search.q), [picked, setPicked] = useState<Map<number, AssetItem>>(new Map()), [toast, setToast] = useState<{ message: string; print?: number[] } | null>(null), [more, setMore] = useState(false);
  const [form, setForm] = useState<{ asset?: AssetDetail; copy?: boolean } | null>(null), [voucher, setVoucher] = useState<{ kind: VoucherKind; list: Chosen[] } | null>(null), [label, setLabel] = useState<number[] | null>(null), [importing, setImporting] = useState(false);
  const set = (v: Partial<AssetQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  /** Máy quét gõ mã rồi tự nhấn Enter: đúng một tài sản thì mở luôn hồ sơ. */
  const find = useMutation({ mutationFn: (code: string) => api(null, `/assets/find?code=${encodeURIComponent(code)}`) as Promise<{ id: number }>, onSuccess: (r) => { setText(''); void go({ search: { ...query, q: '', page: 1, mo: r.id }, replace: true }); } });
  const every = useMutation({ mutationFn: async () => { const m = new Map<number, AssetItem>(); for (let page = 1; m.size < LIMIT; page++) { const r = await api(AssetPage, `/assets?${params({ ...query, page, pageSize: 200 })}`); r.items.forEach((x) => m.set(x.id, x)); if (page * 200 >= r.total) break; } return m; }, onSuccess: setPicked });
  const toggle = (l: AssetItem[], on: boolean) => setPicked((m) => { const n = new Map(m); for (const x of l) if (on) n.set(x.id, x); else n.delete(x.id); return n; });
  const page = d?.items ?? [], allOn = page.length > 0 && page.every((x) => picked.has(x.id)), money = d?.cost !== null && d !== undefined, one = page.find((x) => x.id === mo), sel = [...picked.values()], where = [...new Set(sel.map((x) => x.unit || 'Trong kho'))], filters = [search.bookId, search.groupId, search.condition, search.placeId, search.modelId, search.status].filter(Boolean).length;
  const places = o?.places.filter((p) => search.unitId === undefined || (search.unitId === 0 ? p.unitId === null : p.unitId === search.unitId));
  const note = d && [`${count(d.total)} tài sản`, money && d.cost ? `nguyên giá ${short(d.cost)}, còn lại ${short(d.left ?? 0)}` : ''].filter(Boolean).join(', ');
  return <>
    <PageHeader title="Tài sản" note={note}>
      <DropdownMenu.Root><DropdownMenu.Trigger className={buttonClass()}>Bảng tính, báo cáo<ChevronDown size={16} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
        <DropdownMenu.Item asChild className={menuRow}><a href={`/api/assets/export?${params(query)}`}><Download size={17} aria-hidden />Tải danh sách đang lọc (Excel)</a></DropdownMenu.Item>{edit && <DropdownMenu.Item className={menuRow} onSelect={() => setImporting(true)}><FileUp size={17} aria-hidden />Nhập, cập nhật từ Excel…</DropdownMenu.Item>}
        <DropdownMenu.Item asChild className={menuRow}><Link to="/tai-san/bao-cao"><BarChart3 size={17} aria-hidden />Báo cáo tài sản</Link></DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
      {edit && <Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />Thêm tài sản</Button>}
    </PageHeader>
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 lg:flex lg:flex-wrap">
        <form className="col-span-2 lg:w-80" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !find.isPending) find.mutate(text.trim()); }}><SearchBox className="w-full" value={text} onChange={(e) => { setText(e.target.value); if (find.error) find.reset(); }} aria-label="Tìm hoặc quét tem" placeholder="Tên, mã, số máy; quét tem để mở" enterKeyHint="search" /></form>
        <select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-60')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: e.target.value === '' ? undefined : Number(e.target.value), placeId: undefined })}><option value="">Mọi khoa, phòng</option><option value={0}>Trong kho</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <Button aria-expanded={more} onClick={() => setMore(!more)} className={cx(filters > 0 && 'border-chinh text-chinh-chu')}><SlidersHorizontal size={16} aria-hidden />Lọc{filters > 0 && ` (${filters})`}</Button>
        <Segment className="col-span-2 max-w-full lg:ml-auto" label="Nhóm hồ sơ" value={search.show} options={[{ id: 'ACTIVE', label: 'Đang theo dõi' }, { id: 'FLAW', label: 'Hồ sơ còn thiếu' }, { id: 'GONE', label: 'Đã thanh lý, mất' }]} onChange={(show) => set({ show, status: undefined })} />
      </div>
      {more && <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        {(o?.books.length ?? 0) > 1 && <select aria-label="Sổ" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.bookId ?? ''} onChange={(e) => set({ bookId: Number(e.target.value) || undefined, groupId: undefined, modelId: undefined })}><option value="">Mọi sổ</option>{o?.books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        <select aria-label="Nhóm" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.groupId ?? ''} onChange={(e) => set({ groupId: Number(e.target.value) || undefined })}><option value="">Mọi nhóm</option>{o?.groups.filter((g) => !search.bookId || g.bookId === search.bookId).map((g) => <option key={g.id} value={g.id}>{'\u2003'.repeat(g.depth)}{g.name}</option>)}</select>
        {search.unitId !== undefined && <select aria-label="Vị trí" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.placeId ?? ''} onChange={(e) => set({ placeId: Number(e.target.value) || undefined })}><option value="">Mọi vị trí</option>{places?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <select aria-label="Trạng thái" className={cx(box, 'min-w-0')} value={search.status ?? ''} onChange={(e) => set({ status: (e.target.value || undefined) as AssetQuery['status'], show: 'ACTIVE' })}><option value="">Mọi trạng thái</option>{Object.entries(STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="Tình trạng" className={cx(box, 'min-w-0')} value={search.condition ?? ''} onChange={(e) => set({ condition: (e.target.value || undefined) as AssetQuery['condition'] })}><option value="">Mọi tình trạng</option>{Object.entries(CONDITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="Mẫu máy" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.modelId ?? ''} onChange={(e) => set({ modelId: Number(e.target.value) || undefined })}><option value="">Mọi mẫu máy</option>{o?.models.filter((m) => !search.bookId || m.bookId === search.bookId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select aria-label="Sắp xếp" className={cx(box, 'min-w-0')} value={search.sort} onChange={(e) => set({ sort: e.target.value as AssetQuery['sort'] })}><option value="PLACE">Xếp theo khoa, vị trí</option><option value="CODE">Xếp theo mã</option><option value="NAME">Xếp theo tên</option><option value="NEW">Mới thêm trước</option><option value="COST">Giá trị lớn trước</option></select>
        {filters > 0 && <Button kind="quiet" onClick={() => set({ bookId: undefined, groupId: undefined, condition: undefined, placeId: undefined, modelId: undefined, status: undefined })}>Bỏ lọc</Button>}
      </div>}
      {find.error && <p role="alert" className="text-gap">{find.error.message}</p>}
      {search.show === 'FLAW' && <p className="text-mo">Chưa có nguyên giá, chưa có ngày sử dụng, chưa rõ khoa đang dùng, hoặc vị trí thuộc khoa khác.</p>}
    </div>
    <Split title={one?.name ?? 'Hồ sơ tài sản'} note={one && <span className="font-hep">{one.code}</span>} onClose={() => open()} side={mo ? <AssetPanel key={mo} id={mo} canPrint={edit} onOpen={open} onEdit={(asset) => setForm({ asset })} onCopy={(asset) => setForm({ asset, copy: true })} onVoucher={(kind, a) => setVoucher({ kind, list: [{ ...a, unit: a.unit || 'Trong kho' }] })} onLabel={(id) => setLabel([id])} onDone={(message, gone) => { if (gone) open(); setToast({ message }); }} /> : null}>
      <div className={cx('khoi', list.isPlaceholderData && 'opacity-60')} aria-busy={list.isFetching}>
        {list.isPending ? <Loading label="Đang tải tài sản" /> : list.error ? <Failed error={list.error} retry={() => void list.refetch()} /> : !page.length ? <div className="flex flex-col items-start gap-3 p-6"><p>{search.q || filters || search.unitId !== undefined || search.show !== 'ACTIVE' ? 'Không có tài sản nào khớp. Hãy đổi từ khoá hoặc bộ lọc.' : 'Chưa có tài sản nào. Thêm từng chiếc, hoặc nhập cả danh sách từ Excel.'}</p></div> : <>
          <ul className="@3xl:hidden">{page.map((a) => <li key={a.id} className={cx('flex items-stretch border-b border-vien last:border-0', mo === a.id && 'bg-chinh-nhat')}>
            {edit && <label className="grid w-12 shrink-0 cursor-pointer place-items-center"><input type="checkbox" aria-label={`Chọn ${a.code}`} className="size-5 accent-chinh" checked={picked.has(a.id)} onChange={(e) => toggle([a], e.target.checked)} /></label>}
            <button type="button" onClick={() => open(a.id)} className={cx('flex min-h-13 min-w-0 flex-1 items-center justify-between gap-3 py-2.5 pr-3.5 text-left', !edit && 'pl-3.5')}><span className="min-w-0"><span className="block truncate font-semibold">{a.name}{a.hostname && <span className="font-normal text-mo"> {a.hostname}</span>}</span><span className="block truncate text-mo">{[a.unit || (a.status === 'STORED' ? 'Trong kho' : ''), a.place].filter(Boolean).join(', ')}</span><span className="block font-hep text-sm text-mo">{a.code}</span></span><StatusTag s={a.status} /></button></li>)}</ul>
          <table className={cx(table, 'hidden @3xl:table')}>
            <thead><tr>{edit && <th scope="col" className="w-10 pr-0!"><input type="checkbox" aria-label="Chọn cả trang" className="size-[1.125rem] accent-chinh align-middle" checked={allOn} onChange={(e) => toggle(page, e.target.checked)} /></th>}<th scope="col">Mã</th><th scope="col">Tài sản</th><th scope="col">Khoa, vị trí</th><th scope="col" className="hidden @6xl:table-cell">Người giữ</th>{money && <th scope="col" className="hidden text-right! @4xl:table-cell">Nguyên giá</th>}{money && <th scope="col" className="hidden text-right! @5xl:table-cell">Còn lại</th>}<th scope="col"><span className="sr-only">Trạng thái</span></th></tr></thead>
            <tbody>{page.map((a) => <tr key={a.id} onClick={() => open(a.id)} className={cx('cursor-pointer', mo === a.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}>
              {edit && <td className="pr-0!" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${a.code}`} className="size-[1.125rem] accent-chinh align-middle" checked={picked.has(a.id)} onChange={(e) => toggle([a], e.target.checked)} /></td>}
              <td className="font-hep whitespace-nowrap">{a.code}</td><td><button type="button" className="text-left font-semibold">{a.name}</button>{(a.hostname || (a.model && a.model !== a.name)) && <span className="ml-2 text-mo">{[a.hostname, a.model !== a.name && a.model].filter(Boolean).join(', ')}</span>}</td><td>{a.unit || <span className="text-mo">{a.status === 'STORED' ? 'Trong kho' : 'Chưa giao'}</span>}{a.place && <span className="text-mo">, {a.place}</span>}</td><td className="hidden @6xl:table-cell">{a.holder}</td>
              {money && <td className="hidden text-right whitespace-nowrap @4xl:table-cell">{a.cost ? vnd(a.cost) : <span className="text-mo">Chưa có</span>}</td>}{money && <td className="hidden text-right whitespace-nowrap @5xl:table-cell">{a.cost ? vnd(a.left ?? 0) : ''}</td>}
              <td className="text-right"><span className="inline-flex gap-1.5">{a.dueOn && a.dueOn < today() && <Tag tone="canh">Quá hạn</Tag>}<StatusTag s={a.status} /></span></td></tr>)}</tbody>
          </table>
          <Pager page={d!.page} pages={Math.ceil(d!.total / d!.pageSize)} onPage={(p) => set({ page: p })} />
        </>}
      </div>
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
