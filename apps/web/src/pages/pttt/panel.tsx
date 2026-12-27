import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCheck, ImageUp, MoreHorizontal, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import type { PtttDetail } from '@qlbs/contracts';
import { PTTT_CLASSES, PTTT_METHODS, PTTT_MODES, PTTT_PAID, PTTT_ROLES } from '@qlbs/rules';
import { Facts, Part } from '../../components/side.tsx';
import { TalkParts } from '../../components/talk.tsx';
import { Alert, Area, Button, Confirm, Failed, Loading, buttonClass, cx, menuBox, menuRow, when } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { caseQuery } from '../../lib/pttt.ts';
import { CaseTag, MoneyTable, RuleNote, dong } from './parts.tsx';

type Said = { message: string };
function Proof({ d, onDone }: { d: PtttDetail; onDone: (m: string) => void }) {
  const send = useMutation({ mutationFn: async (f: File) => { if (f.size > 12 * 1_048_576) throw new Error('Ảnh quá lớn, tối đa 12 MB'); return api(null, `/pttt/cases/${d.id}/proof`, new Blob([f])) as Promise<Said>; }, onSuccess: (r) => onDone(r.message) }), src = `/api/pttt/cases/${d.id}/proof?v=${encodeURIComponent(d.updatedAt)}`;
  return <Part title="Ảnh minh chứng" action={d.can.edit && <label className={buttonClass('plain', cx('cursor-pointer focus-within:outline-2 focus-within:outline-chinh', send.isPending && 'pointer-events-none opacity-60'))}><ImageUp size={16} aria-hidden />{send.isPending ? 'Đang tải lên' : d.proof ? 'Đổi ảnh' : 'Gắn ảnh'}<input type="file" accept=".png,.jpg,.jpeg,.webp" className="sr-only" disabled={send.isPending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) send.mutate(f); }} /></label>}>
    {send.error && <Alert>{send.error.message}</Alert>}
    {d.proof ? <>{!d.proof.fits && <p className="mb-2 text-gap">Ảnh gắn cho {dong(d.proof.amount)}. Mã KCB, họ tên hoặc số tiền đã đổi nên phải gắn lại.</p>}<a href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Minh chứng ${dong(d.proof.amount)}`} className="max-h-64 rounded-md border border-vien" /></a></> : <p className="text-mo">Chưa có ảnh. Phiếu trọn gói cần ảnh chụp số tiền chênh lệch thì mới hoàn tất được.</p>}
  </Part>;
}
export function CasePanel({ id, onDone, onEdit }: { id: number; onDone: (m: string, gone?: boolean) => void; onEdit: (d: PtttDetail) => void }) {
  const { data: d, error, refetch } = useQuery(caseQuery(id)), [ask, setAsk] = useState<'done' | 'reopen' | 'delete' | null>(null), [why, setWhy] = useState('');
  const act = useMutation({ mutationFn: (a: 'done' | 'reopen' | 'delete') => (a === 'delete' ? api(null, `/pttt/cases/${id}?updatedAt=${encodeURIComponent(d!.updatedAt)}`, {}, 'DELETE') : api(null, `/pttt/cases/${id}/${a}`, { updatedAt: d!.updatedAt, reason: why })) as Promise<Said>, onSuccess: (r, a) => { setAsk(null); setWhy(''); onDone(r.message, a === 'delete'); } });
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!d) return <Loading label="Đang tải phiếu" />;
  const open = (a: typeof ask) => { act.reset(); setWhy(''); setAsk(a); }, pay = d.mode === 'PHU_CAP', T = { done: { title: `Hoàn tất phiếu ${d.kcb}?`, text: `Chia cho người ${dong(d.peopleTotal)}, vào quỹ khoa ${dong(d.fundTotal)}. Sau khi hoàn tất thì muốn sửa phải mở lại phiếu.`, act: 'Hoàn tất' }, reopen: { title: `Mở lại phiếu ${d.kcb}?`, text: 'Phiếu về nháp để sửa, tiền được tính lại khi lưu. Lý do được ghi vào nhật ký.', act: 'Mở lại' }, delete: { title: `Xoá phiếu nháp ${d.kcb}?`, text: 'Phiếu không còn trong danh sách.', act: 'Xoá phiếu' } } as const, t = ask && T[ask];
  return <>
    {(d.can.edit || d.can.reopen) && <div className="flex flex-wrap items-center gap-2 border-b border-vien px-4 py-3">{d.can.edit && <><Button kind="primary" onClick={() => open('done')}><CheckCheck size={17} aria-hidden />Hoàn tất</Button><Button onClick={() => onEdit(d)}><Pencil size={16} aria-hidden />Sửa</Button><DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'ml-auto px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}><DropdownMenu.Item className={cx(menuRow, 'text-gap')} onSelect={() => open('delete')}><Trash2 size={17} aria-hidden />Xoá phiếu nháp…</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></>}{d.can.reopen && <Button onClick={() => open('reopen')}><RotateCcw size={16} aria-hidden />Mở lại…</Button>}</div>}
    {d.state === 'NHAP' && d.warnings.length > 0 && <ul className="flex flex-col gap-1 border-b border-vien bg-canh-nhat px-4 py-3 text-canh">{d.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
    <Part title="Tiền chia" action={<CaseTag s={d.state} />}>{!pay && <p className="mb-2"><span className="text-mo">Đem chia </span><span className="font-semibold tabular-nums">{dong(d.base)}</span></p>}
      <MoneyTable groups={[{ title: pay ? 'Phụ cấp từng người' : 'Chia cho người', rows: d.members.filter((m) => !pay || m.position > 0).map((m) => ({ name: PTTT_ROLES[m.position]!, note: m.name && [m.name, m.staffCode].filter(Boolean).join(', '), percent: m.percent, amount: m.amount })) }, { title: 'Vào quỹ khoa', rows: d.funds.map((f) => ({ name: f.unit || (f.side ? 'Khoa phối hợp' : 'Khoa chính'), percent: f.percent, amount: f.amount })) }]} /><div className="mt-3"><RuleNote r={d.rule} /></div></Part>
    {d.mode === 'GOI' && <Proof d={d} onDone={onDone} />}
    <Part title="Người bệnh"><Facts rows={[['Họ tên', <span key="p" className="font-semibold">{d.patient}</span>], ['Năm sinh', d.birth], ['Giới tính', d.gender], ['Mã KCB', <span key="k" className="font-hep">{d.kcb}</span>], ['Số phiếu', d.ref]]} /></Part>
    <Part title="Kỹ thuật"><Facts rows={[['Tên', <span key="s"><span className="font-hep font-semibold">{d.serviceCode}</span> {d.serviceName}</span>], ['Loại PT/TT', PTTT_CLASSES[d.klass] ?? 'Chưa rõ'], ['Nhóm', d.serviceGroup], ['Bắt đầu', when(d.startAt)], ['Kết thúc', d.endAt && when(d.endAt)], ['Phòng', d.room], ['Khoa chính', d.unit], ['Khoa phối hợp', d.partner]]} /></Part>
    <Part title="Cách tính"><Facts rows={[['Hình thức', PTTT_MODES[d.mode]], ['Cách chia', d.mode === 'YEU_CAU' && PTTT_METHODS[d.method]], ['Số lượng', d.mode === 'YEU_CAU' && d.qty.toLocaleString('vi-VN')], ['Đơn giá', d.mode === 'YEU_CAU' && dong(d.unitPrice)], ['Giá thu', d.price > 0 && dong(d.price)], ['Chi phí', !pay && (d.cost === null ? 'Chưa nhập' : dong(d.cost))], ['Người bệnh trả', d.mode === 'YEU_CAU' && PTTT_PAID[d.paid]], ['Ghi chú', d.note && <span key="n" className="whitespace-pre-wrap">{d.note}</span>], ['Người lập', d.creator], ['Hoàn tất lúc', d.doneAt && when(d.doneAt)]]} /></Part>
    <TalkParts entity="pttt" id={id} />
    {t && <Confirm open onOpenChange={(v) => { if (!v) setAsk(null); }} title={t.title} text={<p>{t.text}</p>} action={t.act} danger={ask === 'delete'} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask!)}>{ask === 'reopen' && <Area label="Lý do" value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} />}</Confirm>}
  </>;
}
