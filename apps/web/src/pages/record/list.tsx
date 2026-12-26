import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, PenLine, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { RecordQuery, type RecordDetail, type RecordItem } from '@qlbs/contracts';
import { RECORD_COLUMNS, isOpen, waited } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Confirm, Dock, PageHeader, SearchBox, Segment, Tag, Toast, box, buttonClass, cx } from '../../components/ui.tsx';
import { api, refresh, unitsQuery } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';
import { recordsQuery } from '../../lib/record.ts';
import { RecordForm } from './form.tsx';
import { RecordPanel, RecordTag } from './panel.tsx';

/** Đang ở bước nào và chờ bao lâu; phiếu kết thúc thì chỉ nêu kết quả. */
const Where = ({ x }: { x: RecordItem }) => { const n = waited(x.since); return !isOpen(x.state) ? <RecordTag s={x.state} /> : <span className="block"><span className={cx(x.state === 'RETURNED' && 'text-gap')}>{x.state === 'RETURNED' ? 'Bị trả lại' : x.stepName}</span><span className={cx('block text-sm', n >= 2 ? 'text-canh' : 'text-mo')}>Bước {x.step + 1} trên {x.steps}{n > 0 && `, chờ ${n} ngày`}</span></span>; };
export function RecordsPage() {
  const search = useSearch({ from: '/khung/benh-an' }), go = useNavigate({ from: '/benh-an' }), { mo, ...query } = search, list = useQuery(recordsQuery(query)), units = useQuery(unitsQuery), d = list.data, show = search.show ?? d?.show ?? 'MINE';
  const [text, setText] = useState(search.q), [picked, setPicked] = useState<Set<number>>(new Set()), [form, setForm] = useState<{ record?: RecordDetail } | null>(null), [sure, setSure] = useState(false), [toast, setToast] = useState('');
  const set = (v: Partial<RecordQuery>) => { setPicked(new Set()); void go({ search: { ...query, page: 1, ...v }, replace: true }); }, open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  const done = async (m: string) => { setPicked(new Set()); setSure(false); setToast(m); await refresh('record', 'notices', 'talk'); }, sign = useMutation({ mutationFn: () => api(null, '/records/sign', { ids: [...picked] }) as Promise<{ message: string }>, onSuccess: (r) => done(r.message) });
  const page = d?.items ?? [], one = page.find((x) => x.id === mo), c = d?.counts, label = (t: string, k?: number) => (k ? `${t} ${count(k)}` : t), tab = show === 'TURN', filtered = !!(search.q || search.unitId || search.step || search.from || search.to);
  const { page: _p, pageSize: _s, ...filter } = query, none = tab ? 'Không có phiếu nào chờ bạn ký.' : show === 'MINE' ? 'Bạn chưa lập phiếu nào. Bấm Lập phiếu khi cần sửa hồ sơ bệnh án.' : 'Chưa có phiếu nào.';
  return <>
    <PageHeader title="Phiếu sửa hồ sơ bệnh án" note={d && `${count(d.total)} phiếu`}><a className={buttonClass()} href={`/api/records/export?${params({ ...filter, show })}`}><Download size={17} aria-hidden />Tải Excel</a><Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />Lập phiếu</Button></PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-72" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm phiếu" placeholder="Người bệnh, mã KCB, số phiếu" />
      {d?.canSeeAll && <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-52', !search.unitId && 'max-lg:hidden')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa</option><UnitOptions units={units.data} keep={search.unitId} /></Select>}
      {(d?.waiting.length ?? 0) > 0 && (d!.canSeeAll || search.step) && <Select aria-label="Đang chờ bước" className={cx(box, 'min-w-0 lg:max-w-60', !search.step && 'max-lg:hidden')} value={search.step ?? ''} onChange={(e) => set({ step: e.target.value || undefined, ...(e.target.value ? { show: 'OPEN' } : {}) })}><option value="">Mọi bước</option>{d!.waiting.map((w) => <option key={w.key} value={w.key}>{w.name} ({count(w.count)})</option>)}</Select>}
      <Segment className="col-span-2 max-w-full lg:ml-auto" label="Loại phiếu" value={show} options={[{ id: 'TURN', label: label('Chờ tôi ký', c?.TURN) }, { id: 'MINE', label: label('Của tôi', c?.MINE) }, ...(d?.canSeeAll ? [{ id: 'OPEN' as const, label: label('Đang ký', c?.OPEN) }, { id: 'DONE' as const, label: label('Đã xong', c?.DONE) }] : []), { id: 'ALL', label: 'Tất cả' }]} onChange={(s) => set({ show: s, step: undefined })} /></div>
    <Split title={one ? `Phiếu ${one.code}` : 'Phiếu sửa hồ sơ'} note={one?.patient} onClose={() => open()} side={mo ? <RecordPanel key={mo} id={mo} onDone={(m) => void done(m)} onEdit={(record) => setForm({ record })} /> : null}>
      <ServerGrid name="benh-an" label="Danh sách phiếu" list={list} loading="Đang tải các phiếu" path="/records" query={{ ...query, show }} set={set} defs={RECORD_COLUMNS} id={(x) => x.id} openId={mo} onOpen={(x) => open(x.id)} picked={picked as Set<never>} canPick={(x) => x.myTurn} onPick={tab ? (l, on) => setPicked((s) => { const n = new Set(s); for (const x of l) if (on) n.add(x.id); else n.delete(x.id); return n; }) : undefined}
        narrowed={filtered} onWiden={() => { setText(''); setPicked(new Set()); void go({ search: { ...RecordQuery.parse({}), show, pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>{none}</p>}
        draw={{ code: (x) => <span className="whitespace-nowrap"><span className="font-hep font-semibold">{x.code}</span>{x.urgent && isOpen(x.state) && <span className="ml-1.5"><Tag tone="gap">Gấp</Tag></span>}</span>, patient: (x) => <span className="font-medium">{x.patient}{(x.birth || x.visitCode) && <span className="font-hep block text-sm font-normal text-mo">{[x.birth, x.visitCode].filter(Boolean).join(', ')}</span>}</span>, stepName: (x) => isOpen(x.state) && <Where x={x} />, state: (x) => <RecordTag s={x.state} />, visitCode: (x) => <span className="font-hep">{x.visitCode}</span>, cardNo: (x) => <span className="font-hep">{x.cardNo}</span> }}
        card={(x) => <span className="block"><span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold">{x.patient}</span><span className="font-hep shrink-0 text-mo">{x.code}</span></span><span className="block truncate">{x.content}</span><span className="mt-0.5 flex items-end justify-between gap-3"><Where x={x} />{x.urgent && isOpen(x.state) && <Tag tone="gap">Gấp</Tag>}</span></span>} />
    </Split>
    {picked.size > 0 && <Dock title={`Đang chọn ${count(picked.size)} phiếu`} note="Phiếu bắt buộc ghi ý kiến thì phải mở ra ký riêng" onClose={() => setPicked(new Set())}><Button kind="dock" onClick={() => { sign.reset(); setSure(true); }}><PenLine size={17} aria-hidden />Ký {count(picked.size)} phiếu</Button></Dock>}
    <Confirm open={sure} onOpenChange={setSure} title={`Ký ${count(picked.size)} phiếu?`} text={<><p>Bạn xác nhận đã xem nội dung của các phiếu này:</p><ul className="max-h-48 overflow-y-auto">{page.filter((x) => picked.has(x.id)).map((x) => <li key={x.id}><span className="font-hep font-semibold">{x.code}</span> {x.patient}: {x.content}</li>)}</ul></>} action="Ký" busy={sign.isPending} error={sign.error?.message} onConfirm={() => sign.mutate()} />
    {form && <RecordForm record={form.record} onClose={() => setForm(null)} onSaved={async (r) => { setForm(null); if (r.id) open(r.id); await done(r.message); }} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
