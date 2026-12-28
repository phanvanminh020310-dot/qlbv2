import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AssetReport, ReportKind } from '@qlbs/contracts';
import { today, type ColumnDef } from '@qlbs/rules';
import { cellText } from '../../components/grid/grid.tsx';
import { LocalGrid } from '../../components/grid/local.tsx';
import { Select } from '../../components/select.tsx';
import { Failed, Loading, PageHeader, box, buttonClass, cx } from '../../components/ui.tsx';
import { meQuery, unitsQuery } from '../../lib/api.ts';
import { optionsQuery, params, reportQuery } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';

const KINDS: { id: ReportKind; label: string; about: string; span?: boolean; money?: boolean }[] = [{ id: 'UNITS', label: 'Theo khoa, phòng', about: 'Số lượng và giá trị từng khoa' }, { id: 'GROUPS', label: 'Theo nhóm', about: 'Số lượng và giá trị từng nhóm' }, { id: 'LEDGER', label: 'Sổ tài sản', about: 'Danh sách đầy đủ kèm giá trị' }, { id: 'CHANGES', label: 'Tăng giảm theo nhóm', about: 'Đầu kỳ, tăng, giảm, cuối kỳ', span: true }, { id: 'CHANGE_ITEMS', label: 'Tăng giảm từng thiết bị', about: 'Từng máy vào sổ, ra sổ', span: true }, { id: 'WEAR', label: 'Hao mòn đã chốt', about: 'Từng tài sản theo năm', span: true }, { id: 'RETIRED', label: 'Thanh lý, mất', about: 'Tài sản đã ra khỏi sổ', span: true }];
/** Báo cáo trả về cột nào thì bảng có cột đó, nên thêm cột ở máy chủ là màn hình có ngay. */
function Table({ r, kind, busy }: { r: AssetReport; kind: ReportKind; busy: boolean }) {
  const defs = useMemo<ColumnDef[]>(() => r.columns.map((c) => ({ key: c.key, label: c.label, type: c.type, width: Math.round(Math.max(c.type === 'money' ? 124 : 100, Math.min(320, c.width * 7.6))), ...(c.key in r.total ? { sum: true } : {}) })), [r]), rows = useMemo(() => r.rows.map((x, i) => ({ ...x, '#': i })), [r]), [a, b] = defs, end = defs.filter((d) => d.type === 'money' || d.type === 'number').at(-1);
  return <LocalGrid name={`bao-cao-${kind.toLowerCase()}`} label={r.title} rows={rows} defs={defs} value={(x, k) => (x as Record<string, string | number | null>)[k]} id={(x) => x['#']} size={100} busy={busy} totals={r.total} empty={<p>Không có số liệu trong phạm vi này.</p>} draw={{ code: (x) => <span className="font-hep whitespace-nowrap">{String((x as Record<string, unknown>).code ?? '')}</span> }}
    card={(x) => { const v = x as Record<string, string | number | null>, last = kind === 'CHANGE_ITEMS' ? defs.find((d) => d.type === 'money' && v[d.key] !== null) : end, t = (d?: ColumnDef) => d && cellText(d, v[d.key]); return <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-medium">{t(b?.type === 'text' ? b : a)}</span>{b?.type === 'text' && <span className="block text-sm text-mo">{t(a)}</span>}</span>{last && <span className="shrink-0 text-right">{t(last)}<span className="block text-sm text-mo">{last.label}</span></span>}</span>; }} />;
}
export function AssetReportsPage() {
  const now = today(), [kind, setKind] = useState<ReportKind>('UNITS'), [from, setFrom] = useState(`${now.slice(0, 4)}-01-01`), [to, setTo] = useState(now), [unit, setUnit] = useState(''), [book, setBook] = useState(''), k = KINDS.find((x) => x.id === kind)!, me = useSuspenseQuery(meQuery).data!, ok = !!from && !!to && from <= to;
  const q = { kind, from, to, ...(book ? { bookId: Number(book) } : {}), ...(unit !== '' ? { unitId: Number(unit) } : {}) }, { data, error, isPlaceholderData, refetch } = useQuery({ ...reportQuery(q), enabled: ok }), units = useQuery(unitsQuery).data, books = useQuery(optionsQuery).data?.books ?? [], url = (as: string) => `/api/assets/report?${params({ ...q, as })}`;
  return <>
    <PageHeader title="Báo cáo tài sản" note={data?.note}>{can(me, 'asset.finance') && ok && <><a href={url('pdf')} target="_blank" rel="noreferrer" className={buttonClass()}><Printer size={17} aria-hidden />In</a><a href={url('xlsx')} className={buttonClass()}><FileSpreadsheet size={17} aria-hidden />Tải Excel</a></>}</PageHeader>
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <Select aria-label="Loại báo cáo" className={cx(box, 'lg:hidden')} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>{KINDS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
      <nav aria-label="Loại báo cáo" className="khoi max-lg:hidden">{KINDS.map((x) => <button key={x.id} type="button" aria-pressed={kind === x.id} onClick={() => setKind(x.id)} className={cx('block w-full border-b border-vien px-3.5 py-2 text-left last:border-0', kind === x.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><span className="block font-semibold">{x.label}</span><span className="block text-sm text-mo">{x.about}</span></button>)}</nav>
      <div className="flex min-w-0 flex-col gap-2"><div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-60')} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">Mọi khoa, phòng</option><option value="0">Trong kho</option>{units?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>{books.length > 1 && <Select aria-label="Sổ" className={cx(box, 'min-w-0')} value={book} onChange={(e) => setBook(e.target.value)}><option value="">Mọi sổ</option>{books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}
        {k.span && <><label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">Từ ngày</span><input type="date" className={cx(box, 'min-w-0')} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">đến ngày</span><input type="date" className={cx(box, 'min-w-0')} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label></>}</div>
        {k.id.startsWith('CHANGE') && unit === '' && can(me, 'asset.finance') && ok && <p className="text-sm text-mo">Danh sách dài thì bấm Tải Excel rồi in trên máy của mình: tệp có trang toàn viện và từng khoa.</p>}
        {!ok ? <p className="khoi p-6">Chọn khoảng ngày hợp lệ để xem báo cáo.</p> : error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang lập báo cáo" /> : <Table key={data.title} r={data} kind={kind} busy={isPlaceholderData} />}</div>
    </div></>;
}
