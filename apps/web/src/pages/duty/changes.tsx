import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import type { ChangeItem } from '@qlbs/contracts';
import { Area, Button, Check, Confirm, Failed, Loading, PageHeader, Pager, Segment, Tag, cx, when } from '../../components/ui.tsx';
import { HttpError, api, meQuery, refresh } from '../../lib/api.ts';
import { changesQuery, slotName } from '../../lib/duty.ts';
import { StandInPick } from './change-form.tsx';

const STATE = { UNIT: ['Chờ khoa chọn người thay', 'canh'], REVIEW: ['Chờ điều hành duyệt', 'canh'], DONE: ['Đã đổi', 'tot'], REJECTED: ['Không duyệt', 'gap'], CANCELLED: ['Đã rút', 'mo'] } as const;
const title = (c: ChangeItem) => c.kind === 'SWAP' ? `${c.out} đổi ca với ${c.in}` : c.kind === 'GIVE' ? `${c.out} nhường ca cho ${c.in}` : c.in ? `${c.in} thay ${c.out}` : `${c.out} cần người thay`;
type Act = ChangeItem['can'][number];
export function ChangesPage() {
  const { id } = useSearch({ from: '/khung/lich-kham/doi-lich' }), [show, setShow] = useState<'open' | 'done'>('open'), [page, setPage] = useState(1), { data, error, refetch } = useQuery(changesQuery(show, page)), [box, setBox] = useState<{ c: ChangeItem; act: Act } | null>(null);
  const button = (c: ChangeItem, a: Act) => ({
    assign: <Button key={a} kind="primary" onClick={() => setBox({ c, act: a })}>Chọn người thay</Button>, approve: <Button key={a} kind="primary" onClick={() => setBox({ c, act: a })}>Duyệt</Button>, reject: <Button key={a} onClick={() => setBox({ c, act: a })}>Từ chối</Button>, cancel: <Button key={a} kind="quiet" onClick={() => setBox({ c, act: a })}>Rút lại</Button>,
  })[a];
  return (
    <>
      <PageHeader title="Đổi lịch"><Segment label="Lọc yêu cầu" value={show} onChange={(v) => { setShow(v); setPage(1); }} options={[{ id: 'open', label: 'Đang chờ' }, { id: 'done', label: 'Đã xong' }]} /></PageHeader>
      {error && !data ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải yêu cầu đổi lịch" /> : !data.items.length ? <div className="khoi p-8 text-center"><p className="font-medium">{show === 'open' ? 'Không có yêu cầu nào đang chờ.' : 'Chưa có yêu cầu nào.'}</p><p className="mt-1 text-mo">Muốn đổi bác sĩ, mở Lịch tuần, bấm vào ô rồi bấm Đổi cạnh tên bác sĩ.</p></div>
        : <div className="khoi"><ul>{data.items.map((c) => <li key={c.id} className={cx('grid gap-x-6 gap-y-2 border-b border-vien px-4 py-3.5 last:border-0 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center', c.id === id && 'bg-chinh-nhat/50')}>
          <div><p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{title(c)}</span><Tag tone={STATE[c.state][1]}>{STATE[c.state][0]}</Tag>{c.urgent && c.decidedAt === null && <Tag tone="gap">Gấp</Tag>}</p><p>{slotName(c.slot)}{c.other && <> đổi lấy {slotName(c.other)}</>}</p><p className="text-mo">{c.reason}</p><p className="text-sm text-mo">{c.asker} gửi {when(c.at)}{c.picker && `, ${c.picker} chọn người thay`}{c.decidedAt && `, ${c.decidedBy} xử lý ${when(c.decidedAt)}`}{c.answer && `: ${c.answer}`}</p></div>
          {c.can.length > 0 && <div className="flex flex-wrap gap-2 lg:justify-end">{c.can.map((a) => button(c, a))}</div>}</li>)}</ul><Pager page={page} pages={Math.ceil(data.total / data.pageSize)} onPage={setPage} /></div>}
      {box && <Answer c={box.c} act={box.act} onClose={() => setBox(null)} />}
    </>
  );
}
function Answer({ c, act, onClose }: { c: ChangeItem; act: Act; onClose: () => void }) {
  const [answer, setAnswer] = useState(''), [inId, setIn] = useState(c.inId), [anyway, setAnyway] = useState(false), force = useSuspenseQuery(meQuery).data!.access['duty.run'] !== undefined, ok = act === 'approve' || act === 'assign';
  const send = useMutation({ mutationFn: () => api(null, `/duty/changes/${c.id}`, { action: act, answer, anyway, ...(ok ? { inId } : {}) }) as Promise<{ message: string }>, onSuccess: async () => { await refresh('duty', 'notices'); onClose(); } }), bad = send.error instanceof HttpError ? send.error.fields : {};
  return (
    <Confirm open onOpenChange={(v) => { if (!v) onClose(); }} title={{ assign: 'Chọn người thay', approve: 'Duyệt đổi bác sĩ', reject: 'Từ chối yêu cầu', cancel: 'Rút yêu cầu' }[act]} action={{ assign: 'Gửi', approve: 'Duyệt và sửa lịch', reject: 'Từ chối', cancel: 'Rút yêu cầu' }[act]} danger={act === 'reject'} busy={send.isPending} error={bad.inId ? undefined : send.error?.message} onConfirm={() => send.mutate()} text={<><p className="font-medium">{title(c)}</p><p>{slotName(c.slot)}</p><p className="text-mo">{c.reason}</p></>}>
      {ok && <StandInPick postId={c.slot.postId} outId={c.outId} value={inId} onPick={(v) => { setIn(v); setAnyway(false); send.reset(); }} error={bad.inId} force={force} />}
      {bad.rule && force && <Check label="Vẫn duyệt dù vướng quy định" note="Phải ghi lý do ở ô bên dưới" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} className="-mx-2" />}
      {act !== 'cancel' && <Area label={act === 'reject' ? 'Lý do từ chối' : 'Lời nhắn (không bắt buộc)'} value={answer} onChange={(e) => setAnswer(e.target.value)} error={bad.answer} maxLength={500} />}
    </Confirm>
  );
}
