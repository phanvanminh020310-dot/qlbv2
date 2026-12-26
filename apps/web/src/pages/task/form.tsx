import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { NewTask, TaskInput, type TaskDetail } from '@qlbs/contracts';
import { TASK_LEVELS, addDays, today, weekday, type TaskLevel, type TaskRepeat } from '@qlbs/rules';
import { DayField, HolderPick, ManyPick, NumField } from '../../components/picks.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { upload } from '../../components/talk.tsx';
import { Area, Check, Field, Pick, Segment } from '../../components/ui.tsx';
import { meQuery } from '../../lib/api.ts';
import { namesQuery } from '../../lib/asset.ts';
import { fromLocal, matesQuery, toLocal } from '../../lib/task.ts';
import { FilePick } from './act.tsx';

type Form = Omit<NewTask, 'steps' | 'labels'> & { steps: string[]; labels: string[]; assigneeId: number | null; updatedAt?: string };
const lines = (s: string) => s.split('\n');
/** Hạn: bấm nhanh các mốc thường dùng, giờ mặc định là cuối giờ làm việc. */
function Due({ value, onChange, error }: { value: string | null; onChange: (v: string | null) => void; error?: string }) {
  const now = today(), time = toLocal(value).slice(11) || '16:30', month = `${now.slice(0, 7)}-01`, end = addDays(`${addDays(month, 32).slice(0, 7)}-01`, -1), friday = addDays(now, (5 - weekday(now) + 7) % 7);
  return <div><Field type="datetime-local" label="Hạn xong" value={toLocal(value)} error={error} onChange={(e) => onChange(fromLocal(e.target.value))} /><div className="mt-1.5 flex flex-wrap gap-1.5">{([['Hôm nay', now], ['Ngày mai', addDays(now, 1)], ['Thứ Sáu', friday], ['Cuối tháng', end]] as const).map(([l, d]) => <button key={l} type="button" onClick={() => onChange(fromLocal(`${d}T${time}`))} className="min-h-11 rounded-md bg-chim px-2.5 hover:bg-chinh-nhat lg:min-h-8">{l}</button>)}{value && <button type="button" onClick={() => onChange(null)} className="min-h-11 px-2 text-mo underline underline-offset-2 lg:min-h-8">Bỏ hạn</button>}</div></div>;
}
export function TaskForm({ task: d, parent, copy, onClose, onSaved }: { task?: TaskDetail; /** Thêm việc con cho việc này. */ parent?: { id: number; title: string }; copy?: TaskDetail; onClose: () => void; onSaved: (r: { message: string; id?: number }) => void | Promise<unknown> }) {
  const me = useSuspenseQuery(meQuery).data!, mates = useQuery(matesQuery), names = useQuery(namesQuery), [files, setFiles] = useState<File[]>([]), s = d ?? copy, give = me.access['task.assign'] !== undefined;
  const initial: Form = { title: s?.title ?? '', body: s?.body ?? '', assigneeIds: copy?.assigneeId ? [copy.assigneeId] : give ? [] : [me.id], assigneeId: s?.assigneeId ?? null, reviewerId: s?.reviewerId ?? null, helpers: s?.helpers.map((x) => x.id) ?? [], followers: s?.followers.map((x) => x.id) ?? [], startOn: d?.startOn ?? null, dueAt: d?.dueAt ?? null, level: s?.level ?? 'NORMAL', labels: s?.labels ?? [], repeat: s?.repeat ?? null, parentId: parent?.id ?? null, steps: copy?.steps.map((x) => x.text) ?? [], draft: false, ...(d ? { updatedAt: d.updatedAt } : {}) };
  const [more, setMore] = useState(!!s && !!(s.helpers.length || s.followers.length || s.labels.length || s.repeat || s.startOn || s.reviewerId)), people = (names.data ?? []).map((x) => ({ id: x.id, name: x.name, note: x.unit }));
  return <FormSheet<Form> wide title={d ? `Sửa việc ${d.code}` : parent ? 'Thêm việc con' : 'Thêm việc'} note={parent?.title ?? undefined} initial={initial} schema={d ? TaskInput : NewTask} path={d ? `/tasks/${d.id}` : '/tasks'} method={d ? 'PUT' : 'POST'} save={(v) => (d ? 'Lưu' : v.draft ? 'Lưu nháp' : v.assigneeIds.length === 1 && v.assigneeIds[0] === me.id ? 'Thêm việc' : v.assigneeIds.length > 1 ? `Giao cho ${v.assigneeIds.length} người` : 'Giao việc')} onClose={onClose}
    onSaved={async (r) => { let bad = ''; for (const id of (r as { ids?: number[] }).ids ?? []) await upload('task', id, files).catch((e: Error) => { bad = e.message; }); await onSaved(bad ? { ...r, message: `${r.message}, nhưng tệp chưa đính kèm được: ${bad}` } : r); }}>{({ v, set, err }) => {
    const r = v.repeat, step = (p: Partial<TaskRepeat>) => set({ repeat: { every: 'DAY', step: 1, until: null, ...r, ...p } });
    return <>
      <Field label="Tên việc" autoFocus={!d} value={v.title} error={err.title} onChange={(e) => set({ title: e.target.value })} />
      {d ? <HolderPick label="Người làm" value={v.assigneeId} name={d.assignee} error={err.assigneeId ?? err.assigneeIds} placeholder="Gõ tên" onChange={(assigneeId) => set({ assigneeId })} />
        : give && <ManyPick label="Người làm" items={(mates.data ?? []).map((m) => ({ id: m.id, name: m.name, note: `${m.unit ? `${m.unit}, ` : ''}${m.open ? `đang có ${m.open} việc${m.late ? `, ${m.late} trễ` : ''}` : 'chưa có việc'}` }))} value={v.assigneeIds} onChange={(assigneeIds) => set({ assigneeIds })} empty="Gõ tên" error={err.assigneeIds} hint={v.assigneeIds.length > 1 ? 'Mỗi người nhận một việc riêng và báo xong riêng. Muốn làm chung một việc thì thêm người phối hợp.' : undefined} />}
      <div className="grid items-start gap-4 sm:grid-cols-2"><Due value={v.dueAt} error={err.dueAt} onChange={(dueAt) => set({ dueAt })} /><div><p className="mb-1.5 font-medium">Mức độ</p><Segment<TaskLevel> label="Mức độ" value={v.level} options={(Object.keys(TASK_LEVELS) as TaskLevel[]).map((id) => ({ id, label: TASK_LEVELS[id] }))} onChange={(level) => set({ level })} /></div></div>
      <Area label="Nội dung" rows={4} value={v.body} error={err.body} onChange={(e) => set({ body: e.target.value })} />
      {!d && <Area label="Các bước cần làm" rows={3} hint="Mỗi dòng là một bước để đánh dấu dần. Để trống nếu không cần." value={v.steps.join('\n')} error={Object.entries(err).find(([k]) => k.startsWith('steps'))?.[1]} onChange={(e) => set({ steps: lines(e.target.value) })} onBlur={() => { const l = v.steps.map((x) => x.trim()).filter(Boolean); if (l.length !== v.steps.length) set({ steps: l }); }} />}
      {!d && <FilePick files={files} onChange={setFiles} />}
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-11 items-center self-start text-chinh-chu underline underline-offset-2 lg:min-h-9">{more ? 'Thu gọn phần dưới' : 'Thêm người phối hợp, người duyệt, lặp lại, nhãn'}</button>
      {more && <><div className="grid items-start gap-4 sm:grid-cols-2"><ManyPick label="Người phối hợp" items={people} value={v.helpers} onChange={(helpers) => set({ helpers })} empty="Gõ tên" error={err.helpers} hint="Cùng đánh dấu bước, trao đổi, đính kèm tệp" /><ManyPick label="Người theo dõi" items={people} value={v.followers} onChange={(followers) => set({ followers })} empty="Gõ tên" error={err.followers} hint="Được báo khi việc xong hoặc huỷ" /></div>
        <div className="grid items-start gap-4 sm:grid-cols-2"><HolderPick label="Người duyệt" value={v.reviewerId} error={err.reviewerId} placeholder="Gõ tên, để trống thì người giao duyệt" onChange={(reviewerId) => set({ reviewerId })} /><DayField label="Bắt đầu từ ngày" value={v.startOn} error={err.startOn} onChange={(startOn) => set({ startOn })} /></div>
        <div className="grid items-start gap-4 sm:grid-cols-3"><Pick label="Lặp lại" value={r?.every ?? ''} error={err.repeat} onChange={(e) => (e.target.value ? step({ every: e.target.value as TaskRepeat['every'] }) : set({ repeat: null }))}><option value="">Không lặp</option><option value="DAY">Theo ngày</option><option value="WEEK">Theo tuần</option><option value="MONTH">Theo tháng</option></Pick>{r && <><NumField label={`Cách mấy ${{ DAY: 'ngày', WEEK: 'tuần', MONTH: 'tháng' }[r.every]}`} min={1} max={60} value={r.step} error={err['repeat.step']} onChange={(n) => step({ step: n })} /><DayField label="Đến hết ngày" value={r.until} error={err['repeat.until']} onChange={(until) => step({ until })} /></>}</div>{r && <p className="-mt-2 text-mo">Xong kỳ này thì phần mềm tự mở việc cho kỳ sau.</p>}
        <Field label="Nhãn" hint="Cách nhau bằng dấu phẩy, ví dụ: Bảo hiểm, Đấu thầu" value={v.labels.join(',')} error={Object.entries(err).find(([k]) => k.startsWith('labels'))?.[1]} onChange={(e) => set({ labels: e.target.value ? e.target.value.split(',') : [] })} onBlur={() => set({ labels: [...new Set(v.labels.map((x) => x.trim()).filter(Boolean))] })} /></>}
      {!d && give && <Check label="Lưu nháp, chưa giao" checked={v.draft} onChange={(e) => set({ draft: e.target.checked })} />}
    </>; }}</FormSheet>;
}
