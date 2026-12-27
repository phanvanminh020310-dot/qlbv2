/** Khung chi tiết một phòng trong một ngày: xem, xếp người, mở phòng, tự nhận ca. */
import { useMutation } from '@tanstack/react-query';
import { ArrowLeftRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DutyBoard, Me } from '@qlbs/contracts';
import { blocked } from '@qlbs/rules';
import { PersonPick, type PickItem } from '../../components/person-pick.tsx';
import { Part } from '../../components/side.tsx';
import { Alert, Button, Check, Confirm, Segment, Tag } from '../../components/ui.tsx';
import { HttpError, api, refresh } from '../../lib/api.ts';
import { fixedHint, type BoardIndex } from '../../lib/duty.ts';
import { ChangeForm } from './change-form.tsx';
import type { Change } from './edit.tsx';

const SOURCE = { ARRANGED: '', SELF: 'tự nhận', SWAP: 'đổi ca', REPLACED: 'thay người', ADJUSTED: 'điều chỉnh' };
export function CellPanel({ b, x, me, roomId, day, edit, busy, days }: { b: DutyBoard; x: BoardIndex; me: Me; roomId: number; day: string; edit: (c: Change) => void; busy: boolean; days: string[] }) {
  const posts = x.cells.get(`${roomId}|${day}`) ?? [], week = b.week!, [part, setPart] = useState(0), [form, setForm] = useState<{ postId: number; outId: number } | null>(null);
  const targets = part && posts.some((p) => p.id === part) ? posts.filter((p) => p.id === part) : posts, past = posts.length > 0 && posts.every((p) => x.posts.get(p.id)!.start <= Date.now()), frozen = week.locked || (past && week.state !== 'DRAFT'), may = b.canArrange && (!frozen || b.canRun);
  const items = useMemo<PickItem[]>(() => {
    if (!may || !targets.length) return [];
    const rank = { ok: 0, warn: 1, stop: 2 };
    return b.people.filter((u) => u.mine && u.active && u.doctor).flatMap((u) => {
      const need = targets.filter((p) => !p.who.some((w) => w.id === u.id)); if (!need.length) return [];
      const bad = need.flatMap((p) => x.check(p.id, u)), stop = blocked(bad), n = new Set((x.byPerson.get(u.id) ?? []).filter((p) => p.id > 0).map((p) => `${p.day}|${p.shiftId}`)).size;
      const state = stop.length ? 'stop' as const : bad.length ? 'warn' as const : 'ok' as const, first = (stop[0] ?? bad[0])?.text;
      return [{ state, item: { id: u.id, name: u.name, note: first ?? `${u.unit}${n ? `, ${n} ca` : ''}`, ...(state === 'stop' ? { tone: 'gap' as const, off: !b.canRun } : state === 'warn' ? { tone: 'canh' as const } : {}) } }];
    }).sort((p, q) => rank[p.state] - rank[q.state] || p.item.name.localeCompare(q.item.name, 'vi')).map((r) => r.item);
  }, [b, x, targets, may]);
  /** Ai được xin đổi ở ca nào: chính mình, hoặc người xếp lịch xin cho bác sĩ khoa mình. Nút Đổi và câu hướng dẫn dùng chung. */
  const ask = (start: number, id: number) => week.state !== 'DRAFT' && start > Date.now() && (id === me.id || (b.canArrange && !may && !!x.person.get(id)?.mine));
  const hint = !may && (b.canArrange || posts.some((p) => p.who.some((w) => w.id === me.id))) ? fixedHint(posts.map((p) => ({ start: x.posts.get(p.id)!.start, startTime: x.shift.get(p.shiftId)!.startTime, day: p.day, who: p.who.map((w) => w.id) })), week.locked, ask) : null;
  const self = useMutation({ mutationFn: (v: { id: number; on: boolean }) => api(null, `/duty/posts/${v.id}/self`, { on: v.on }) as Promise<{ message: string }>, onSettled: () => refresh('duty') });
  return (
    <>
      {posts.length === 0 && <p className="px-4 py-4 text-mo">Phòng này không mở trong ngày.</p>}
      {posts.map((p) => {
        const s = x.shift.get(p.shiftId)!, full = p.who.length >= p.need, start = x.posts.get(p.id)!.start, mine = p.who.find((w) => w.id === me.id), open = start > Date.now();
        return (
          <Part key={p.id} title={`${s.name}, ${s.startTime} đến ${s.endTime}`} action={<Tag tone={full ? 'tot' : 'canh'}>{p.who.length}/{p.need} người</Tag>}>
            {p.note && <p className="mb-2 text-mo">{p.note}</p>}
            {p.who.length > 0 && <ul className="flex flex-col">{p.who.map((w) => { const u = x.person.get(w.id), warn = b.canArrange && u ? x.check(p.id, u, [p.id]).filter((q) => q.code !== 'OTHER_UNIT') : []; return (
              <li key={w.id} className="flex min-h-11 items-center gap-2 lg:min-h-9"><div className="min-w-0 flex-1"><p className="font-medium">{u?.name ?? 'Người đã xoá'}</p><p className="text-sm text-mo">{[u?.unit, SOURCE[w.source], w.note].filter(Boolean).join(', ')}</p>{warn.length > 0 && <p className="text-sm text-canh">{warn.map((q) => q.text).join('. ')}</p>}</div>
                {may && u?.mine && <button type="button" disabled={busy} onClick={() => edit({ remove: [{ postId: p.id, personId: w.id }], add: [] })} aria-label={`Bỏ ${u.name} khỏi ${s.name}`} className="grid size-11 place-items-center rounded-md text-mo hover:bg-gap-nhat hover:text-gap lg:size-8"><X size={17} aria-hidden /></button>}
                {ask(start, w.id) && <Button kind="quiet" onClick={() => setForm({ postId: p.id, outId: w.id })}><ArrowLeftRight size={16} aria-hidden />Đổi</Button>}
              </li>); })}</ul>}
            {!p.who.length && <p className="text-mo">Chưa có ai.</p>}
            {b.canSelf && !may && open && !mine && !full && <Button className="mt-2" kind="primary" busy={self.isPending} onClick={() => self.mutate({ id: p.id, on: true })}>Nhận ca này</Button>}
            {b.canSelf && open && mine?.source === 'SELF' && <Button className="mt-2" busy={self.isPending} onClick={() => self.mutate({ id: p.id, on: false })}>Bỏ ca đã nhận</Button>}
          </Part>);
      })}
      {self.error && <div className="px-4 py-3"><Alert>{self.error.message}</Alert></div>}
      {may && posts.length > 0 && <section className="border-b border-vien px-4 py-3.5"><div className="mb-2 flex min-h-8 items-center justify-between gap-3"><h3 className="font-semibold">Xếp thêm bác sĩ</h3>{posts.length > 1 && <Segment label="Xếp vào buổi" value={String(targets.length === posts.length ? 0 : part)} onChange={(v) => setPart(Number(v))} options={[{ id: '0', label: 'Cả ngày' }, ...posts.map((p) => ({ id: String(p.id), label: x.shift.get(p.shiftId)!.name.replace(/^Ca /i, '').replace(/^./, (c) => c.toUpperCase()) }))]} className="max-sm:w-auto" />}</div>
        <PersonPick key={`${roomId}|${day}`} label="Tên bác sĩ" hideLabel items={items} keepOpen autoFocus disabled={busy} onPick={(id) => edit({ remove: [], add: targets.filter((p) => !p.who.some((w) => w.id === id)).map((p) => ({ postId: p.id, personId: id })) })} /></section>}
      {hint && <p className="border-b border-vien px-4 py-3 text-mo">{hint}</p>}
      {b.canRun && <RoomMode b={b} x={x} roomId={roomId} day={day} days={days} />}
      {form && <ChangeForm b={b} x={x} postId={form.postId} outId={form.outId} me={me} onClose={() => setForm(null)} />}
    </>
  );
}

type Mode = 'HALF' | 'WHOLE' | 'CLOSED';
function RoomMode({ b, x, roomId, day, days }: { b: DutyBoard; x: BoardIndex; roomId: number; day: string; days: string[] }) {
  const posts = x.cells.get(`${roomId}|${day}`) ?? [], now: Mode = !posts.length ? 'CLOSED' : posts.some((p) => x.shift.get(p.shiftId)!.span === 'WHOLE') ? 'WHOLE' : 'HALF';
  const [all, setAll] = useState(false), [ask, setAsk] = useState<{ mode: Mode; text: string } | null>(null), [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: (v: { mode: Mode; anyway: boolean }) => api(null, `/duty/weeks/${b.week!.id}/cells`, { ...v, reason, cells: (all ? days : [day]).map((d) => ({ day: d, roomId })) }, 'PUT') as Promise<{ message: string }>,
    onSuccess: async () => { setAsk(null); setReason(''); await refresh('duty'); }, onError: (e, v) => { if (e instanceof HttpError && (e.fields.anyway || e.fields.reason)) setAsk({ mode: v.mode, text: e.message }); },
  });
  const need = useMutation({ mutationFn: (v: { id: number; need: number; note: string }) => api(null, `/duty/posts/${v.id}`, { need: v.need, note: v.note }, 'PUT') as Promise<{ message: string }>, onSuccess: () => refresh('duty') });
  return (
    <Part title="Cách mở phòng">
      <Segment label="Cách mở phòng" value={now} onChange={(m) => { if (m !== now || all) save.mutate({ mode: m, anyway: false }); }} options={[{ id: 'HALF', label: 'Theo buổi' }, { id: 'WHOLE', label: 'Cả ngày' }, { id: 'CLOSED', label: 'Đóng' }]} />
      <Check label="Áp dụng cho cả tuần của phòng này" checked={all} onChange={(e) => setAll(e.target.checked)} className="-mx-2 mt-1" />
      {posts.length > 0 && <label className="mt-1 flex items-center gap-2.5">Số bác sĩ cần mỗi buổi<input type="number" min={1} max={20} defaultValue={posts[0]!.need} key={posts.map((p) => p.need).join()} onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= 20) for (const p of posts) if (p.need !== n) need.mutate({ id: p.id, need: n, note: p.note }); }} className="h-11 w-16 rounded-md border border-vien-o bg-mat px-2 text-center lg:h-8" /></label>}
      {(save.error && !ask) || need.error ? <div className="mt-2"><Alert>{(need.error ?? save.error)!.message}</Alert></div> : null}
      {ask && <Confirm open onOpenChange={(v) => { if (!v) setAsk(null); }} title="Đổi cách mở phòng" text={<p>{ask.text}</p>} action="Đổi" danger busy={save.isPending} onConfirm={() => save.mutate({ mode: ask.mode, anyway: true })}><label className="flex flex-col gap-1.5 font-medium">Lý do<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="h-11 rounded-md border border-vien-o bg-mat px-3 font-normal" /></label></Confirm>}
    </Part>
  );
}
