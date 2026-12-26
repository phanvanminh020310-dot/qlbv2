import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Columns3, Download, List, Plus, Repeat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TaskQuery, type TaskDetail, type TaskItem, type TaskShow } from '@qlbs/contracts';
import { TASK_COLUMNS, addDays, today, type TaskAct } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { UnitOptions } from '../../components/picks.tsx';
import { Split, useWide } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Failed, Loading, PageHeader, SearchBox, Segment, Tag, Toast, box, buttonClass, cx } from '../../components/ui.tsx';
import { refresh, unitsQuery } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';
import { tasksQuery, vnDay } from '../../lib/task.ts';
import { ActDialog, doAct, quick } from './act.tsx';
import { Board } from './board.tsx';
import { TaskForm } from './form.tsx';
import { Due, LevelTag, StateTag, TaskPanel } from './panel.tsx';

const SHOWS: { id: TaskShow; label: string }[] = [{ id: 'MINE', label: 'Việc của tôi' }, { id: 'REVIEW', label: 'Chờ tôi duyệt' }, { id: 'GIVEN', label: 'Tôi giao' }, { id: 'FOLLOW', label: 'Theo dõi' }, { id: 'UNIT', label: 'Cả đơn vị' }];
/** Danh sách chia theo hạn để thấy ngay việc nào phải làm trước. */
const bucket = (x: TaskItem, review: boolean) => { if (x.state === 'SENT' && !review) return 'Đã gửi, chờ duyệt'; if (x.late) return 'Quá hạn'; if (!x.dueAt) return 'Chưa đặt hạn'; const d = vnDay(x.dueAt), now = today(); return d <= now ? 'Hôm nay' : d <= addDays(now, 7) ? '7 ngày tới' : 'Sau đó'; };
const Progress = ({ x }: { x: TaskItem }) => { const n = x.steps ? x.stepsDone / x.steps : x.progress / 100; return n || x.steps ? <span className="flex items-center gap-2"><span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-chim"><span className="block h-full bg-tot" style={{ width: `${n * 100}%` }} /></span><span className="text-sm text-mo tabular-nums">{x.steps ? `${x.stepsDone}/${x.steps}` : `${x.progress}%`}</span></span> : null; };
const Marks = ({ x }: { x: TaskItem }) => <>{x.repeats && <Repeat size={14} className="ml-1.5 inline text-mo" aria-label="Việc lặp lại" />}{x.returned && <span className="ml-2"><Tag tone="canh">Làm lại</Tag></span>}{x.level !== 'NORMAL' && <span className="ml-2"><LevelTag l={x.level} /></span>}</>;
export function TasksPage() {
  const search = useSearch({ from: '/khung/cong-viec' }), go = useNavigate({ from: '/cong-viec' }), { mo, ...query } = search, wide = useWide('(min-width: 64rem)'), board = !!search.board && wide, list = useQuery(tasksQuery({ ...query, board: board || undefined })), units = useQuery(unitsQuery), d = list.data, show: TaskShow = search.show ?? d?.show ?? 'MINE';
  const [text, setText] = useState(search.q), [form, setForm] = useState<{ task?: TaskDetail; parent?: TaskDetail; copy?: TaskDetail } | null>(null), [ask, setAsk] = useState<{ x: TaskItem; act: TaskAct } | null>(null), [toast, setToast] = useState('');
  const set = (v: Partial<TaskQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  const done = async (m: string, gone?: boolean) => { setToast(m); if (gone) open(); await refresh('task', 'notices', 'talk'); }, move = useMutation({ mutationFn: (v: { x: TaskItem; act: TaskAct }) => doAct(v.x.id, v.act), onSuccess: (r) => done(r.message), onError: (e) => setToast(e.message) });
  const items = d?.items ?? [], one = items.find((x) => x.id === mo), c = d?.counts, filtered = !!(search.q || search.unitId || search.level || search.label || search.late), review = show === 'REVIEW', { page: _p, board: _b, ...filter } = query;
  const none = search.ended ? 'Chưa có việc nào kết thúc.' : { MINE: 'Bạn không có việc nào đang mở.', REVIEW: 'Không có việc nào chờ bạn duyệt.', GIVEN: 'Bạn chưa giao việc nào đang mở.', FOLLOW: 'Bạn chưa theo dõi việc nào.', UNIT: 'Đơn vị không có việc nào đang mở.' }[show];
  return <>
    <PageHeader title="Công việc" note={d && `${count(d.total)} việc${!search.ended && show === 'MINE' && c?.late ? `, ${count(c.late)} quá hạn` : ''}`}><Segment className="hidden lg:flex" label="Kiểu xem" value={board ? 'B' : 'D'} options={[{ id: 'D', label: <span className="flex items-center gap-1.5"><List size={16} aria-hidden />Danh sách</span> }, { id: 'B', label: <span className="flex items-center gap-1.5"><Columns3 size={16} aria-hidden />Bảng</span> }]} onChange={(v) => set({ board: v === 'B' || undefined, ended: undefined })} /><a className={buttonClass()} href={`/api/tasks/export?${params({ ...filter, show })}`}><Download size={17} aria-hidden />Tải Excel</a><Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />Thêm việc</Button></PageHeader>
    <Segment className="max-w-full self-start" label="Nhóm việc" value={show} options={SHOWS.filter((s) => s.id !== 'UNIT' || d?.canAssign).map((s) => ({ id: s.id, label: c?.[s.id] ? `${s.label} ${count(c[s.id])}` : s.label }))} onChange={(v) => set({ show: v, unitId: undefined, label: undefined })} />
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="col-span-2 lg:w-72" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm việc" placeholder="Tên việc, nội dung, mã việc" />
      {show === 'UNIT' && <Select aria-label="Khoa, phòng" className={cx(box, 'min-w-0 lg:max-w-52', !search.unitId && 'max-lg:hidden')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa</option><UnitOptions units={units.data} keep={search.unitId} /></Select>}
      <Select aria-label="Mức độ" className={cx(box, 'min-w-0', !search.level && 'max-lg:hidden')} value={search.level ?? ''} onChange={(e) => set({ level: (e.target.value || undefined) as TaskQuery['level'] })}><option value="">Mọi mức độ</option><option value="URGENT">Gấp</option><option value="HIGH">Quan trọng</option></Select>
      {(d?.labels.length || search.label) && <Select aria-label="Nhãn" className={cx(box, 'min-w-0 lg:max-w-48', !search.label && 'max-lg:hidden')} value={search.label ?? ''} onChange={(e) => set({ label: e.target.value || undefined })}><option value="">Mọi nhãn</option>{[...new Set([...(d?.labels ?? []), ...(search.label ? [search.label] : [])])].map((l) => <option key={l}>{l}</option>)}</Select>}
      {!search.ended && <label className="flex h-11 items-center gap-2 px-1 lg:h-9"><input type="checkbox" className="size-5 accent-chinh lg:size-[1.125rem]" checked={!!search.late} onChange={(e) => set({ late: e.target.checked || undefined })} />Chỉ việc quá hạn</label>}
      {!board && <label className="flex h-11 items-center gap-2 px-1 lg:h-9"><input type="checkbox" className="size-5 accent-chinh lg:size-[1.125rem]" checked={!!search.ended} onChange={(e) => set({ ended: e.target.checked || undefined, late: undefined })} />Việc đã kết thúc</label>}</div>
    <Split title={one?.code ?? 'Công việc'} note={one?.title} onClose={() => open()} side={mo ? <TaskPanel key={mo} id={mo} onOpen={open} onDone={(m, gone) => void done(m, gone)} onEdit={(task) => setForm({ task })} onSub={(parent) => setForm({ parent })} onCopy={(copy) => setForm({ copy })} /> : null}>
      {board ? list.isPending ? <Loading label="Đang tải công việc" /> : list.error ? <Failed error={list.error} retry={() => void list.refetch()} /> : <div className={cx(list.isPlaceholderData && 'opacity-60')}><Board items={items} opened={mo} onOpen={open} onAct={(x, a) => (quick(a) ? move.mutate({ x, act: a }) : setAsk({ x, act: a }))} /></div>
        : <ServerGrid name="cong-viec" label="Danh sách việc" list={list} loading="Đang tải công việc" path="/tasks" query={{ ...filter, show }} set={set} defs={TASK_COLUMNS} id={(x) => x.id} openId={mo} onOpen={(x) => open(x.id)} section={search.ended ? undefined : (x) => bucket(x, review)}
          narrowed={filtered} onWiden={() => { setText(''); void go({ search: { ...TaskQuery.parse({}), show, ended: search.ended, pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>{none}</p>}
          draw={{ title: (x) => <span className="block"><span className="font-medium break-words">{x.title}</span><Marks x={x} />{x.labels.length + x.subs + x.steps > 0 && <span className="flex flex-wrap items-center gap-x-3 text-sm text-mo">{[...x.labels, x.subs > 0 && `${x.subs} việc con`].filter(Boolean).join(', ')}<Progress x={x} /></span>}</span>, assignee: (x) => x.assignee || <span className="text-mo">Chưa chọn</span>, dueAt: (x) => search.ended ? x.dueAt && new Date(x.dueAt).toLocaleDateString('vi-VN') : <Due x={x} />, state: (x) => <StateTag s={x.state} />, late: (x) => x.late && <span className="font-medium text-gap">Trễ hạn</span>, progress: (x) => <Progress x={x} />, code: (x) => <span className="font-hep whitespace-nowrap">{x.code}</span> }}
          card={(x) => <span className="block"><span className="block font-semibold break-words">{x.title}<Marks x={x} /></span><span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1"><Due x={x} /><span className="min-w-0 truncate text-mo">{show === 'MINE' ? x.assigner !== x.assignee && `${x.assigner} giao` : x.assignee}</span><Progress x={x} /><span className="ml-auto"><StateTag s={x.state} /></span></span></span>} />}
    </Split>
    {form && <TaskForm {...form} onClose={() => setForm(null)} onSaved={async (r) => { setForm(null); if (r.id) open(r.id); await done(r.message); }} />}
    {ask && <ActDialog task={ask.x} act={ask.act} onClose={() => setAsk(null)} onDone={(m) => { setAsk(null); void done(m); }} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
