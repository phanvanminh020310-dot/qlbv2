import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import type { ChangeItem } from '@qlbs/contracts';
import { PersonPick } from '../../components/person-pick.tsx';
import { Alert, Area, Button, Check, Confirm, Failed, Loading, PageHeader, Pager, Segment, Tag, cx, when } from '../../components/ui.tsx';
import { HttpError, api, refresh } from '../../lib/api.ts';
import { changesQuery, doctorsQuery, slotName } from '../../lib/duty.ts';
import { Chosen } from './change-form.tsx';

const STATE = { PEER: ['Chờ người nhận trả lời', 'canh'], REVIEW: ['Chờ duyệt', 'canh'], DONE: ['Đã đổi', 'tot'], REJECTED: ['Không duyệt', 'gap'], CANCELLED: ['Đã rút', 'mo'] } as const;
const title = (c: ChangeItem) => c.kind === 'SWAP' ? `${c.out} đổi ca với ${c.in}` : c.kind === 'GIVE' ? `${c.out} nhường ca cho ${c.in}` : c.in ? `${c.in} thay ${c.out}` : `${c.out} cần người thay`;
type Act = ChangeItem['can'][number];
export function ChangesPage() {
  const { id } = useSearch({ from: '/khung/lich-kham/doi-lich' }), [show, setShow] = useState<'open' | 'done'>('open'), [page, setPage] = useState(1), { data, error, refetch } = useQuery(changesQuery(show, page)), [box, setBox] = useState<{ c: ChangeItem; act: Act } | null>(null);
  const quick = useMutation({ mutationFn: (v: { id: number; action: Act }) => api(null, `/duty/changes/${v.id}`, { action: v.action }) as Promise<{ message: string }>, onSettled: () => refresh('duty', 'notices') });
  const button = (c: ChangeItem, a: Act) => ({
    accept: <Button key={a} kind="primary" busy={quick.isPending && quick.variables?.id === c.id} onClick={() => quick.mutate({ id: c.id, action: 'accept' })}>Đồng ý nhận</Button>, decline: <Button key={a} onClick={() => setBox({ c, act: a })}>Không nhận</Button>,
    approve: <Button key={a} kind="primary" onClick={() => setBox({ c, act: a })}>{c.kind === 'REPLACE' && !c.inId ? 'Chọn người thay' : 'Duyệt'}</Button>, reject: <Button key={a} onClick={() => setBox({ c, act: a })}>Từ chối</Button>, cancel: <Button key={a} kind="quiet" onClick={() => setBox({ c, act: a })}>Rút lại</Button>,
  })[a];
  return (
    <>
      <PageHeader title="Đổi lịch"><Segment label="Lọc yêu cầu" value={show} onChange={(v) => { setShow(v); setPage(1); }} options={[{ id: 'open', label: 'Đang chờ' }, { id: 'done', label: 'Đã xong' }]} /></PageHeader>
      {quick.error && <Alert>{quick.error.message}</Alert>}
      {error && !data ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải yêu cầu đổi lịch" /> : !data.items.length ? <div className="khoi p-8 text-center"><p className="font-medium">{show === 'open' ? 'Không có yêu cầu nào đang chờ.' : 'Chưa có yêu cầu nào.'}</p><p className="mt-1 text-mo">Muốn đổi ca, mở Lịch tuần, chọn ô có tên mình rồi bấm Đổi.</p></div>
        : <div className="khoi"><ul>{data.items.map((c) => <li key={c.id} className={cx('grid gap-x-6 gap-y-2 border-b border-vien px-4 py-3.5 last:border-0 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center', c.id === id && 'bg-chinh-nhat/50')}>
          <div><p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{title(c)}</span><Tag tone={STATE[c.state][1]}>{STATE[c.state][0]}</Tag>{c.urgent && c.decidedAt === null && <Tag tone="gap">Gấp</Tag>}</p><p>{slotName(c.slot)}{c.other && <> đổi lấy {slotName(c.other)}</>}</p><p className="text-mo">{c.reason}</p><p className="text-sm text-mo">{c.asker} gửi {when(c.at)}{c.decidedAt && `, ${c.decidedBy} xử lý ${when(c.decidedAt)}`}{c.answer && `: ${c.answer}`}</p></div>
          {c.can.length > 0 && <div className="flex flex-wrap gap-2 lg:justify-end">{c.can.map((a) => button(c, a))}</div>}</li>)}</ul><Pager page={page} pages={Math.ceil(data.total / data.pageSize)} onPage={setPage} /></div>}
      {box && <Answer c={box.c} act={box.act} onClose={() => setBox(null)} />}
    </>
  );
}
function Answer({ c, act, onClose }: { c: ChangeItem; act: Act; onClose: () => void }) {
  const [answer, setAnswer] = useState(''), [inId, setIn] = useState(c.inId), [anyway, setAnyway] = useState(false), { data: doctors = [] } = useQuery(doctorsQuery), ok = act === 'approve';
  const send = useMutation({ mutationFn: () => api(null, `/duty/changes/${c.id}`, { action: act, answer, anyway, ...(ok && c.kind === 'REPLACE' ? { inId } : {}) }) as Promise<{ message: string }>, onSuccess: async () => { await refresh('duty', 'notices'); onClose(); } }), rule = send.error instanceof HttpError && !!send.error.fields.rule;
  return (
    <Confirm open onOpenChange={(v) => { if (!v) onClose(); }} title={{ approve: 'Duyệt đổi lịch', reject: 'Từ chối yêu cầu', decline: 'Không nhận ca này', cancel: 'Rút yêu cầu', accept: '' }[act]} action={{ approve: 'Duyệt và sửa lịch', reject: 'Từ chối', decline: 'Không nhận', cancel: 'Rút yêu cầu', accept: '' }[act]} danger={act === 'reject'} busy={send.isPending} error={send.error?.message} onConfirm={() => send.mutate()} text={<><p className="font-medium">{title(c)}</p><p>{slotName(c.slot)}{c.other && <> đổi lấy {slotName(c.other)}</>}</p></>}>
      {ok && c.kind === 'REPLACE' && (inId ? <Chosen label="Người thay" name={doctors.find((d) => d.id === inId)?.name ?? c.in} onClear={() => { setIn(null); send.reset(); }} /> : <PersonPick label="Người thay" autoFocus items={doctors.filter((d) => d.id !== c.outId).map((d) => ({ id: d.id, name: d.name, note: d.unit }))} onPick={setIn} />)}
      {rule && <Check label="Vẫn duyệt dù vướng quy định" note="Cần quyền điều hành lịch và phải ghi lý do" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} className="-mx-2" />}
      {act !== 'cancel' && <Area label={act === 'reject' ? 'Lý do từ chối' : 'Lời nhắn (không bắt buộc)'} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={500} />}
    </Confirm>
  );
}
