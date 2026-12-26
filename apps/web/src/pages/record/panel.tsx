import { useMutation, useQuery } from '@tanstack/react-query';
import { Ban, Check as Tick, MoreHorizontal, PenLine, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import type { RecordDetail } from '@qlbs/contracts';
import { RECORD_STATES, dmyy, waited, type RecordState } from '@qlbs/rules';
import { PrintButton } from '../../components/print-button.tsx';
import { Facts, Part } from '../../components/side.tsx';
import { TalkParts } from '../../components/talk.tsx';
import { Area, Button, Confirm, Failed, Loading, Tag, buttonClass, cx, menuBox, menuRow, when } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { RTONE, recordQuery } from '../../lib/record.ts';

export const RecordTag = ({ s }: { s: RecordState }) => <Tag tone={RTONE[s]}>{RECORD_STATES[s]}</Tag>;
/** Các bước ký xếp dọc: đã ký thì ghi ai, lúc nào; đang chờ thì ghi ai ký được. */
function Steps({ d }: { d: RecordDetail }) {
  return <ol>{d.steps.map((s, i) => <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">{i < d.steps.length - 1 && <span aria-hidden className={cx('absolute top-6 bottom-0 left-[0.6875rem] w-px', s.state === 'DONE' ? 'bg-tot' : 'bg-vien-o')} />}
    <span aria-hidden className={cx('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-sm font-semibold', s.state === 'DONE' ? 'bg-tot-nhat text-tot' : s.state === 'NOW' ? 'bg-chinh text-white' : 'border border-vien-o text-mo')}>{s.state === 'DONE' ? <Tick size={14} /> : i + 1}</span>
    <div className="min-w-0 flex-1"><p className={cx(s.state === 'NOW' ? 'font-semibold' : s.state === 'NEXT' && 'text-mo')}>{s.name}</p>
      {s.state === 'DONE' && <p className="text-mo">{s.by}, {when(s.at)}</p>}{s.note && <p className="break-words whitespace-pre-wrap">Ý kiến: {s.note}</p>}{s.intact === false && <p className="text-gap">Nội dung phiếu đã khác với lúc ký</p>}
      {s.state === 'NEXT' && d.state === 'DONE' && <p className="text-mo">Không có chữ ký ở bước này</p>}
      {s.state === 'NOW' && <p className={s.signers.length ? 'text-mo' : 'text-gap'}>{s.signers.length ? `Chờ ${s.signers.slice(0, 3).join(', ')}${s.signers.length > 3 ? ` và ${s.signers.length - 3} người khác` : ''}` : 'Chưa có ai được ký bước này. Báo người quản trị thêm người ký.'}</p>}</div></li>)}</ol>;
}
export function RecordPanel({ id, onDone, onEdit }: { id: number; onDone: (m: string) => void; onEdit: (d: RecordDetail) => void }) {
  const { data: d, error, refetch } = useQuery(recordQuery(id)), [note, setNote] = useState<string | null>(null), [ask, setAsk] = useState<'return' | 'cancel' | 'recall' | null>(null), [why, setWhy] = useState('');
  const act = useMutation({ mutationFn: (a: 'sign' | 'return' | 'cancel' | 'recall') => api(null, `/records/${id}/${a}`, a === 'sign' ? { note: note ?? '' } : { reason: why }) as Promise<{ message: string }>, onSuccess: (r) => { setAsk(null); setNote(null); setWhy(''); onDone(r.message); } });
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!d) return <Loading label="Đang tải phiếu" />;
  const now = d.steps.find((s) => s.state === 'NOW'), open = (a: typeof ask) => { act.reset(); setWhy(''); setAsk(a); }, days = waited(d.since), T = { return: { title: `Trả lại phiếu ${d.code}?`, text: 'Phiếu về người đề nghị để sửa. Các chữ ký đã có hết hiệu lực, sửa xong phải ký lại từ đầu.', act: 'Trả lại' }, cancel: { title: `Huỷ phiếu ${d.code}?`, text: 'Phiếu dừng hẳn, không ký tiếp được. Phiếu vẫn còn trong danh sách.', act: 'Huỷ phiếu' }, recall: { title: `Rút phiếu ${d.code} về?`, text: 'Chữ ký của bạn được gỡ để sửa nội dung. Sửa xong bạn ký lại.', act: 'Rút về' } } as const, t = ask && T[ask];
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-vien px-4 py-3">{d.can.edit && <Button onClick={() => onEdit(d)}><Pencil size={16} aria-hidden />Sửa</Button>}<PrintButton path={`/records/${id}/print`} templates={d.templates} edit={d.canTemplate ? 'record' : undefined} />
      {(d.can.recall || d.can.cancel) && <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'ml-auto px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>{d.can.recall && <DropdownMenu.Item className={menuRow} onSelect={() => open('recall')}><RotateCcw size={17} aria-hidden />Rút về để sửa…</DropdownMenu.Item>}{d.can.cancel && <DropdownMenu.Item className={cx(menuRow, 'text-gap')} onSelect={() => open('cancel')}><Ban size={17} aria-hidden />Huỷ phiếu…</DropdownMenu.Item>}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}</div>
    {d.state === 'RETURNED' && <div className="border-b border-vien bg-gap-nhat px-4 py-3 text-gap"><p className="font-semibold">Bị trả lại{d.returnedBy && ` bởi ${d.returnedBy}`}</p><p className="break-words whitespace-pre-wrap">{d.returnNote}</p></div>}
    {d.state === 'CANCELLED' && d.closeNote && <p className="border-b border-vien bg-chim px-4 py-3">Đã huỷ: {d.closeNote}</p>}
    {d.can.sign && now && <div className="flex flex-col gap-3 border-b border-vien bg-chinh-nhat px-4 py-3.5"><p>{now.ask || `Bạn ký bước "${now.name}".`}</p>{(note !== null || now.needNote) && <Area label={now.needNote ? 'Ý kiến (bắt buộc)' : 'Ý kiến'} rows={2} maxLength={1000} value={note ?? ''} onChange={(e) => setNote(e.target.value)} />}{act.error && !ask && <p role="alert" className="text-gap">{act.error.message}</p>}
      <div className="flex flex-wrap gap-2"><Button kind="primary" busy={act.isPending && act.variables === 'sign'} disabled={now.needNote && !note?.trim()} onClick={() => act.mutate('sign')}><PenLine size={17} aria-hidden />Ký</Button>{d.can.back && <Button onClick={() => open('return')}><Undo2 size={16} aria-hidden />Trả lại…</Button>}{note === null && !now.needNote && <Button onClick={() => setNote('')}>Ghi ý kiến</Button>}</div></div>}
    <Part title="Các bước ký" action={<span className="flex items-center gap-2">{d.urgent && <Tag tone="gap">Gấp</Tag>}<RecordTag s={d.state} /></span>}><Steps d={d} />{now && days >= 2 && <p className="mt-3 text-canh">Đã chờ ở bước này {days} ngày</p>}</Part>
    <Part title="Đề nghị sửa"><p className="break-words whitespace-pre-wrap">{d.content}</p><dl className="mt-3"><dt className="text-mo">Lý do sai</dt><dd className="break-words whitespace-pre-wrap">{d.reason}</dd></dl>{d.amount && <p className="mt-3"><span className="text-mo">Huỷ thanh toán</span> <span className="tabular-nums">{d.amount}</span> đồng</p>}</Part>
    <Part title="Người bệnh"><Facts rows={[['Họ tên', <span key="p" className="font-semibold">{d.patient}</span>], ['Năm sinh', d.birth], ['Giới tính', d.gender], ['Mã KCB', d.visitCode && <span key="v" className="font-hep">{d.visitCode}</span>], ['Thẻ BHYT', d.cardNo && <span key="c" className="font-hep">{d.cardNo}</span>], ['Đối tượng', d.payer], ['Vào viện', d.inOn && dmyy(d.inOn)], ['Ra viện', d.outOn && dmyy(d.outOn)]]} /></Part>
    <Part title="Người đề nghị"><Facts rows={[['Họ tên', d.requester], ['Chức danh', d.requesterTitle], ['Khoa, phòng', d.unit], ['Người lập phiếu', d.creator !== d.requester && d.creator], ['Lập lúc', when(d.createdAt)], ['Quy trình', d.flow], ['Số lần trả lại', d.returns > 0 && String(d.returns)]]} /></Part>
    <TalkParts entity="record" id={id} />
    {t && <Confirm open onOpenChange={(v) => { if (!v) setAsk(null); }} title={t.title} text={<p>{t.text}</p>} action={t.act} danger={ask === 'cancel'} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask!)}>{ask !== 'recall' && <Area label="Lý do" value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} />}</Confirm>}
  </>;
}
