import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronDown, FileSpreadsheet, FileText, History, Lock, LockOpen, MoreHorizontal, Printer, Send, Settings2, Undo2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import type { Me, MonthAction, MonthState, TimeSheet } from '@qlbs/contracts';
import { monthDays } from '@qlbs/rules';
import { Sheet } from '../../components/sheet.tsx';
import { Area, Button, Check, Confirm, Failed, Field, Loading, Segment, Tag, Toast, buttonClass, menuBox, menuRow, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { can } from '../../lib/nav.ts';
import { monthTitle, needsLook, timeLogQuery } from '../../lib/time.ts';

export const MonthTag = ({ state }: { state: MonthState }) => state === 'LOCKED' ? <Tag>Đã khoá</Tag> : state === 'SENT' ? <Tag tone="tot">Đã nộp</Tag> : <Tag tone="canh">Đang chấm</Tag>;
type Act = MonthAction['action'];
const TEXT: Record<Act, { title: string; text: string; go: string; why?: boolean }> = {
  send: { title: 'Nộp bảng công?', text: 'Sau khi nộp, khoa không sửa được nữa trừ khi rút lại.', go: 'Nộp bảng' }, withdraw: { title: 'Rút bảng công về để sửa?', text: 'Bảng trở lại trạng thái đang chấm. Sửa xong hãy nộp lại.', go: 'Rút lại' },
  return: { title: 'Trả bảng công cho khoa sửa', text: 'Người chấm công của khoa sẽ nhận thông báo kèm lý do.', go: 'Trả lại', why: true }, lock: { title: 'Khoá bảng công?', text: 'Số liệu được giữ nguyên từ lúc này. Đổi ký hiệu, công thức hay ngày lễ về sau không làm đổi bảng đã khoá.', go: 'Khoá bảng' }, unlock: { title: 'Mở khoá bảng công', text: 'Số liệu sẽ tính lại theo ký hiệu, công thức và ngày lễ hiện nay.', go: 'Mở khoá', why: true } };
export function useMonthAction(month: string, unitIds: number[], extra?: ReactNode) {
  const [act, setAct] = useState<Act | null>(null), [reason, setReason] = useState(''), [done, setDone] = useState(''), t = act && TEXT[act];
  const send = useMutation({ mutationFn: () => api(null, '/time/months', { month, unitIds, action: act, reason }) as Promise<{ message: string }>, onSuccess: async (r) => { setAct(null); setReason(''); setDone(r.message); await refresh('time', 'notices'); } });
  return { start: (a: Act) => { send.reset(); setAct(a); }, ui: <>{t && <Confirm open onOpenChange={(v) => { if (!v) setAct(null); }} title={t.title} text={<><p>{t.text}</p>{unitIds.length > 1 && <p className="font-medium">Áp dụng cho {unitIds.length} đơn vị, {monthTitle(month).toLowerCase()}.</p>}{(act === 'send' || act === 'lock') && extra}</>} action={t.go} busy={send.isPending} error={send.error?.message} onConfirm={() => send.mutate()}>{t.why && <Area label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus />}</Confirm>}{done && <Toast onClose={() => setDone('')}><p className="font-medium">{done}</p></Toast>}</> };
}
export function ExportMenu({ month, unitIds, me }: { month: string; unitIds: number[]; me: Me }) {
  const [more, setMore] = useState(false), url = (as: string, q = '') => `/api/time/export?month=${month}&unitIds=${unitIds.join(',')}&as=${as}${q}`;
  return <><div className="flex"><a href={url('pdf')} target="_blank" rel="noreferrer" className={buttonClass('plain', 'rounded-r-none max-sm:hidden')}><Printer size={17} aria-hidden />In</a>
    <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Tuỳ chọn in" className={buttonClass('plain', 'px-2 max-sm:px-3 sm:rounded-l-none sm:border-l-0')}><Printer size={17} className="sm:hidden" aria-hidden /><ChevronDown size={17} className="max-sm:hidden" aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
      <DropdownMenu.Item asChild className={menuRow}><a href={url('pdf')} target="_blank" rel="noreferrer"><Printer size={17} aria-hidden />In khổ A4</a></DropdownMenu.Item><DropdownMenu.Item asChild className={menuRow}><a href={url('pdf', '&paper=A3')} target="_blank" rel="noreferrer"><Printer size={17} aria-hidden />In khổ A3, một bảng</a></DropdownMenu.Item>
      <DropdownMenu.Item asChild className={menuRow}><a href={url('docx')}><FileText size={17} aria-hidden />Tải bản Word</a></DropdownMenu.Item><DropdownMenu.Item asChild className={menuRow}><a href={url('xlsx')}><FileSpreadsheet size={17} aria-hidden />Tải bản Excel</a></DropdownMenu.Item><DropdownMenu.Separator className="my-1 h-px bg-vien" />
      <DropdownMenu.Item className={menuRow} onSelect={() => setMore(true)}><Settings2 size={17} aria-hidden />Chọn ngày, kèm ghi chú…</DropdownMenu.Item>{can(me, 'settings.edit') && <DropdownMenu.Item asChild className={menuRow}><Link to="/quan-tri/cau-hinh"><Settings2 size={17} aria-hidden />Sửa tiêu đề, người ký</Link></DropdownMenu.Item>}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>
    {more && <ExportSheet month={month} url={url} onClose={() => setMore(false)} />}</>;
}
function ExportSheet({ month, url, onClose }: { month: string; url: (as: string, q: string) => string; onClose: () => void }) {
  const max = monthDays(month).length, [from, setFrom] = useState('1'), [to, setTo] = useState(String(max)), [notes, setNotes] = useState(true), [as, setAs] = useState<'pdf' | 'docx' | 'xlsx'>('pdf'), [paper, setPaper] = useState<'A4' | 'A3'>('A4'), ok = Number(from) >= 1 && Number(to) <= max && Number(from) <= Number(to);
  return <Sheet title="In bảng công" note={monthTitle(month)} open onClose={onClose}><div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5"><div className="grid grid-cols-2 gap-4"><Field label="Từ ngày" type="number" min={1} max={max} value={from} onChange={(e) => setFrom(e.target.value)} /><Field label="Đến ngày" type="number" min={1} max={max} value={to} onChange={(e) => setTo(e.target.value)} error={ok ? undefined : `Chọn từ 1 đến ${max}`} /></div><p className="text-mo">Cột tổng hợp luôn tính cho cả tháng.</p>
    <div><p className="mb-1.5 font-medium">Dạng tệp</p><Segment label="Dạng tệp" value={as} onChange={setAs} options={[{ id: 'pdf', label: 'PDF để in' }, { id: 'docx', label: 'Word' }, { id: 'xlsx', label: 'Excel' }]} /></div>{as !== 'xlsx' && <><div><p className="mb-1.5 font-medium">Khổ giấy</p><Segment label="Khổ giấy" value={paper} onChange={setPaper} options={[{ id: 'A4', label: 'A4, hai phần' }, { id: 'A3', label: 'A3, một bảng' }]} /></div><Check label="In kèm ghi chú từng ngày" checked={notes} onChange={(e) => setNotes(e.target.checked)} className="-mx-2" /></>}</div>
    <div className="flex justify-end gap-2 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"><Button onClick={onClose}>Đóng</Button><a href={ok ? url(as, `&from=${from}&to=${to}&notes=${notes ? 1 : 0}&paper=${paper}`) : undefined} aria-disabled={!ok} target={as === 'pdf' ? '_blank' : undefined} rel="noreferrer" className={buttonClass('primary', ok ? undefined : 'pointer-events-none opacity-55')}>{as === 'pdf' ? 'Mở bản in' : 'Tải về'}</a></div></Sheet>;
}
export function SheetActions({ x, me }: { x: TimeSheet; me: Me }) {
  const look = x.rows.filter(needsLook).length, { start, ui } = useMonthAction(x.month, [x.unit.id], look > 0 ? <p className="font-medium text-canh">Còn {look} người cần xem lại.</p> : null), [log, setLog] = useState(false), own = me.access['time.edit'], mine = own === 'ALL' || !!own?.includes(x.unit.id), main = x.canClose ? (x.state === 'LOCKED' ? null : 'lock') : mine && x.state === 'OPEN' ? 'send' : null;
  const item = (icon: ReactNode, text: string, go: () => void) => <DropdownMenu.Item className={menuRow} onSelect={go}>{icon}{text}</DropdownMenu.Item>;
  return <><ExportMenu month={x.month} unitIds={[x.unit.id]} me={me} />{main && <Button kind="primary" onClick={() => start(main)}>{main === 'lock' ? <Lock size={17} aria-hidden /> : <Send size={17} aria-hidden />}{main === 'lock' ? 'Khoá bảng' : 'Nộp bảng'}</Button>}
    <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>{item(<History size={17} aria-hidden />, 'Nhật ký tháng này', () => setLog(true))}{mine && x.canClose && x.state === 'OPEN' && item(<Send size={17} aria-hidden />, 'Nộp bảng', () => start('send'))}{mine && x.state === 'SENT' && item(<Undo2 size={17} aria-hidden />, 'Rút lại để sửa', () => start('withdraw'))}{x.canClose && x.state === 'SENT' && item(<Undo2 size={17} aria-hidden />, 'Trả lại cho khoa', () => start('return'))}{x.canClose && x.state === 'LOCKED' && item(<LockOpen size={17} aria-hidden />, 'Mở khoá', () => start('unlock'))}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
    {ui}{log && <Log unitId={x.unit.id} month={x.month} name={x.unit.name} onClose={() => setLog(false)} />}</>;
}
function Log({ unitId, month, name, onClose }: { unitId: number; month: string; name: string; onClose: () => void }) {
  const { data, error, refetch } = useQuery(timeLogQuery(unitId, month));
  return <Sheet title="Nhật ký bảng công" note={`${name}, ${monthTitle(month).toLowerCase()}`} open onClose={onClose}><div className="min-h-0 flex-1 overflow-y-auto">{error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải nhật ký" /> : data.length ? <ol>{data.map((l) => <li key={l.id} className="border-b border-vien px-4 py-3 sm:px-5"><p className="text-sm text-mo">{when(l.at)}, {l.who || 'Hệ thống'}</p><p className="break-words">{l.summary}</p></li>)}</ol> : <p className="p-8 text-center text-mo">Tháng này chưa có thay đổi nào.</p>}</div></Sheet>;
}
