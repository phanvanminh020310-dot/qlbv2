import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useMemo } from 'react';
import { ChangeInput, type DutyBoard } from '@qlbs/contracts';
import { PersonPick, type PickItem } from '../../components/person-pick.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Alert, Area, Check } from '../../components/ui.tsx';
import { refresh } from '../../lib/api.ts';
import { slotName, standInsQuery, type BoardIndex } from '../../lib/duty.ts';

/** Chọn người thay: bác sĩ cùng khoa đứng trước, ai vướng gì thì ghi ngay bên cạnh. `force`: điều hành lịch được chọn cả người vướng quy định. */
export function StandInPick({ postId, outId, value, onPick, error, force }: { postId: number; outId: number; value: number | null; onPick: (id: number | null) => void; error?: string; force?: boolean }) {
  const { data, error: bad, isPending } = useQuery(standInsQuery(postId, outId)), one = data?.find((d) => d.id === value);
  const items = useMemo(() => (data ?? []).map((d): PickItem => ({ id: d.id, name: d.name, note: d.note || [d.near ? 'Cùng khoa' : d.unit, d.shifts > 0 && `${d.shifts} ca tuần này`].filter(Boolean).join(', '), ...(d.state === 'stop' ? { tone: 'gap' as const, off: !force } : d.state === 'warn' ? { tone: 'canh' as const } : {}) })), [data, force]);
  if (bad) return <Alert>{bad.message}</Alert>;
  if (isPending) return <p className="text-mo">Đang tải danh sách bác sĩ</p>;
  if (!one) return <PersonPick label="Người thay" items={items} onPick={onPick} autoFocus keepOpen error={error} />;
  return <div><p className="mb-1.5 font-medium">Người thay</p><div className="flex min-h-11 items-center justify-between rounded-md bg-chinh-nhat pl-3 text-chinh-chu"><span className="min-w-0 py-1"><span className="font-semibold">{one.name}</span><span className="block text-sm">{one.unit}</span></span><button type="button" onClick={() => onPick(null)} aria-label={`Chọn lại, bỏ ${one.name}`} className="grid size-11 shrink-0 place-items-center"><X size={17} aria-hidden /></button></div>{one.note && <p className="mt-1.5 text-sm text-canh">{one.note}</p>}{error && <p className="mt-1.5 text-sm text-gap">{error}</p>}</div>;
}
/** Người xếp lịch của khoa chọn sẵn người thay; bác sĩ chỉ nhờ khoa, không tự chọn. */
export function ChangeForm({ b, x, postId, outId, onClose }: { b: DutyBoard; x: BoardIndex; postId: number; outId: number; onClose: () => void }) {
  const p = x.posts.get(postId)!, out = x.person.get(outId), slot = { postId, day: p.day, room: p.roomCode, shift: x.shift.get(p.shiftId)!.name }, keeper = b.canArrange && (!!out?.mine || b.canRun);
  return (
    <FormSheet title={keeper ? `Đổi bác sĩ: ${out?.name}` : 'Nhờ khoa đổi ca của tôi'} note={slotName(slot)} schema={ChangeInput} path="/duty/changes" method="POST" save={keeper ? 'Gửi duyệt' : 'Gửi khoa'} onClose={onClose} onSaved={async () => { await refresh('duty', 'notices'); onClose(); }}
      initial={{ postId, outId, inId: null as number | null, urgent: p.start - Date.now() < 86_400_000, reason: '' }}>
      {({ v, set, err }) => <>
        <p className="text-mo">{keeper ? 'Chọn người thay rồi gửi. Người điều hành lịch duyệt xong thì lịch tự đổi tên và báo cho hai bác sĩ.' : 'Người xếp lịch của khoa sẽ chọn người thay. Bạn vẫn khám ca này cho tới khi có báo đã đổi.'}</p>
        {keeper && <StandInPick postId={postId} outId={outId} value={v.inId} onPick={(inId) => set({ inId })} error={err.inId} />}
        <Area label="Lý do" value={v.reason} onChange={(e) => set({ reason: e.target.value })} error={err.reason} maxLength={500} />
        <Check label="Gấp, cần xử lý ngay" checked={v.urgent} onChange={(e) => set({ urgent: e.target.checked })} className="-mx-2" />
      </>}
    </FormSheet>
  );
}
