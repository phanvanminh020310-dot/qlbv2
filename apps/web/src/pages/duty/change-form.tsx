import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { ChangeInput, type DutyBoard, type Me } from '@qlbs/contracts';
import { PersonPick } from '../../components/person-pick.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Area, Check, Pick, Segment } from '../../components/ui.tsx';
import { refresh } from '../../lib/api.ts';
import { doctorsQuery, postsOfQuery, slotName, type BoardIndex } from '../../lib/duty.ts';

/** Người đã chọn, bấm dấu nhân để chọn lại. */
export const Chosen = ({ label, name, onClear, hint }: { label: string; name: string; onClear: () => void; hint?: string }) => <div><p className="mb-1.5 font-medium">{label}</p><div className="flex min-h-11 items-center justify-between rounded-md bg-chinh-nhat pl-3 text-chinh-chu"><span className="font-semibold">{name}</span><button type="button" onClick={onClear} aria-label={`Chọn lại, bỏ ${name}`} className="grid size-11 place-items-center"><X size={17} aria-hidden /></button></div>{hint && <p className="mt-1.5 text-sm text-mo">{hint}</p>}</div>;
export function ChangeForm({ b, x, postId, outId, me, onClose }: { b: DutyBoard; x: BoardIndex; postId: number; outId: number; me: Me; onClose: () => void }) {
  const p = x.posts.get(postId)!, slot = { postId, day: p.day, room: p.roomCode, shift: x.shift.get(p.shiftId)!.name }, own = outId === me.id, judge = b.week?.locked ? 'người điều hành lịch' : 'người xếp lịch', { data: doctors = [] } = useQuery(doctorsQuery);
  return (
    <FormSheet title={own ? 'Xin đổi ca của tôi' : `Xin đổi người: ${x.person.get(outId)?.name}`} note={slotName(slot)} schema={ChangeInput} path="/duty/changes" method="POST" save="Gửi yêu cầu" onClose={onClose} onSaved={async () => { await refresh('duty', 'notices'); onClose(); }}
      initial={{ kind: 'REPLACE' as ChangeInput['kind'], postId, outId, inId: null as number | null, otherPostId: null as number | null, urgent: p.start - Date.now() < 86_400_000, reason: '' }}>
      {({ v, set, err }) => <>
        <Segment label="Cách đổi" value={v.kind} onChange={(kind) => set({ kind, otherPostId: null })} options={[{ id: 'REPLACE', label: 'Nhờ người thay' }, { id: 'GIVE', label: 'Nhường ca' }, { id: 'SWAP', label: 'Đổi ca' }]} />
        <p className="text-mo">{{ REPLACE: 'Người duyệt sẽ chọn người thay. Bạn có thể gợi ý sẵn một người.', GIVE: `Người được chọn đồng ý trước, sau đó ${judge} duyệt.`, SWAP: `Hai người đổi ca cho nhau. Người kia đồng ý trước, sau đó ${judge} duyệt.` }[v.kind]}</p>
        {v.inId ? <Chosen label="Người nhận ca" name={doctors.find((d) => d.id === v.inId)?.name ?? ''} onClear={() => set({ inId: null, otherPostId: null })} />
          : <PersonPick label={v.kind === 'REPLACE' ? 'Gợi ý người thay (không bắt buộc)' : 'Người nhận ca'} error={err.inId} items={doctors.filter((d) => d.id !== outId).map((d) => ({ id: d.id, name: d.name, note: d.unit }))} onPick={(inId) => set({ inId })} />}
        {v.kind === 'SWAP' && v.inId && <OtherPost id={v.inId} value={v.otherPostId} onChange={(otherPostId) => set({ otherPostId })} error={err.otherPostId} />}
        <Area label="Lý do" value={v.reason} onChange={(e) => set({ reason: e.target.value })} error={err.reason} maxLength={500} />
        <Check label="Gấp, cần xử lý ngay" checked={v.urgent} onChange={(e) => set({ urgent: e.target.checked })} className="-mx-2" />
        {b.week?.locked && <p className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">Lịch tuần này đã chốt nên yêu cầu sẽ gửi tới người điều hành lịch.</p>}
      </>}
    </FormSheet>
  );
}
function OtherPost({ id, value, onChange, error }: { id: number; value: number | null; onChange: (v: number | null) => void; error?: string }) {
  const { data, isPending } = useQuery(postsOfQuery(id));
  return <Pick label="Ca muốn đổi lấy" error={error} hint={isPending ? 'Đang tải các ca của người này' : data?.length ? undefined : 'Người này chưa có ca nào sắp tới'} value={value ?? ''} onChange={(e) => onChange(Number(e.target.value) || null)}><option value="">Chọn ca</option>{data?.map((s) => <option key={s.postId} value={s.postId}>{slotName(s)}</option>)}</Pick>;
}
