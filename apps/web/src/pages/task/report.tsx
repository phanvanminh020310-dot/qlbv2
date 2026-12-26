import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TaskReport } from '@qlbs/contracts';
import { addDays, addMonths, dm, dmyy, today } from '@qlbs/rules';
import { PrintButton } from '../../components/print-button.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Failed, Loading, PageHeader, box, buttonClass, cx, table } from '../../components/ui.tsx';
import { unitsQuery } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';
import { taskReportQuery } from '../../lib/task.ts';

const pct = (v: number | null) => (v === null ? '' : `${Math.round(v * 100)}%`), num = 'text-right tabular-nums';
type Row = TaskReport['units'][number] & { unit?: string };
/** Hai bảng khoa và người cùng một khuôn cột nên so được theo hàng dọc. */
const Rows = ({ title, l, head }: { title: string; l: Row[]; head: string }) => <section className="khoi overflow-x-auto"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">{title}</h2><table className={cx(table, 'min-w-[44rem]')}><thead><tr><th>{head}</th>{['Được giao', 'Đã xong', 'Đúng hạn', 'Đang mở', 'Đang trễ', 'Làm lại', 'Điểm'].map((h) => <th key={h} className="text-right!">{h}</th>)}</tr></thead><tbody>{l.map((x) => <tr key={x.id}><td><span className="font-medium">{x.name}</span>{x.unit && <span className="block text-sm text-mo">{x.unit}</span>}</td><td className={num}>{count(x.given)}</td><td className={num}>{count(x.done)} <span className="text-mo">{pct(x.finish)}</span></td><td className={num}>{pct(x.punctual)}</td><td className={num}>{x.open ? count(x.open) : ''}</td><td className={cx(num, x.late > 0 && 'font-semibold text-gap')}>{x.late ? count(x.late) : ''}</td><td className={num}>{x.returned ? count(x.returned) : ''}</td><td className={cx(num, 'font-semibold')}>{x.score?.toLocaleString('vi-VN') ?? ''}</td></tr>)}</tbody></table></section>;
export function TaskReportPage() {
  const q = useSearch({ from: '/khung/cong-viec/bao-cao' }), go = useNavigate({ from: '/cong-viec/bao-cao' }), { data: d, error, refetch, isPlaceholderData } = useQuery(taskReportQuery(q)), units = useQuery(unitsQuery), now = today(), m = now.slice(0, 7), last = addMonths(m, -1), set = (v: typeof q) => void go({ search: { ...q, ...v }, replace: true });
  const spans: [string, string, string][] = [['30 ngày qua', addDays(now, -29), now], ['Tháng này', `${m}-01`, now], ['Tháng trước', `${last}-01`, addDays(`${m}-01`, -1)], ['Năm nay', `${now.slice(0, 4)}-01-01`, now]], from = q.from ?? d?.from ?? '', to = q.to ?? d?.to ?? '', t = d?.total, B = (x: ReactNode) => <b className="font-semibold tabular-nums">{x}</b>;
  return <>
    <PageHeader title="Báo cáo thực hiện công việc" note={d && `Việc giao từ ${dmyy(d.from)} đến ${dmyy(d.to)}`}><a className={buttonClass()} href={`/api/tasks/report?${params({ ...q, as: 'xlsx' })}`}><Download size={17} aria-hidden />Tải Excel</a><PrintButton path={`/tasks/report?${params(q)}`} /></PageHeader>
    <div className="flex flex-wrap items-center gap-2">{spans.map(([l, a, b]) => <button key={l} type="button" aria-pressed={from === a && to === b} onClick={() => set({ from: a, to: b })} className={cx('h-11 rounded-md px-3 lg:h-9', from === a && to === b ? 'bg-chinh-nhat font-semibold text-chinh-chu' : 'bg-chim hover:bg-chinh-nhat')}>{l}</button>)}
      <label className="flex items-center gap-2">Từ <input type="date" className={box} value={from} max={to} onChange={(e) => set({ from: e.target.value || undefined })} /></label><label className="flex items-center gap-2">đến <input type="date" className={box} value={to} min={from} onChange={(e) => set({ to: e.target.value || undefined })} /></label><select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 max-w-full')} value={q.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa tôi quản lý</option><UnitOptions units={units.data} keep={q.unitId} /></select></div>
    {error ? <Failed error={error} retry={() => void refetch()} /> : !d || !t ? <Loading label="Đang tải báo cáo" /> : !t.given ? <p className="khoi p-6">Không có việc nào được giao trong khoảng này.</p> : <div className={cx('flex flex-col gap-4', isPlaceholderData && 'opacity-60')}>
      <p className="khoi px-4 py-3.5 text-base">Giao {B(count(t.given))} việc, xong {B(count(t.done))}{t.finish !== null && <> ({pct(t.finish)})</>}{t.punctual !== null && <>, đúng hạn {B(pct(t.punctual))}</>}. Còn {B(count(t.open))} việc đang mở{t.late > 0 && <>, trong đó <b className="font-semibold text-gap tabular-nums">{count(t.late)} đang trễ</b></>}.{t.returned > 0 && <> {B(count(t.returned))} việc từng phải làm lại.</>}{t.cancelled > 0 && <> {B(count(t.cancelled))} việc đã huỷ.</>}</p>
      <Rows title="Theo người làm" head="Người làm" l={d.people} />{d.units.length > 1 && <Rows title="Theo khoa, phòng" head="Khoa, phòng" l={d.units} />}
      <section className="khoi overflow-x-auto"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Theo tuần</h2><table className={table}><thead><tr><th>Tuần từ</th><th className="text-right!">Giao</th><th className="text-right!">Xong</th></tr></thead><tbody>{d.weeks.map((w) => <tr key={w.from}><td className="tabular-nums">{dm(w.from)} đến {dm(addDays(w.from, 6))}</td><td className={num}>{count(w.given)}</td><td className={num}>{count(w.done)}</td></tr>)}</tbody></table></section>
      <p className="max-w-prose text-mo">Đúng hạn tính theo lúc người làm gửi kết quả, không tính thời gian chờ duyệt. Điểm gồm 50% đúng hạn, 30% hoàn thành, 20% không phải làm lại.</p></div>}
  </>;
}
