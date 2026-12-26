/** Các việc của cả tuần: lập, công bố, chốt, in, nhật ký. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronDown, FileSpreadsheet, FileText, History, Lock, LockOpen, Pencil, Printer, Send, Settings2, Trash2, MoreHorizontal } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { WeekInput, type DutyBoard, type Me } from '@qlbs/contracts';
import { addDays, weekNo } from '@qlbs/rules';
import { FormSheet, Sheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Alert, Area, Button, Check, Confirm, Failed, Field, Loading, Tag, buttonClass, menuBox, menuRow, when } from '../../components/ui.tsx';
import { HttpError, api, refresh } from '../../lib/api.ts';
import { logQuery, weekTitle } from '../../lib/duty.ts';
import { can } from '../../lib/nav.ts';

const local = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 16), toIso = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : '');
const print = (id: number, as: string) => `/api/duty/weeks/${id}/print?as=${as}`;
export function PrintMenu({ week, me }: { week: number; me: Me }) {
  return (
    <div className="flex">
      <a href={print(week, 'pdf')} target="_blank" rel="noreferrer" className={buttonClass('plain', 'rounded-r-none max-sm:hidden')}><Printer size={17} aria-hidden />In</a>
      <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Tuỳ chọn in" className={buttonClass('plain', 'px-2 max-sm:px-3 sm:rounded-l-none sm:border-l-0')}><Printer size={17} className="sm:hidden" aria-hidden /><ChevronDown size={17} className="max-sm:hidden" aria-hidden /></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
          <DropdownMenu.Item asChild className={menuRow}><a href={print(week, 'pdf')} target="_blank" rel="noreferrer"><Printer size={17} aria-hidden />In lịch tuần</a></DropdownMenu.Item>
          <DropdownMenu.Item asChild className={menuRow}><a href={print(week, 'docx')}><FileText size={17} aria-hidden />Tải bản Word</a></DropdownMenu.Item>
          <DropdownMenu.Item asChild className={menuRow}><a href={print(week, 'xlsx')}><FileSpreadsheet size={17} aria-hidden />Tải bản Excel</a></DropdownMenu.Item>
          {can(me, 'settings.edit') && <><DropdownMenu.Separator className="my-1 h-px bg-vien" /><DropdownMenu.Item asChild className={menuRow}><Link to="/quan-tri/cau-hinh"><Settings2 size={17} aria-hidden />Sửa tiêu đề, người ký</Link></DropdownMenu.Item></>}
        </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
    </div>
  );
}
export const StateTag = ({ week }: { week: NonNullable<DutyBoard['week']> }) => week.state === 'DRAFT' ? <Tag>Bản nháp</Tag> : week.locked ? <Tag tone="mo">Đã chốt</Tag> : <Tag tone="tot">Đã công bố</Tag>;

export function WeekActions({ b, me, onGone }: { b: DutyBoard; me: Me; onGone: () => void }) {
  const w = b.week!, [box, setBox] = useState<'open' | 'lock' | 'unlock' | 'delete' | 'edit' | 'log' | null>(null), [reason, setReason] = useState(''), [lockAt, setLockAt] = useState(''), [ask, setAsk] = useState('');
  const shut = () => { setBox(null); setReason(''); setAsk(''); act.reset(); };
  const act = useMutation({
    mutationFn: (a: { kind: 'open' | 'lock' | 'unlock' | 'delete'; anyway?: boolean }) => (a.kind === 'delete' ? api(null, `/duty/weeks/${w.id}?reason=${encodeURIComponent(reason)}`, undefined, 'DELETE') : api(null, `/duty/weeks/${w.id}/state`, { action: a.kind, reason, anyway: a.anyway ?? false, ...(a.kind === 'unlock' ? { lockAt: toIso(lockAt) || undefined } : {}) })) as Promise<{ message: string }>,
    onSuccess: async (_, a) => { shut(); await refresh('duty'); if (a.kind === 'delete') onGone(); }, onError: (e) => { if (e instanceof HttpError && e.fields.anyway) setAsk(e.message); },
  });
  const start = (k: 'unlock') => { setLockAt(local(new Date(Date.now() + 86_400_000).toISOString())); setBox(k); }, item = (icon: React.ReactNode, label: string, go: () => void) => <DropdownMenu.Item className={menuRow} onSelect={go}>{icon}{label}</DropdownMenu.Item>;
  return (
    <>
      <PrintMenu week={w.id} me={me} />
      {b.canRun && w.state === 'DRAFT' && <Button kind="primary" onClick={() => setBox('open')}><Send size={17} aria-hidden />Công bố</Button>}
      {b.canRun && w.state !== 'DRAFT' && !w.locked && <Button kind="primary" onClick={() => setBox('lock')}><Lock size={17} aria-hidden />Chốt lịch</Button>}
      {b.canArrange && <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
        {item(<History size={17} aria-hidden />, 'Nhật ký thay đổi', () => setBox('log'))}
        {b.canRun && item(<Pencil size={17} aria-hidden />, 'Mốc chốt, ghi chú', () => setBox('edit'))}
        {b.canRun && w.locked && item(<LockOpen size={17} aria-hidden />, 'Mở chốt', () => start('unlock'))}
        {b.canRun && item(<Trash2 size={17} aria-hidden />, 'Xoá lịch tuần này', () => setBox('delete'))}
      </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
      <Confirm open={box === 'open'} onOpenChange={(v) => { if (!v) shut(); }} title="Công bố lịch tuần này?" action={ask ? 'Vẫn công bố' : 'Công bố'} busy={act.isPending} error={ask ? undefined : act.error?.message} text={<><p>Mọi người sẽ xem được lịch và từng bác sĩ nhận thông báo ca khám của mình.</p>{(ask || w.missing > 0) && <p className="font-medium text-canh">Còn {w.missing} ô chưa đủ người.</p>}</>} onConfirm={() => act.mutate({ kind: 'open', anyway: w.missing > 0 })} />
      <Confirm open={box === 'lock'} onOpenChange={(v) => { if (!v) shut(); }} title="Chốt lịch ngay?" action="Chốt lịch" busy={act.isPending} error={act.error?.message} text={<p>Sau khi chốt, các khoa muốn đổi người phải gửi yêu cầu. Nếu không chốt tay, lịch tự chốt lúc {when(w.lockAt)}.</p>} onConfirm={() => act.mutate({ kind: 'lock' })} />
      <Confirm open={box === 'unlock'} onOpenChange={(v) => { if (!v) shut(); }} title="Mở chốt lịch" action="Mở chốt" busy={act.isPending} error={act.error?.message} text={<p>Các khoa sửa được lịch cho tới mốc chốt mới. Nếu chỉ đổi một vài người, bạn sửa thẳng trên lịch mà không cần mở chốt.</p>} onConfirm={() => act.mutate({ kind: 'unlock' })}><Field label="Chốt lại lúc" type="datetime-local" value={lockAt} onChange={(e) => setLockAt(e.target.value)} /><Area label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Confirm>
      <Confirm open={box === 'delete'} onOpenChange={(v) => { if (!v) shut(); }} title={`Xoá lịch ${weekTitle(b.startDay).toLowerCase()}?`} action="Xoá lịch" danger busy={act.isPending} error={act.error?.message} text={<p>{w.posts} ô và mọi lượt xếp trong tuần sẽ mất, không lấy lại được từ đây.{w.state !== 'DRAFT' && ' Bác sĩ có ca sẽ nhận thông báo huỷ.'}</p>} onConfirm={() => act.mutate({ kind: 'delete' })}>{w.state !== 'DRAFT' && <Area label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Confirm>
      {box === 'edit' && <FormSheet title="Mốc chốt, ghi chú" note={weekTitle(b.startDay)} schema={WeekInput} path={`/duty/weeks/${w.id}`} method="PUT" initial={{ lockAt: w.lockAt, note: w.note, updatedAt: w.updatedAt }} onClose={shut} onSaved={async () => { await refresh('duty'); shut(); }}>{({ v, set, err }) => <><Field label="Tự chốt lúc" type="datetime-local" value={v.lockAt ? local(v.lockAt) : ''} onChange={(e) => set({ lockAt: toIso(e.target.value) })} error={err.lockAt} hint="Tới giờ này lịch đã công bố sẽ tự chốt" disabled={w.locked} /><Area label="Ghi chú cho người xếp lịch" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} rows={4} /></>}</FormSheet>}
      {box === 'log' && <LogSheet id={w.id} title={weekTitle(b.startDay)} onClose={shut} />}
    </>
  );
}
function LogSheet({ id, title, onClose }: { id: number; title: string; onClose: () => void }) {
  const { data, error, refetch } = useQuery(logQuery(id));
  return <Sheet title="Nhật ký thay đổi" note={title} open onClose={onClose}>{error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải nhật ký" /> : <ol className="min-h-0 flex-1 overflow-y-auto">{data.map((l) => <li key={l.id} className="border-b border-vien px-5 py-2.5"><p>{l.summary}</p><p className="text-sm text-mo">{l.who}, {when(l.at)}</p>{l.reason && <p className="text-sm">Lý do: {l.reason}</p>}</li>)}{!data.length && <li className="px-5 py-8 text-center text-mo">Chưa có thay đổi nào.</li>}</ol>}</Sheet>;
}

/** Tuần chưa có lịch: chép từ tuần gần nhất là cách nhanh nhất. */
export function NewWeek({ b }: { b: DutyBoard }) {
  const from = b.weeks.find((w) => w.startDay < b.startDay) ?? b.weeks[0], [people, setPeople] = useState(true), [src, setSrc] = useState(from?.id ?? 0);
  const make = useMutation({ mutationFn: (copy: boolean) => api(null, '/duty/weeks', { startDay: b.startDay, copyFrom: copy ? src : null, withPeople: copy && people }) as Promise<{ message: string; warnings: string[] }>, onSuccess: () => refresh('duty') });
  if (!b.canRun) return <div className="khoi grid min-h-60 place-items-center p-6 text-center"><p className="text-mo">{b.canArrange ? 'Tuần này chưa lập lịch. Phòng Kế hoạch tổng hợp lập xong bạn sẽ xếp được người của khoa.' : 'Lịch khám tuần này chưa công bố.'}</p></div>;
  return (
    <div className="khoi p-5 sm:p-6"><h2 className="text-lg font-semibold">Tuần {weekNo(b.startDay).week} chưa có lịch</h2>
      {from ? <div className="mt-4 flex max-w-xl flex-col gap-3"><label className="flex flex-wrap items-center gap-2.5">Chép từ<Select value={src} onChange={(e) => setSrc(Number(e.target.value))} className="h-11 min-w-0 flex-1 rounded-md border border-vien-o bg-mat px-2.5 lg:h-9">{b.weeks.slice(0, 30).map((w) => <option key={w.id} value={w.id}>{weekTitle(w.startDay)}</option>)}</Select></label>
        <Check label="Chép cả người đã xếp" note="Ai đã nghỉ việc sẽ được bỏ ra. Ai đang chấm phép, ốm, công tác ở tuần mới vẫn giữ và được liệt kê lại" checked={people} onChange={(e) => setPeople(e.target.checked)} className="-mx-2" />
        <div className="flex flex-wrap gap-2"><Button kind="primary" busy={make.isPending && make.variables} onClick={() => make.mutate(true)}>Chép sang tuần này</Button><Button busy={make.isPending && !make.variables} onClick={() => make.mutate(false)}>Lập tuần trống</Button></div></div>
        : <div className="mt-3"><p className="mb-3 max-w-prose text-mo">Lập tuần trống sẽ mở mọi phòng đang dùng, theo buổi, từ {weekTitle(b.startDay).split(', ')[1]}.</p><Button kind="primary" busy={make.isPending} onClick={() => make.mutate(false)}>Lập tuần trống</Button></div>}
      {make.error && <div className="mt-3"><Alert>{make.error.message}</Alert></div>}
    </div>
  );
}
export const weekStep = (start: string, n: number) => addDays(start, n * 7);
