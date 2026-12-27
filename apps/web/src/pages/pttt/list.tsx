import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PtttQuery, type PtttDetail } from '@qlbs/contracts';
import { PTTT_COLUMNS, PTTT_MODES } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, PageHeader, SearchBox, Segment, Toast, box, cx, when } from '../../components/ui.tsx';
import { meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { casesQuery } from '../../lib/pttt.ts';
import { CaseForm } from './form.tsx';
import { CasePanel } from './panel.tsx';
import { CaseTag, dong } from './parts.tsx';

export function PtttPage() {
  const search = useSearch({ from: '/khung/pttt' }), go = useNavigate({ from: '/pttt' }), me = useSuspenseQuery(meQuery).data!, edit = can(me, 'pttt.entry'), { mo, ...query } = search, list = useQuery(casesQuery(query)), units = useQuery(unitsQuery), d = list.data, one = d?.items.find((x) => x.id === mo), wide = me.access['pttt.view'] === 'ALL' || (me.access['pttt.view']?.length ?? 0) > 1;
  const [text, setText] = useState(search.q), [form, setForm] = useState<{ d?: PtttDetail } | null>(null), [toast, setToast] = useState('');
  const set = (v: Partial<PtttQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true }), done = async (m: string) => { setToast(m); await refresh('pttt', 'talk', 'notices'); };
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  return <>
    <PageHeader title="Phiếu phẫu thuật, thủ thuật" note={d && `${count(d.total)} phiếu`}>{edit && <Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />Lập phiếu</Button>}</PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm phiếu" placeholder="Người bệnh, mã KCB, kỹ thuật" />
      <input type="month" aria-label="Tháng thực hiện" className={cx(box, 'min-w-0', !wide && 'max-lg:col-span-2')} value={search.month ?? ''} onChange={(e) => set({ month: e.target.value || undefined })} />
      {wide && <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa</option><UnitOptions units={units.data} keep={search.unitId} /></Select>}
      <Segment className="col-span-2 max-w-full lg:ml-auto" label="Trạng thái" value={search.state ?? ''} options={[{ id: '', label: 'Tất cả' }, { id: 'NHAP', label: 'Nháp' }, { id: 'HOAN_TAT', label: 'Hoàn tất' }]} onChange={(s) => set({ state: s || undefined })} /></div>
    <Split title={one ? `Phiếu ${one.kcb}` : 'Phiếu PT/TT'} note={one?.patient} onClose={() => open()} side={mo ? <CasePanel key={mo} id={mo} onEdit={(x) => setForm({ d: x })} onDone={(m, gone) => { if (gone) open(); void done(m); }} /> : null}>
      <ServerGrid name="pttt" label="Danh sách phiếu PT/TT" list={list} loading="Đang tải các phiếu" path="/pttt/cases" query={query} set={set} defs={PTTT_COLUMNS} id={(x) => x.id} openId={mo} onOpen={(x) => open(x.id)} totals={d?.sums}
        narrowed={!!(search.q || search.month || search.unitId || search.state)} onWiden={() => { setText(''); void go({ search: { ...PtttQuery.parse({}), pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>{edit ? 'Chưa có phiếu nào. Bấm Lập phiếu để bắt đầu.' : 'Chưa có phiếu nào.'}</p>}
        draw={{ kcb: (x) => <span className="font-hep font-semibold">{x.kcb}</span>, patient: (x) => <span className="font-medium">{x.patient}</span>, serviceName: (x) => <span className="line-clamp-2">{x.serviceName}</span>, state: (x) => <CaseTag s={x.state} />, serviceCode: (x) => <span className="font-hep">{x.serviceCode}</span> }}
        card={(x) => <span className="block"><span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold">{x.patient}</span><span className="font-hep shrink-0 text-mo">{x.kcb}</span></span><span className="block truncate">{x.serviceName}</span><span className="block text-mo">{PTTT_MODES[x.mode]}, {when(x.startAt)}</span><span className="mt-0.5 flex items-center justify-between gap-3"><span className="tabular-nums">Cho người {dong(x.peopleTotal)}</span><CaseTag s={x.state} /></span></span>} />
    </Split>
    {form && <CaseForm d={form.d} onClose={() => setForm(null)} onSaved={async (r) => { setForm(null); if (r.id) open(r.id); await done(r.message); }} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
