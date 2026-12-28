import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { AssetDetail, type DueItem, type DueKind, type VoucherKind } from '@qlbs/contracts';
import { DUES, cellOf, type CellValue, type ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../../components/grid/local.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Dock, Failed, Loading, PageHeader, SearchBox, Segment, Toast, box, cx } from '../../components/ui.tsx';
import { api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { count, duesQuery } from '../../lib/asset.ts';
import { can, matches } from '../../lib/nav.ts';
import { useAttached } from './columns.ts';
import { VoucherForm, type Chosen } from './voucher-form.tsx';

const key = (d: DueItem) => `${d.assetId}|${d.kind}`, leftText = (n: number) => n < 0 ? `Quá ${count(-n)} ngày` : n === 0 ? 'Hôm nay' : `Còn ${count(n)} ngày`;
const COLUMNS: ColumnDef[] = [{ key: 'code', label: 'Mã tài sản', type: 'text', width: 136 }, { key: 'name', label: 'Tài sản', type: 'text', width: 240 }, { key: 'unit', label: 'Khoa, phòng', type: 'text', width: 170 }, { key: 'place', label: 'Vị trí', type: 'text', width: 150 }, { key: 'kind', label: 'Việc', type: 'pick', width: 124, labels: DUES }, { key: 'lastOn', label: 'Lần gần nhất', type: 'date', width: 122 }, { key: 'everyMonths', label: 'Chu kỳ (tháng)', type: 'number', width: 112, off: true }, { key: 'dueOn', label: 'Hạn', type: 'date', width: 112 }, { key: 'daysLeft', label: 'Còn lại (ngày)', type: 'number', width: 138 }];
const HAS = ['code', 'name', 'unit', 'place'], valueOf = (d: DueItem, k: string): CellValue => k === 'unit' ? d.unit || 'Trong kho' : cellOf(d, k), part = (d: DueItem) => d.daysLeft < 0 ? 'Quá hạn' : d.daysLeft <= 30 ? 'Trong 30 ngày tới' : 'Sau đó';
export function DuesPage() {
  const go = useNavigate(), defs = useAttached(COLUMNS, HAS);
  const [days, setDays] = useState(60), [kind, setKind] = useState<DueKind | 'ALL'>('ALL'), [q, setQ] = useState(''), [unit, setUnit] = useState(''), me = useSuspenseQuery(meQuery).data!, { data, error, isPlaceholderData, refetch } = useQuery(duesQuery(days)), units = useQuery(unitsQuery), [picked, setPicked] = useState<Set<string>>(new Set()), [voucher, setVoucher] = useState<{ kind: VoucherKind; list: Chosen[] } | null>(null), [toast, setToast] = useState(''), [busy, setBusy] = useState(false), edit = can(me, 'asset.edit');
  const list = (data ?? []).filter((d) => (kind === 'ALL' || d.kind === kind) && (!unit || d.unitId === Number(unit)) && (!q.trim() || matches(`${d.code} ${d.name}`, q))), sel = list.filter((d) => picked.has(key(d))), kinds = new Set(sel.map((d) => d.kind));
  const toggle = (l: DueItem[], on: boolean) => setPicked((s) => { const n = new Set(s); for (const d of l) if (on) n.add(key(d)); else n.delete(key(d)); return n; });
  const make = async (k: VoucherKind) => { setBusy(true); try { setVoucher({ kind: k, list: await Promise.all([...new Set(sel.map((d) => d.assetId))].map(async (id) => { const a = await api(AssetDetail, `/assets/${id}`); return { ...a, unit: a.unit || 'Trong kho' }; })) }); } catch (e) { setToast((e as Error).message); } finally { setBusy(false); } };
  return <>
    <PageHeader title="Bảo dưỡng, kiểm định" note={data && `${count(list.length)} việc${list.some((d) => d.daysLeft < 0) ? `, ${count(list.filter((d) => d.daysLeft < 0).length)} quá hạn` : ''}`} />
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-64" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm tài sản" placeholder="Mã, tên tài sản" /><Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-60', !unit && 'max-lg:hidden')} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">Mọi khoa, phòng</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
      <Select aria-label="Khoảng thời gian" className={cx(box, 'min-w-0 max-lg:col-span-2')} value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={30}>30 ngày tới</option><option value={60}>60 ngày tới</option><option value={180}>6 tháng tới</option><option value={365}>12 tháng tới</option></Select><Segment className="col-span-2 max-w-full lg:ml-auto" label="Loại việc" value={kind} onChange={setKind} options={[{ id: 'ALL', label: 'Tất cả' }, ...(Object.entries(DUES) as [DueKind, string][]).map(([id, label]) => ({ id, label }))]} /></div>
    {error && !data ? <div className="khoi"><Failed error={error} retry={() => void refetch()} /></div> : !data ? <div className="khoi"><Loading label="Đang tải việc đến hạn" /></div> : <LocalGrid name="bao-duong" label="Việc đến hạn" rows={list} defs={defs} value={valueOf} id={key} busy={isPlaceholderData} section={part} onOpen={(d) => void go({ to: '/tai-san', search: { mo: d.assetId } as never })} picked={picked as Set<never>} onPick={edit ? toggle : undefined}
      narrowed={data.length > list.length} onWiden={() => { setKind('ALL'); setQ(''); setUnit(''); }} empty={<p>Không có việc nào đến hạn trong khoảng này. Hạn được lấy từ chu kỳ bảo dưỡng, kiểm định trong hồ sơ từng tài sản.</p>}
      draw={{ code: (d) => <span className="font-hep whitespace-nowrap">{d.code}</span>, name: (d) => <span className="line-clamp-2 font-semibold">{d.name}</span>, daysLeft: (d) => <span className={cx(d.daysLeft < 0 && 'font-medium text-gap')}>{leftText(d.daysLeft)}</span> }}
      card={(d) => <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{d.name}</span><span className="block truncate text-mo">{[d.unit || 'Trong kho', d.place].filter(Boolean).join(', ')}</span><span className="block font-hep text-sm text-mo">{d.code}</span></span><span className="shrink-0 text-right"><span className="block">{DUES[d.kind]}</span><span className={cx('block text-sm', d.daysLeft < 0 ? 'text-gap' : 'text-mo')}>{leftText(d.daysLeft)}</span></span></span>} />}
    {sel.length > 0 && <Dock title={`Đang chọn ${count(sel.length)} việc`} note={kinds.has('WARRANTY') || kinds.has('LICENSE') ? 'Bảo hành, bản quyền: gia hạn bằng cách sửa hồ sơ' : 'Duyệt chứng từ xong thì hạn tự dời sang kỳ sau'} onClose={() => setPicked(new Set())}><Button kind="dock" busy={busy} disabled={kinds.size !== 1 || !kinds.has('CARE')} onClick={() => void make('MAINTAIN')}>Ghi đã bảo dưỡng</Button><Button kind="dock" busy={busy} disabled={kinds.size !== 1 || !kinds.has('CALIBRATE')} onClick={() => void make('CALIBRATE')}>Ghi đã kiểm định</Button></Dock>}
    {voucher && <VoucherForm kind={voucher.kind} chosen={voucher.list} onClose={() => setVoucher(null)} onSaved={async (r) => { setVoucher(null); setPicked(new Set()); setToast(r.message); await refresh('asset', 'notices'); }} />}{toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
