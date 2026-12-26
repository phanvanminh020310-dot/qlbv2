import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useState } from 'react';
import type { AssetReport, ReportKind } from '@qlbs/contracts';
import { today } from '@qlbs/rules';
import { Button, Failed, Loading, PageHeader, box, buttonClass, cx, table } from '../../components/ui.tsx';
import { meQuery, unitsQuery } from '../../lib/api.ts';
import { count, optionsQuery, params, reportQuery, vnd } from '../../lib/asset.ts';
import { dmy } from '../../lib/labels.ts';
import { can } from '../../lib/nav.ts';

const KINDS: { id: ReportKind; label: string; about: string; span?: boolean; money?: boolean }[] = [{ id: 'UNITS', label: 'Theo khoa, phòng', about: 'Số lượng và giá trị từng khoa' }, { id: 'GROUPS', label: 'Theo nhóm', about: 'Số lượng và giá trị từng nhóm' }, { id: 'LEDGER', label: 'Sổ tài sản', about: 'Danh sách đầy đủ kèm giá trị' }, { id: 'CHANGES', label: 'Tăng giảm', about: 'Đầu kỳ, tăng, giảm, cuối kỳ', span: true }, { id: 'WEAR', label: 'Hao mòn đã chốt', about: 'Từng tài sản theo năm', span: true }, { id: 'RETIRED', label: 'Thanh lý, mất', about: 'Tài sản đã ra khỏi sổ', span: true }];
const show = (v: string | number | null | undefined, type: string) => v === null || v === undefined || v === '' ? '' : type === 'date' ? dmy(String(v)) : type === 'text' ? String(v) : type === 'money' ? vnd(Number(v)) : count(Number(v));
function Table({ r }: { r: AssetReport }) {
  const [more, setMore] = useState(300), right = (t: string) => t === 'number' || t === 'money';
  return <div className="khoi"><div className="max-h-[calc(100dvh-16rem)] min-h-60 overflow-auto"><table className={cx(table, '[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-mat2')}><thead><tr>{r.columns.map((c) => <th key={c.key} className={cx(right(c.type) && 'text-right!')}>{c.label}</th>)}</tr></thead>
    <tbody>{r.rows.slice(0, more).map((x, i) => <tr key={i}>{r.columns.map((c) => <td key={c.key} className={cx(right(c.type) && 'text-right whitespace-nowrap', c.type === 'date' && 'whitespace-nowrap', c.key === 'code' && 'font-hep whitespace-nowrap', c.type === 'text' && c.width >= 28 && 'min-w-52')}>{show(x[c.key], c.type)}</td>)}</tr>)}</tbody>
    {Object.keys(r.total).length > 0 && r.rows.length > 0 && <tfoot><tr className="font-semibold">{r.columns.map((c, i) => <td key={c.key} className={cx('sticky bottom-0 border-t border-vien bg-mat2', right(c.type) && 'text-right whitespace-nowrap')}>{i === 0 && r.total[c.key] === undefined ? 'Cộng' : c.key in r.total ? show(r.total[c.key], c.type) : ''}</td>)}</tr></tfoot>}</table></div>
    {r.rows.length > more && <div className="border-t border-vien p-2 text-center"><Button onClick={() => setMore(more + 1000)}>Xem thêm, còn {count(r.rows.length - more)} dòng</Button></div>}</div>;
}
export function AssetReportsPage() {
  const now = today(), [kind, setKind] = useState<ReportKind>('UNITS'), [from, setFrom] = useState(`${now.slice(0, 4)}-01-01`), [to, setTo] = useState(now), [unit, setUnit] = useState(''), [book, setBook] = useState(''), k = KINDS.find((x) => x.id === kind)!, me = useSuspenseQuery(meQuery).data!, ok = !!from && !!to && from <= to;
  const q = { kind, from, to, ...(book ? { bookId: Number(book) } : {}), ...(unit !== '' ? { unitId: Number(unit) } : {}) }, { data, error, isPlaceholderData, refetch } = useQuery({ ...reportQuery(q), enabled: ok }), units = useQuery(unitsQuery).data, books = useQuery(optionsQuery).data?.books ?? [], url = (as: string) => `/api/assets/report?${params({ ...q, as })}`;
  return <>
    <PageHeader title="Báo cáo tài sản" note={data?.note}>{can(me, 'asset.finance') && ok && <><a href={url('pdf')} target="_blank" rel="noreferrer" className={buttonClass()}><Printer size={17} aria-hidden />In</a><a href={url('xlsx')} className={buttonClass()}><FileSpreadsheet size={17} aria-hidden />Tải Excel</a></>}</PageHeader>
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <select aria-label="Loại báo cáo" className={cx(box, 'lg:hidden')} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>{KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      <nav aria-label="Loại báo cáo" className="khoi max-lg:hidden">{KINDS.map((x) => <button key={x.id} type="button" aria-pressed={kind === x.id} onClick={() => setKind(x.id)} className={cx('block w-full border-b border-vien px-3.5 py-2 text-left last:border-0', kind === x.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><span className="block font-semibold">{x.label}</span><span className="block text-sm text-mo">{x.about}</span></button>)}</nav>
      <div className="flex min-w-0 flex-col gap-2"><div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-60')} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">Mọi khoa, phòng</option><option value="0">Trong kho</option>{units?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>{books.length > 1 && <select aria-label="Sổ" className={cx(box, 'min-w-0')} value={book} onChange={(e) => setBook(e.target.value)}><option value="">Mọi sổ</option>{books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        {k.span && <><label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">Từ ngày</span><input type="date" className={cx(box, 'min-w-0')} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">đến ngày</span><input type="date" className={cx(box, 'min-w-0')} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label></>}</div>
        {!ok ? <p className="khoi p-6">Chọn khoảng ngày hợp lệ để xem báo cáo.</p> : error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang lập báo cáo" /> : data.rows.length ? <div className={cx(isPlaceholderData && 'opacity-60')}><Table key={kind} r={data} /></div> : <p className="khoi p-6">Không có số liệu trong phạm vi này.</p>}</div>
    </div></>;
}
