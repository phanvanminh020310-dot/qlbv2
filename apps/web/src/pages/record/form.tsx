import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { NewRecord, RecordInput, type RecordDetail } from '@qlbs/contracts';
import { DayField, HolderPick, UnitOptions } from '../../components/picks.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Area, Check, Field, Pick, Segment } from '../../components/ui.tsx';
import { meQuery, unitsQuery } from '../../lib/api.ts';
import { namesQuery } from '../../lib/asset.ts';
import { sameQuery } from '../../lib/record.ts';

const two = 'grid gap-4 sm:grid-cols-2';
type Form = Omit<RecordInput, 'requesterId'> & { requesterId: number | null; sign: boolean; anyway: boolean };
/** Hồ sơ đang có phiếu chưa xong thì báo ngay khi gõ mã, không đợi tới lúc lưu. */
function Same({ visitCode, cardNo, not, ok, onOk, err }: { visitCode: string; cardNo: string; not: number; ok: boolean; onOk: (v: boolean) => void; err?: string }) {
  const a = useDeferredValue(visitCode.trim()), b = useDeferredValue(cardNo.trim()), { data } = useQuery(sameQuery(a, b, not)); if (!data?.length) return null;
  return <div className="rounded-md bg-canh-nhat px-3.5 py-3"><p className="font-semibold text-canh">Hồ sơ này đang có phiếu chưa xong</p><ul className="my-1">{data.map((s) => <li key={s.id}><Link to="/benh-an" search={{ mo: s.id, show: 'ALL' } as never} target="_blank" className="font-hep font-semibold text-chinh-chu underline underline-offset-2">{s.code}</Link> {s.patient}, {s.requester} đề nghị</li>)}</ul>{!not && <Check label="Vẫn lập phiếu mới" checked={ok} aria-invalid={!!err && !ok} onChange={(e) => onOk(e.target.checked)} />}</div>;
}
export function RecordForm({ record: d, onClose, onSaved }: { record?: RecordDetail; onClose: () => void; onSaved: (r: { message: string; id?: number }) => void | Promise<unknown> }) {
  const me = useSuspenseQuery(meQuery).data!, units = useQuery(unitsQuery), names = useQuery(namesQuery);
  const initial: Form = d ? { requesterId: d.requesterId, requesterTitle: d.requesterTitle, unitId: d.unitId, flowId: null, patient: d.patient, birth: d.birth, gender: d.gender, visitCode: d.visitCode, cardNo: d.cardNo, inOn: d.inOn, outOn: d.outOn, payer: d.payer, reason: d.reason, content: d.content, amount: d.amount, urgent: d.urgent, updatedAt: d.updatedAt, sign: false, anyway: true }
    : { requesterId: me.id, requesterTitle: me.profession, unitId: me.unitId, flowId: null, patient: '', birth: '', gender: '', visitCode: '', cardNo: '', inOn: null, outOn: null, payer: 'BHYT', reason: '', content: '', amount: '', urgent: false, sign: true, anyway: false };
  return <FormSheet<Form> wide title={d ? `Sửa phiếu ${d.code}` : 'Lập phiếu sửa hồ sơ'} note={d ? 'Sửa xong thì ký để gửi lại' : undefined} initial={initial} schema={d ? RecordInput : NewRecord} path={d ? `/records/${d.id}` : '/records'} method={d ? 'PUT' : 'POST'} save={(v) => (d ? 'Lưu' : v.requesterId === me.id && v.sign ? 'Ký và gửi' : 'Lập phiếu')} onClose={onClose} onSaved={onSaved}>{({ v, set, err }) => {
    const who = (requesterId: number | null) => { const p = names.data?.find((x) => x.id === requesterId); set({ requesterId, ...(p ? { requesterTitle: p.profession, unitId: p.unitId } : {}) }); };
    return <>
      <div className={two}><Field label="Mã KCB" autoFocus={!d} value={v.visitCode} error={err.visitCode} onChange={(e) => set({ visitCode: e.target.value })} /><Field label="Số thẻ BHYT" value={v.cardNo} error={err.cardNo} onChange={(e) => set({ cardNo: e.target.value })} /></div>
      <Same visitCode={v.visitCode} cardNo={v.cardNo} not={d?.id ?? 0} ok={v.anyway} onOk={(anyway) => set({ anyway })} err={err.visitCode} />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"><Field label="Tên người bệnh" value={v.patient} error={err.patient} onChange={(e) => set({ patient: e.target.value })} /><Field label="Năm sinh" inputMode="numeric" value={v.birth} error={err.birth} onChange={(e) => set({ birth: e.target.value })} /><div><p className="mb-1.5 font-medium">Giới tính</p><Segment label="Giới tính" value={v.gender} options={[{ id: 'Nam', label: 'Nam' }, { id: 'Nữ', label: 'Nữ' }]} onChange={(gender) => set({ gender })} /></div></div>
      <div className="grid gap-4 sm:grid-cols-3"><DayField label="Vào viện" value={v.inOn} error={err.inOn} onChange={(inOn) => set({ inOn })} /><DayField label="Ra viện" value={v.outOn} error={err.outOn} onChange={(outOn) => set({ outOn })} /><Field label="Đối tượng" list="doi-tuong" value={v.payer} error={err.payer} onChange={(e) => set({ payer: e.target.value })} /><datalist id="doi-tuong"><option value="BHYT" /><option value="Thu phí" /><option value="Quân" /></datalist></div>
      <Area label="Nội dung cần sửa" rows={3} value={v.content} error={err.content} hint="Ghi rõ đang là gì, sửa thành gì" onChange={(e) => set({ content: e.target.value })} />
      <Area label="Lý do sai" rows={2} value={v.reason} error={err.reason} onChange={(e) => set({ reason: e.target.value })} />
      <div className={two}><Field label="Số tiền cần huỷ thanh toán" inputMode="numeric" value={v.amount} error={err.amount} hint="Để trống nếu không có" onChange={(e) => set({ amount: e.target.value })} /><div className="self-end pb-1"><Check label="Cần gấp" note="Đứng đầu danh sách của người ký" checked={v.urgent} onChange={(e) => set({ urgent: e.target.checked })} /></div></div>
      <h3 className="border-t border-vien pt-3.5 font-semibold">Người đề nghị</h3>
      <HolderPick label="Người đề nghị" value={v.requesterId} name={d?.requester} error={err.requesterId && 'Chọn người đề nghị'} placeholder="Gõ tên" onChange={who} />
      <div className={two}><Field label="Chức danh" value={v.requesterTitle} error={err.requesterTitle} onChange={(e) => set({ requesterTitle: e.target.value })} /><Pick label="Khoa, phòng" value={v.unitId ?? ''} error={err.unitId} onChange={(e) => set({ unitId: Number(e.target.value) || null })}><option value="">Theo hồ sơ nhân sự</option><UnitOptions units={units.data} keep={v.unitId} /></Pick></div>
      {!d && (v.requesterId === me.id ? <Check label="Tôi xác nhận nội dung đúng và ký luôn" note="Phiếu chuyển ngay tới người ký tiếp theo" checked={v.sign} onChange={(e) => set({ sign: e.target.checked })} /> : v.requesterId && <p className="text-mo">Phiếu chờ người đề nghị ký rồi mới chuyển tiếp.</p>)}
    </>; }}</FormSheet>;
}
