import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, X } from 'lucide-react';
import { StocktakeInput, type CountScope, type StocktakeDetail } from '@qlbs/contracts';
import { SIGN_SLOTS } from '@qlbs/rules';
import { FormSheet, Sheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Area, Button, Check, Failed, Field, Loading } from '../../components/ui.tsx';
import { api, unitsQuery } from '../../lib/api.ts';
import { count, namesQuery, optionsQuery } from '../../lib/asset.ts';
import { DayField, HolderPick, ManyPick } from './parts.tsx';

function Preview({ scope }: { scope: CountScope }) {
  const { data, error } = useQuery({ queryKey: ['asset', 'scope', scope], queryFn: () => api(null, '/stocktakes/preview', scope) as Promise<{ count: number; text: string }> });
  return <p role="status" className="rounded-md bg-chim px-3.5 py-2.5">{error ? error.message : data ? data.count ? <><b>{count(data.count)} tài sản</b> trong phạm vi này: {data.text}</> : 'Phạm vi này chưa có tài sản nào' : 'Đang đếm tài sản trong phạm vi'}</p>;
}
/** Mã vị trí ký tự thêm, suy từ tên để người cùng vai trò tự gộp một khối ký. */
const slotOf = (title: string) => title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'vai_tro_moi';
/** Lập đợt và sửa đợt. Đã chốt sổ thì chỉ còn sửa tổ kiểm kê và phần ghi trên biên bản. */
export function TakeForm({ take, onClose, onSaved }: { take?: StocktakeDetail; onClose: () => void; onSaved: (r: { message: string; id?: number }) => void | Promise<unknown> }) {
  const [editRole, setEditRole] = useState<Record<number, boolean>>({}), opt = useQuery(optionsQuery), units = useQuery(unitsQuery), names = useQuery(namesQuery), bad = opt.error ?? units.error ?? names.error, title = take ? `Sửa ${take.code}` : 'Lập đợt kiểm kê', fresh = !take || take.state === 'DRAFT', year = new Date().getFullYear();
  if (bad) return <Sheet title={title} open onClose={onClose}><Failed error={bad} retry={() => { void opt.refetch(); void units.refetch(); void names.refetch(); }} /></Sheet>;
  if (!opt.data || !units.data || !names.data) return <Sheet title={title} open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const o = opt.data, initial: StocktakeInput = take ? { name: take.name, scope: take.scope, plannedOn: take.plannedOn, blind: take.blind, committee: take.committee, memberIds: take.memberIds, decisionNo: take.decisionNo, conclusion: take.conclusion, note: take.note, updatedAt: take.updatedAt }
    : { name: `Kiểm kê tài sản năm ${year}`, scope: { bookIds: [], groupIds: [], unitIds: [], placeIds: [], store: true }, plannedOn: null, blind: false, committee: [{ name: '', rank: '', position: '', role: 'Chủ tịch hội đồng', signTitle: 'CHỦ TỊCH HĐKK', slot: 'chair', showName: true }], memberIds: [], decisionNo: '', conclusion: '', note: '' };
  return <FormSheet wide title={title} initial={initial} schema={StocktakeInput} path={take ? `/stocktakes/${take.id}` : '/stocktakes'} method={take ? 'PUT' : 'POST'} save={take ? 'Lưu' : 'Lập đợt'} onClose={onClose} onSaved={onSaved}>
    {({ v, set, err }) => {
      const scope = (p: Partial<CountScope>) => set({ scope: { ...v.scope, ...p } }), seat = (i: number, p: Partial<StocktakeInput['committee'][number]>) => set({ committee: v.committee.map((m, k) => k === i ? { ...m, ...p } : m) });
      return <>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]"><Field label="Tên đợt kiểm kê" value={v.name} onChange={(e) => set({ name: e.target.value })} error={err.name} /><DayField label="Dự kiến xong ngày" value={v.plannedOn} onChange={(plannedOn) => set({ plannedOn })} error={err.plannedOn} /></div>
        {fresh ? <section className="flex flex-col gap-4 border-t border-vien pt-3.5"><h3 className="font-semibold">Phạm vi</h3>
          <ManyPick label="Khoa, phòng" items={units.data!.filter((u) => u.active)} value={v.scope.unitIds} onChange={(unitIds) => scope({ unitIds })} empty="Để trống là toàn viện" error={err.scope} />
          <div className="grid gap-4 sm:grid-cols-2">{o.books.length > 1 && <ManyPick label="Sổ quản lý" items={o.books} value={v.scope.bookIds} onChange={(bookIds) => scope({ bookIds })} empty="Để trống là mọi sổ" />}<ManyPick label="Nhóm tài sản" items={o.groups} value={v.scope.groupIds} onChange={(groupIds) => scope({ groupIds })} empty="Để trống là mọi nhóm" /></div>
          <Check label="Gồm cả tài sản trong kho" checked={v.scope.store} onChange={(e) => scope({ store: e.target.checked })} className="-mx-2" /><Preview scope={v.scope} /></section>
          : <p className="rounded-md bg-chim px-3.5 py-2.5">Đã chốt sổ nên phạm vi giữ nguyên: {take!.scopeText}.</p>}
        <section className="flex flex-col gap-4 border-t border-vien pt-3.5"><h3 className="font-semibold">Người đi quét</h3>
          <ManyPick label="Tổ kiểm kê" items={names.data!.map((p) => ({ id: p.id, name: p.name, note: [p.profession, p.unit].filter(Boolean).join(', ') }))} value={v.memberIds} onChange={(memberIds) => set({ memberIds })} empty="Gõ tên để thêm" hint="Quét được mọi khoa trong đợt này, không cần quyền tài sản" error={err.memberIds} />
          <Check label="Kiểm mù" note="Người đi quét không thấy số liệu theo sổ, chỉ ghi những gì có thật" checked={v.blind} onChange={(e) => set({ blind: e.target.checked })} className="-mx-2" /></section>
        <section className="flex flex-col gap-3 border-t border-vien pt-3.5"><h3 className="font-semibold">Hội đồng, người ký biên bản</h3>
          {v.committee.map((m, i) => <div key={i} className="grid gap-3 border-b border-vien pb-3 last:border-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
            {m.personId ? <HolderPick label="Họ tên" value={m.personId} name={m.name} onChange={() => seat(i, { personId: undefined, name: '', position: '' })} /> : m.name ? <Field label="Họ tên" value={m.name} onChange={(e) => seat(i, { name: e.target.value })} error={err[`committee.${i}.name`]} /> : <HolderPick label="Họ tên" value={null} onChange={(p) => { const x = names.data!.find((y) => y.id === p); if (x) seat(i, { personId: x.id, name: x.name, position: [x.profession, x.unit].filter(Boolean).join(', ') }); }} error={err[`committee.${i}.name`]} />}
            <div><label htmlFor={`ghe-${i}`} className="mb-1.5 block font-medium">Vị trí ký</label><Select id={`ghe-${i}`} value={m.slot} onChange={(e) => { if (e.target.value === '__new') { setEditRole((x) => ({ ...x, [i]: true })); seat(i, { slot: 'vai_tro_moi', signTitle: '', role: '' }); return; } const s = SIGN_SLOTS.find((x) => x.key === e.target.value); seat(i, { slot: e.target.value, signTitle: s?.title ?? m.signTitle, role: s?.role ?? m.role }); }} className="h-11 w-full rounded-md border border-vien-o bg-mat px-2.5">{!SIGN_SLOTS.some((s) => s.key === m.slot) && <option value={m.slot}>{m.signTitle || m.role || 'Vai trò tự thêm'}</option>}{SIGN_SLOTS.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}<option value="__new">+ Thêm vai trò mới…</option></Select></div>
            <button type="button" aria-label={`Bỏ người ký ${i + 1}`} onClick={() => set({ committee: v.committee.filter((_, k) => k !== i) })} className="grid size-11 place-items-center self-end rounded-md hover:bg-chim"><X size={18} aria-hidden /></button>
            <div className="grid grid-cols-2 gap-3 sm:col-span-3"><Field label="Cấp bậc" value={m.rank} onChange={(e) => seat(i, { rank: e.target.value })} error={err[`committee.${i}.rank`]} /><Field label="Chức vụ ghi trên biên bản" value={m.position} onChange={(e) => seat(i, { position: e.target.value })} error={err[`committee.${i}.position`]} /></div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:col-span-3"><Check label="Hiện tên trên biên bản" note={m.showName === false ? 'Đang ẩn: bản in giữ vị trí ký, không in họ tên' : undefined} checked={m.showName !== false} onChange={(e) => seat(i, { showName: e.target.checked })} className="-mx-2" /><Button onClick={() => setEditRole((x) => ({ ...x, [i]: !x[i] }))}><Pencil size={16} aria-hidden />Thêm/sửa vai trò ký</Button></div>
            {editRole[i] && <div className="grid gap-3 sm:col-span-3 sm:grid-cols-2"><Field label="Tên vị trí ký in trên biên bản" value={m.signTitle} onChange={(e) => seat(i, { signTitle: e.target.value, slot: slotOf(e.target.value) })} error={err[`committee.${i}.signTitle`]} /><Field label="Vai trò" value={m.role} onChange={(e) => seat(i, { role: e.target.value })} error={err[`committee.${i}.role`]} /></div>}</div>)}
          <Button className="self-start" onClick={() => set({ committee: [...v.committee, { name: '', rank: '', position: '', role: 'Uỷ viên', signTitle: 'TỔ KIỂM KÊ', slot: 'team', showName: true }] })}><Plus size={16} aria-hidden />Thêm người ký</Button></section>
        <div className="grid gap-4 border-t border-vien pt-3.5 sm:grid-cols-2"><Field label="Quyết định thành lập" value={v.decisionNo} onChange={(e) => set({ decisionNo: e.target.value })} error={err.decisionNo} /><Field label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} /></div>
        {!fresh && <Area label="Kết luận của hội đồng" rows={4} value={v.conclusion} onChange={(e) => set({ conclusion: e.target.value })} error={err.conclusion} hint="In ở cuối biên bản" />}
      </>;
    }}
  </FormSheet>;
}
