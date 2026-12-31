import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { FileUp, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PtttQuery } from '@qlbs/contracts';
import { PTTT_COLUMNS, PTTT_MODES, PTTT_TODO } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, PageHeader, SearchBox, Segment, Toast, box, buttonClass, cx } from '../../components/ui.tsx';
import { meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { casesQuery, said } from '../../lib/pttt.ts';
import { ImportBook } from './book.tsx';
import { CasePanel } from './panel.tsx';
import { CaseTag, dong, onDay } from './parts.tsx';

export function PtttPage() {
  const search = useSearch({ from: '/khung/pttt' }), go = useNavigate({ from: '/pttt' }), me = useSuspenseQuery(meQuery).data!, edit = can(me, 'pttt.entry'), { mo, ...query } = search, list = useQuery(casesQuery(query)), units = useQuery(unitsQuery), d = list.data, one = d?.items.find((x) => x.id === mo), wide = me.access['pttt.view'] === 'ALL' || (me.access['pttt.view']?.length ?? 0) > 1;
  const [text, setText] = useState(search.q), [toast, setToast] = useState(said.text), [importing, setImporting] = useState(false);
  const set = (v: Partial<PtttQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true }), done = async (m: string) => { setToast(m); await refresh('pttt', 'talk', 'notices'); };
  useEffect(() => { said.text = ''; }, []);
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  return <>
    <PageHeader title="Phiếu phẫu thuật, thủ thuật" note={d && `${count(d.total)} phiếu`}>{edit && <><Button onClick={() => setImporting(true)}><FileUp size={17} aria-hidden />Nhập sổ phẫu thuật</Button><Link to="/pttt/lap-phieu" search={search} className={buttonClass('primary')}><Plus size={17} aria-hidden />Lập phiếu</Link></>}</PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm phiếu" placeholder="Người bệnh, mã KCB, số phiếu, dịch vụ" />
      <input type="month" aria-label="Tháng thực hiện" className={cx(box, 'min-w-0', !wide && 'max-lg:col-span-2')} value={search.month ?? ''} onChange={(e) => set({ month: e.target.value || undefined })} />
      {wide && <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa</option><UnitOptions units={units.data} keep={search.unitId} /></Select>}
      <Segment className="col-span-2 max-w-full lg:ml-auto" label="Trạng thái" value={search.state ?? ''} options={[{ id: '', label: 'Tất cả' }, { id: 'NHAP', label: 'Nháp' }, { id: 'HOAN_TAT', label: 'Hoàn tất' }, { id: 'DA_DUYET', label: 'Đã duyệt' }, { id: 'DA_CHOT', label: 'Đã chốt' }]} onChange={(s) => set({ state: s || undefined })} /></div>
    <Split title={one ? `Phiếu ${one.kcb}` : 'Phiếu PT/TT'} note={one?.patient} onClose={() => open()} side={mo ? <CasePanel key={mo} id={mo} onEdit={(x) => void go({ to: '/pttt/$id/sua', params: { id: String(x.id) }, search })} onDone={(m, gone) => { if (gone) open(); void done(m); }} /> : null}>
      <ServerGrid name="pttt" label="Danh sách phiếu PT/TT" list={list} loading="Đang tải các phiếu" path="/pttt/cases" query={query} set={set} defs={PTTT_COLUMNS} id={(x) => x.id} openId={mo} onOpen={(x) => open(x.id)} totals={d?.sums}
        narrowed={!!(search.q || search.month || search.unitId || search.state)} onWiden={() => { setText(''); void go({ search: { ...PtttQuery.parse({}), pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>{edit ? 'Chưa có phiếu nào. Bấm Lập phiếu để bắt đầu.' : 'Chưa có phiếu nào.'}</p>}
        draw={{ ref: (x) => <span className="font-hep">{x.ref}</span>, startAt: (x) => onDay(x), kcb: (x) => <span className="font-hep font-semibold">{x.kcb}</span>, patient: (x) => <span className="font-medium">{x.patient}</span>, serviceName: (x) => <span className="line-clamp-2">{x.serviceName}</span>, state: (x) => <CaseTag s={x.state} returned={x.returned} />, serviceCode: (x) => <span className="font-hep">{x.serviceCode}</span>, todo: (x) => x.todo && <span className="text-canh">{PTTT_TODO[x.todo]}</span> }}
        card={(x) => <span className="block"><span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold">{x.patient}</span><span className="font-hep shrink-0 text-mo">{x.kcb}</span></span><span className="block truncate">{x.serviceName}</span><span className="block text-mo">{PTTT_MODES[x.mode]}, {onDay(x)}</span><span className="mt-0.5 flex items-center justify-between gap-3"><span className="tabular-nums">Cho người {dong(x.peopleTotal)}</span><CaseTag s={x.state} returned={x.returned} /></span></span>} />
    </Split>
    {importing && <ImportBook me={me} onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); void done(m); }} />}{toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
