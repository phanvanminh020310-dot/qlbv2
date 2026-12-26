import { useMutation, useQuery } from '@tanstack/react-query';
import { Check as Tick, Undo2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { ClaimDetail, ClaimIssue } from '@qlbs/contracts';
import { CLAIM_MOVES, CLAIM_STATES, icdKey, isForbidden, type ClaimMove, type ClaimState } from '@qlbs/rules';
import { Facts, Part } from '../../components/side.tsx';
import { Area, Button, Confirm, Failed, Loading, Tag, cx, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { CTONE, claimQuery } from '../../lib/claim.ts';

export const StateTag = ({ s }: { s: ClaimState }) => <Tag tone={CTONE[s]}>{CLAIM_STATES[s]}</Tag>;
/** Mã bệnh kèm tên, vì bác sĩ nhớ tên bệnh hơn mã. */
function Codes({ list, names, mark, none }: { list: string[]; names: Record<string, string>; mark?: Set<string>; none: string }) {
  const [all, setAll] = useState(false), show = all ? list : list.slice(0, 6); if (!list.length) return <span className="text-mo">{none}</span>;
  return <><ul>{show.map((c) => <li key={c} className={cx(mark?.has(icdKey(c)) && 'font-medium text-gap')}><span className="font-hep font-semibold">{c}</span> {names[icdKey(c)] ?? ''}</li>)}</ul>{list.length > 6 && <button type="button" className="min-h-9 text-chinh-chu underline underline-offset-2" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : `Xem đủ ${list.length} mã`}</button>}</>;
}
function Issue({ i, d, onSay }: { i: ClaimIssue; d: ClaimDetail; onSay: (i: ClaimIssue) => void }) {
  const no = isForbidden(i.error), have = new Set(i.dxHave.map(icdKey)), clash = new Set(no ? i.dxRule.map(icdKey).filter((k) => have.has(k)) : []);
  return <li className={cx('border-b border-vien py-3 last:border-0', i.verdict === 'KEEP' && 'text-mo')}><div className="flex items-start justify-between gap-3"><p className="min-w-0"><span className="font-semibold">{i.drugName || i.substance || 'Không ghi thuốc'}</span>{i.substance && i.drugName && <span className="block text-mo">{i.substance}</span>}</p>{i.drugCode && <span className="font-hep text-mo">{i.drugCode}</span>}</div>
    <p className={cx('my-1', i.verdict !== 'KEEP' && 'text-gap')}>{i.error || 'Không ghi loại lỗi'}{i.detail && `: ${i.detail}`}</p>
    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1"><dt className="text-mo">{no ? 'Không được có' : 'Cần có một trong'}</dt><dd><Codes list={i.dxRule} names={d.names} mark={clash} none="HIS không gợi ý mã nào" /></dd></dl>
    {i.verdict === 'KEEP' && <p className="mt-1.5 rounded-md bg-chim px-3 py-2 text-chu">Không phải lỗi: {i.reason}</p>}
    {d.can.edit && <button type="button" className="mt-1 min-h-9 text-chinh-chu underline underline-offset-2" onClick={() => onSay(i)}>{i.verdict === 'KEEP' ? 'Sửa hoặc bỏ ý kiến' : 'Không phải lỗi…'}</button>}</li>;
}
export function ClaimPanel({ id, onDone, onAssign, onOpen }: { id: number; onDone: (m: string) => void; onAssign: (title: string, ids: number[]) => void; onOpen: (id: number) => void }) {
  const { data: d, error, refetch } = useQuery(claimQuery(id)), [back, setBack] = useState(false), [say, setSay] = useState<ClaimIssue | null>(null), [text, setText] = useState(''), [note, setNote] = useState<string | null>(null);
  const move = useMutation({ mutationFn: (m: ClaimMove) => api(null, '/claims/move', { ids: [id], move: m, note: m === 'BACK' ? text : '' }) as Promise<{ message: string }>, onSuccess: (r) => { setBack(false); setText(''); onDone(r.message); } });
  const verdict = useMutation({ mutationFn: (keep: boolean) => api(null, `/claims/issues/${say!.id}`, { keep, reason: text }, 'PUT'), onSuccess: async () => { setSay(null); setText(''); await refresh('claim'); } });
  const keep = useMutation({ mutationFn: () => api(null, `/claims/${id}/note`, { note, updatedAt: d!.updatedAt }, 'PUT'), onSuccess: async () => { await refresh('claim'); setNote(null); } });
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!d) return <Loading label="Đang tải lượt khám" />;
  const go = d.can.moves.filter((m) => m !== 'BACK'), main = go.at(-1), all = [...new Set(d.issues.flatMap((i) => i.dxHave))];
  return <>
    {(go.length > 0 || d.can.assign || d.can.moves.includes('BACK')) && <div className="flex flex-wrap items-center gap-2 border-b border-vien px-4 py-3">{main && <Button kind="primary" busy={move.isPending && move.variables === main} onClick={() => move.mutate(main)}><Tick size={17} aria-hidden />{CLAIM_MOVES[main]}</Button>}{go.filter((m) => m !== main).map((m) => <Button key={m} busy={move.isPending && move.variables === m} onClick={() => move.mutate(m)}>{CLAIM_MOVES[m]}</Button>)}{d.can.assign && d.state !== 'FIXED' && <Button onClick={() => onAssign(`Giao lượt ${d.code}`, [id])}><UserPlus size={17} aria-hidden />{d.assignee ? 'Giao lại…' : 'Giao…'}</Button>}{d.can.moves.includes('BACK') && <Button onClick={() => { move.reset(); setText(''); setBack(true); }}><Undo2 size={16} aria-hidden />Trả lại…</Button>}</div>}
    {move.error && !back && <p role="alert" className="border-b border-vien bg-gap-nhat px-4 py-2.5 text-gap">{move.error.message}</p>}
    <Part title="Lượt khám"><Facts rows={[['Trạng thái', <StateTag key="s" s={d.state} />], ['Đợt', d.batch], ['Người sửa', d.assignee || 'Chưa giao'], ['Bác sĩ trên HIS', d.doctor], ['Khoa trên HIS', d.unit], ['Cũng có ở', d.others.length > 0 && <ul key="o">{d.others.map((o) => <li key={o.id}><button type="button" className="text-left text-chinh-chu underline underline-offset-2" onClick={() => onOpen(o.id)}>{o.batch}</button>, {CLAIM_STATES[o.state].toLowerCase()}</li>)}</ul>]]} /></Part>
    <Part title="Mã bệnh đang ghi trên HIS"><Codes list={all} names={d.names} none="Chưa ghi mã bệnh nào" /></Part>
    <Part title={`${d.issues.length} lỗi`}><ul>{d.issues.map((i) => <Issue key={i.id} i={i} d={d} onSay={(x) => { verdict.reset(); setText(x.reason); setSay(x); }} />)}</ul></Part>
    <Part title="Ghi chú" action={d.can.edit && note === null && <Button onClick={() => { keep.reset(); setNote(d.note); }}>{d.note ? 'Sửa' : 'Thêm'}</Button>}>{note === null ? <p className={cx('whitespace-pre-wrap', !d.note && 'text-mo')}>{d.note || 'Chưa có ghi chú.'}</p> : <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); keep.mutate(); }}><Area label="Nội dung" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} autoFocus error={keep.error?.message} /><div className="flex justify-end gap-2"><Button onClick={() => setNote(null)}>Bỏ</Button><Button type="submit" busy={keep.isPending}>Lưu ghi chú</Button></div></form>}</Part>
    {d.steps.length > 0 && <Part title="Quá trình"><Facts rows={d.steps.map((s) => [s.label, [s.by, when(s.at)].filter(Boolean).join(', ')])} /></Part>}
    <Confirm open={back} onOpenChange={(v) => { if (!v) setBack(false); }} title={`Trả lại lượt ${d.code}?`} text={<p>Lượt khám lùi về một bước, người được giao nhận thông báo kèm lý do.</p>} action="Trả lại" busy={move.isPending} error={move.error?.message} onConfirm={() => move.mutate('BACK')}><Area label="Lý do" value={text} onChange={(e) => setText(e.target.value)} /></Confirm>
    {say && <Confirm open onOpenChange={(v) => { if (!v) setSay(null); }} title="Không phải lỗi" text={<p>{say.drugName || say.error}. Ghi lý do để người đối chiếu biết; để trống rồi lưu là bỏ ý kiến.</p>} action="Lưu ý kiến" busy={verdict.isPending} error={verdict.error?.message} onConfirm={() => verdict.mutate(!!text.trim())}><Area label="Lý do" value={text} onChange={(e) => setText(e.target.value)} /></Confirm>}
  </>;
}
