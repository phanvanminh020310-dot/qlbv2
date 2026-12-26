import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TaskReport } from '@qlbs/contracts';
import { addDays, addMonths, dm, dmyy, today, type ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../../components/grid/local.tsx';
import { PrintButton } from '../../components/print-button.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Select } from '../../components/select.tsx';
import { Failed, Loading, PageHeader, box, buttonClass, cx, table } from '../../components/ui.tsx';
import { unitsQuery } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';
import { taskReportQuery } from '../../lib/task.ts';

const pct = (v: number | null) => (v === null ? '' : `${Math.round(v * 100)}%`), num = 'text-right tabular-nums';
type Row = TaskReport['units'][number] & { unit?: string };
const SUM = (key: string, label: string, width = 100): ColumnDef => ({ key, label, type: 'number', width, sum: true }), COLUMNS: ColumnDef[] = [{ key: 'name', label: 'Người làm', type: 'text', width: 220 }, { key: 'unit', label: 'Khoa, phòng', type: 'text', width: 190 }, SUM('given', 'Được giao'), SUM('done', 'Đã xong'), { key: 'finish', label: 'Hoàn thành (%)', type: 'number', width: 116 }, { key: 'punctual', label: 'Đúng hạn (%)', type: 'number', width: 112 }, SUM('open', 'Đang mở'), SUM('late', 'Đang trễ'), SUM('returned', 'Làm lại'), { key: 'score', label: 'Điểm', type: 'number', width: 88 }];
const valueOf = (x: Row, k: string): string | number | null => k === 'finish' || k === 'punctual' ? (x[k] === null ? null : Math.round(x[k] * 100)) : (x[k as 'name'] ?? null), some = (k: 'open' | 'late' | 'returned') => (x: Row) => x[k] > 0 && <span className={cx(k === 'late' && 'font-semibold text-gap')}>{count(x[k])}</span>;
/** Hai bảng khoa và người cùng một khuôn cột nên so được theo hàng dọc. */
const Rows = ({ title, l, people }: { title: string; l: Row[]; people?: boolean }) => <section className="flex flex-col gap-2"><h2 className="font-semibold">{title}</h2><LocalGrid name={people ? 'viec-theo-nguoi' : 'viec-theo-khoa'} label={title} rows={l} defs={people ? COLUMNS : COLUMNS.filter((c) => c.key !== 'unit').map((c) => c.key === 'name' ? { ...c, label: 'Khoa, phòng' } : c)} value={valueOf} id={(x) => x.id} size={25} empty={<p>Không có số liệu.</p>}
  draw={{ name: (x) => <span className="font-medium">{x.name}</span>, finish: (x) => pct(x.finish), punctual: (x) => pct(x.punctual), open: some('open'), late: some('late'), returned: some('returned'), score: (x) => <span className="font-semibold">{x.score?.toLocaleString('vi-VN') ?? ''}</span> }}
  card={(x) => <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-medium">{x.name}</span><span className="block text-sm text-mo">Giao {count(x.given)}, xong {count(x.done)}{x.punctual !== null && `, đúng hạn ${pct(x.punctual)}`}</span>{x.late > 0 && <span className="block text-sm font-medium text-gap">{count(x.late)} đang trễ</span>}</span>{x.score !== null && <span className="shrink-0 text-right"><span className="block text-lg font-semibold">{x.score.toLocaleString('vi-VN')}</span><span className="block text-sm text-mo">điểm</span></span>}</span>} /></section>;
export function TaskReportPage() {
  const q = useSearch({ from: '/khung/cong-viec/bao-cao' }), go = useNavigate({ from: '/cong-viec/bao-cao' }), { data: d, error, refetch, isPlaceholderData } = useQuery(taskReportQuery(q)), units = useQuery(unitsQuery), now = today(), m = now.slice(0, 7), last = addMonths(m, -1), set = (v: typeof q) => void go({ search: { ...q, ...v }, replace: true });
  const spans: [string, string, string][] = [['30 ngày qua', addDays(now, -29), now], ['Tháng này', `${m}-01`, now], ['Tháng trước', `${last}-01`, addDays(`${m}-01`, -1)], ['Năm nay', `${now.slice(0, 4)}-01-01`, now]], from = q.from ?? d?.from ?? '', to = q.to ?? d?.to ?? '', t = d?.total, B = (x: ReactNode) => <b className="font-semibold tabular-nums">{x}</b>;
  return <>
    <PageHeader title="Báo cáo thực hiện công việc" note={d && `Việc giao từ ${dmyy(d.from)} đến ${dmyy(d.to)}`}><a className={buttonClass()} href={`/api/tasks/report?${params({ ...q, as: 'xlsx' })}`}><Download size={17} aria-hidden />Tải Excel</a><PrintButton path={`/tasks/report?${params(q)}`} /></PageHeader>
    <div className="flex flex-wrap items-center gap-2">{spans.map(([l, a, b]) => <button key={l} type="button" aria-pressed={from === a && to === b} onClick={() => set({ from: a, to: b })} className={cx('h-11 rounded-md px-3 lg:h-9', from === a && to === b ? 'bg-chinh-nhat font-semibold text-chinh-chu' : 'bg-chim hover:bg-chinh-nhat')}>{l}</button>)}
      <label className="flex items-center gap-2">Từ <input type="date" className={box} value={from} max={to} onChange={(e) => set({ from: e.target.value || undefined })} /></label><label className="flex items-center gap-2">đến <input type="date" className={box} value={to} min={from} onChange={(e) => set({ to: e.target.value || undefined })} /></label><Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 max-w-full')} value={q.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa tôi quản lý</option><UnitOptions units={units.data} keep={q.unitId} /></Select></div>
    {error ? <Failed error={error} retry={() => void refetch()} /> : !d || !t ? <Loading label="Đang tải báo cáo" /> : !t.given ? <p className="khoi p-6">Không có việc nào được giao trong khoảng này.</p> : <div className={cx('flex flex-col gap-4', isPlaceholderData && 'opacity-60')}>
      <p className="khoi px-4 py-3.5 text-base">Giao {B(count(t.given))} việc, xong {B(count(t.done))}{t.finish !== null && <> ({pct(t.finish)})</>}{t.punctual !== null && <>, đúng hạn {B(pct(t.punctual))}</>}. Còn {B(count(t.open))} việc đang mở{t.late > 0 && <>, trong đó <b className="font-semibold text-gap tabular-nums">{count(t.late)} đang trễ</b></>}.{t.returned > 0 && <> {B(count(t.returned))} việc từng phải làm lại.</>}{t.cancelled > 0 && <> {B(count(t.cancelled))} việc đã huỷ.</>}</p>
      <Rows title="Theo người làm" people l={d.people} />{d.units.length > 1 && <Rows title="Theo khoa, phòng" l={d.units} />}
      <section className="khoi overflow-x-auto"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Theo tuần</h2><table className={table}><thead><tr><th>Tuần từ</th><th className="text-right!">Giao</th><th className="text-right!">Xong</th></tr></thead><tbody>{d.weeks.map((w) => <tr key={w.from}><td className="tabular-nums">{dm(w.from)} đến {dm(addDays(w.from, 6))}</td><td className={num}>{count(w.given)}</td><td className={num}>{count(w.done)}</td></tr>)}</tbody></table></section>
      <p className="max-w-prose text-mo">Đúng hạn tính theo lúc người làm gửi kết quả, không tính thời gian chờ duyệt. Điểm gồm 50% đúng hạn, 30% hoàn thành, 20% không phải làm lại.</p></div>}
  </>;
}
