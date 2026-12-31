import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { FileUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PtttDropped, PtttQuery, type PtttDrop, type PtttItem } from '@qlbs/contracts';
import { PTTT_COLUMNS, PTTT_MODES } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Confirm, Dock, Loading, PageHeader, SearchBox, Segment, Toast, box, buttonClass, cx } from '../../components/ui.tsx';
import { api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { casesQuery, said } from '../../lib/pttt.ts';
import { ImportBook } from './book.tsx';
import { CasePanel } from './panel.tsx';
import { CaseTag, dong, onDay } from './parts.tsx';

const EVERY = { has: () => true };
/** Hỏi lại trước khi xoá nhiều phiếu: máy chủ đếm trước, người dùng thấy đúng số sẽ mất. */
function DropCases({ pick, onClose, onDone }: { pick: PtttDrop; onClose: () => void; onDone: (m: string) => void }) {
  const [keep, setKeep] = useState(true), look = useQuery({ queryKey: ['pttt', 'drop', pick], queryFn: () => api(PtttDropped, '/pttt/cases/delete', pick), staleTime: 0, gcTime: 0 }), d = look.data, n = d ? d.fresh + (keep ? 0 : d.touched) : 0;
  const send = useMutation({ mutationFn: () => api(PtttDropped, '/pttt/cases/delete', { ...pick, keep, count: n }), onSuccess: (r) => onDone(r.message), onError: () => void look.refetch() });
  return <Confirm open onOpenChange={(v) => { if (!v) onClose(); }} title={d ? (n ? `Xoá ${count(n)} phiếu nháp?` : d.touched ? 'Xoá phiếu khoa đã sửa hoặc tự lập?' : 'Không có phiếu nào để xoá') : 'Xoá nhiều phiếu'} action={n ? `Xoá ${count(n)} phiếu` : 'Đóng'} danger={n > 0} busy={send.isPending || look.isFetching} error={(send.error ?? look.error)?.message} onConfirm={() => (n ? send.mutate() : onClose())}
    text={d ? <div className="flex flex-col gap-2">{d.fresh > 0 && <p>{count(d.fresh)} phiếu nhập từ sổ, chưa ai sửa.</p>}{d.touched > 0 && <><p>{count(d.touched)} phiếu nháp khoa đã sửa hoặc tự lập.</p><label className="flex cursor-pointer items-center gap-2.5 py-1"><input type="checkbox" className="size-5 shrink-0 accent-chinh" checked={!keep} onChange={(e) => { send.reset(); setKeep(!e.target.checked); }} />Xoá cả {count(d.touched)} phiếu này</label></>}{d.locked > 0 && <p className="text-mo">{count(d.locked)} phiếu giữ nguyên vì đã hoàn tất, đã duyệt, đã chốt hoặc của khoa khác.</p>}{n > 0 && <p>Phiếu đã xoá không lấy lại được trên màn hình. Phiếu từ sổ thì nhập lại sổ được.</p>}</div> : <Loading label="Đang đếm phiếu" />} />;
}

export function PtttPage() {
  const search = useSearch({ from: '/khung/pttt' }), go = useNavigate({ from: '/pttt' }), me = useSuspenseQuery(meQuery).data!, edit = can(me, 'pttt.entry'), { mo, ...query } = search, list = useQuery(casesQuery(query)), units = useQuery(unitsQuery), d = list.data, one = d?.items.find((x) => x.id === mo), wide = me.access['pttt.view'] === 'ALL' || (me.access['pttt.view']?.length ?? 0) > 1;
  const [text, setText] = useState(search.q), [toast, setToast] = useState(said.text), [importing, setImporting] = useState(false), [picked, setPicked] = useState<Map<number, PtttItem>>(new Map()), [all, setAll] = useState(false), [drop, setDrop] = useState<PtttDrop | null>(null);
  const clear = () => { setPicked(new Map()); setAll(false); }, set = (v: Partial<PtttQuery>) => { clear(); void go({ search: { ...query, page: 1, ...v }, replace: true }); }, open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true }), done = async (m: string) => { clear(); setToast(m); await refresh('pttt', 'talk', 'notices'); };
  const { page: _p, pageSize: _s, order: _o, ...filter } = query, able = (d?.items ?? []).filter((x) => x.state === 'NHAP'), n = all ? d?.total ?? 0 : picked.size, full = !all && able.length > 0 && able.every((x) => picked.has(x.id)) && (d?.total ?? 0) > picked.size;
  const toggle = (l: PtttItem[], on: boolean) => { setAll(false); setPicked((m) => { const x = new Map(all ? able.map((y) => [y.id, y]) : m); for (const y of l) if (on) x.set(y.id, y); else x.delete(y.id); return x; }); };
  useEffect(() => { said.text = ''; }, []);
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  return <>
    <PageHeader title="Phiếu phẫu thuật, thủ thuật" note={d && `${count(d.total)} phiếu`}>{edit && <><Button onClick={() => setImporting(true)}><FileUp size={17} aria-hidden />Nhập sổ phẫu thuật</Button><Link to="/pttt/lap-phieu" search={search} className={buttonClass('primary')}><Plus size={17} aria-hidden />Lập phiếu</Link></>}</PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm phiếu" placeholder="Người bệnh, mã KCB, số phiếu, dịch vụ" />
      <input type="month" aria-label="Tháng thực hiện" className={cx(box, 'min-w-0', !wide && 'max-lg:col-span-2')} value={search.month ?? ''} onChange={(e) => set({ month: e.target.value || undefined })} />
      {wide && <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa</option><UnitOptions units={units.data} keep={search.unitId} /></Select>}
      <Segment className="col-span-2 max-w-full lg:ml-auto" label="Trạng thái" value={search.state ?? ''} options={[{ id: '', label: 'Tất cả' }, { id: 'NHAP', label: 'Nháp' }, { id: 'HOAN_TAT', label: 'Hoàn tất' }, { id: 'DA_DUYET', label: 'Đã duyệt' }, { id: 'DA_CHOT', label: 'Đã chốt' }]} onChange={(s) => set({ state: s || undefined })} /></div>
    <Split title={one ? `Phiếu ${one.kcb}` : 'Phiếu PT/TT'} note={one?.patient} onClose={() => open()} side={mo ? <CasePanel key={mo} id={mo} onEdit={(x) => void go({ to: '/pttt/$id/sua', params: { id: String(x.id) }, search })} onDone={(m, gone) => { if (gone) open(); void done(m); }} /> : null}>
      <ServerGrid name="pttt" label="Danh sách phiếu PT/TT" list={list} loading="Đang tải các phiếu" path="/pttt/cases" query={query} set={set} onPage={(p) => { setAll(false); void go({ search: { ...query, page: p }, replace: true }); }} picked={all ? EVERY : picked as Map<never, PtttItem>} onPick={edit ? toggle : undefined} canPick={(x) => x.state === 'NHAP'} defs={PTTT_COLUMNS} id={(x) => x.id} openId={mo} onOpen={(x) => open(x.id)} totals={d?.sums}
        narrowed={!!(search.q || search.month || search.unitId || search.state)} onWiden={() => { setText(''); clear(); void go({ search: { ...PtttQuery.parse({}), pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>{edit ? 'Chưa có phiếu nào. Bấm Lập phiếu để bắt đầu.' : 'Chưa có phiếu nào.'}</p>}
        draw={{ ref: (x) => <span className="font-hep">{x.ref}</span>, startAt: (x) => onDay(x), kcb: (x) => <span className="font-hep font-semibold">{x.kcb}</span>, patient: (x) => <span className="font-medium">{x.patient}</span>, serviceName: (x) => <span className="line-clamp-2">{x.serviceName}</span>, state: (x) => <CaseTag s={x.state} returned={x.returned} />, serviceCode: (x) => <span className="font-hep">{x.serviceCode}</span>, todo: (x) => <span className="text-canh">{x.todo.join(', ')}</span> }}
        card={(x) => <span className="block"><span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold">{x.patient}</span><span className="font-hep shrink-0 text-mo">{x.kcb}</span></span><span className="block truncate">{x.serviceName}</span><span className="block text-mo">{PTTT_MODES[x.mode]}, {onDay(x)}</span><span className="mt-0.5 flex items-center justify-between gap-3"><span className="tabular-nums">Cho người {dong(x.peopleTotal)}</span><CaseTag s={x.state} returned={x.returned} /></span></span>} />
    </Split>
    {n > 0 && <Dock title={`Đang chọn ${count(n)} phiếu`} note={full ? <button type="button" className="min-h-9 underline underline-offset-2" onClick={() => setAll(true)}>Chọn cả {count(d!.total)} phiếu đang lọc</button> : all ? 'Mọi phiếu khớp bộ lọc, kể cả ở trang khác' : 'Chỉ chọn được phiếu nháp'} onClose={clear}><Button kind="dock" onClick={() => setDrop(all ? { all: filter } : { ids: [...picked.keys()] })}><Trash2 size={17} aria-hidden />Xoá…</Button></Dock>}
    {drop && <DropCases pick={drop} onClose={() => setDrop(null)} onDone={(m) => { setDrop(null); open(); void done(m); }} />}{importing && <ImportBook me={me} onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); void done(m); }} />}{toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
