import { useMutation, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { AssetDetail, VoucherInput, type VoucherDetail, type VoucherKind } from '@qlbs/contracts';
import { CONDITIONS, VOUCHERS, today, type AssetStatus } from '@qlbs/rules';
import { FormSheet, Sheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Area, Check, Failed, Field, Loading, Pick, cx } from '../../components/ui.tsx';
import { api, unitsQuery } from '../../lib/api.ts';
import { condition, optionsQuery, status } from '../../lib/asset.ts';
import { DayField, HolderPick, MoneyField, PlaceOptions, UnitOptions } from './parts.tsx';

/** Thông tin tài sản hiện kèm từng dòng để người lập thấy đang chọn đúng máy. */
export interface Chosen { id: number; code: string; name: string; unit: string; place: string; status: AssetStatus; condition?: string; bookId: number }
type Form = VoucherInput;
const id = (v: string) => Number(v) || null;

/** Quét tem hoặc gõ mã để thêm vào chứng từ. */
function AddLine({ kind, has, onAdd }: { kind: VoucherKind; has: (id: number) => boolean; onAdd: (a: Chosen) => void }) {
  const [code, setCode] = useState(''), rule = VOUCHERS[kind];
  const find = useMutation({ mutationFn: async (c: string) => {
    const { id: one } = await api(null, `/assets/find?code=${encodeURIComponent(c)}`) as { id: number }; if (has(one)) throw new Error('Tài sản này đã có trong chứng từ');
    const a = await api(AssetDetail, `/assets/${one}`); if (!rule.from.includes(a.status)) throw new Error(`${a.code} ${status(a.status).toLowerCase()} nên không lập ${rule.label} được`); return a;
  }, onSuccess: (a) => { onAdd({ ...a, unit: a.unit || 'Trong kho' }); setCode(''); } });
  return <div><Field label="Thêm tài sản" value={code} placeholder="Quét tem hoặc gõ mã, số máy rồi Enter" autoComplete="off" onChange={(e) => { setCode(e.target.value); if (find.error) find.reset(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (code.trim() && !find.isPending) find.mutate(code.trim()); } }} error={find.error?.message} hint={find.isPending ? 'Đang tìm' : undefined} /></div>;
}
export function VoucherForm({ kind, chosen, voucher, onClose, onSaved }: { kind: VoucherKind; chosen: Chosen[]; voucher?: VoucherDetail; onClose: () => void; onSaved: (r: { message: string; id?: number }) => void | Promise<unknown> }) {
  const opt = useQuery(optionsQuery), units = useQuery(unitsQuery), [known, setKnown] = useState(() => new Map(chosen.map((c) => [c.id, c]))), rule = VOUCHERS[kind], title = voucher ? `Sửa ${voucher.code}` : `Lập chứng từ ${rule.label.toLowerCase()}`;
  if (opt.error || units.error) return <Sheet title={title} open onClose={onClose}><Failed error={(opt.error ?? units.error)!} retry={() => { void opt.refetch(); void units.refetch(); }} /></Sheet>;
  if (!opt.data || !units.data) return <Sheet title={title} open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const o = opt.data, initial: Form = voucher
    ? { kind, day: voucher.day, toUnitId: voucher.toUnitId, toPlaceId: voucher.toPlaceId, toHolderId: voucher.toHolderId, supplierId: voucher.supplierId, decisionNo: voucher.decisionNo, reason: voucher.reason, note: voucher.note, lines: voucher.lines.map((l) => ({ assetId: l.assetId, amount: l.amount, condition: l.condition, note: l.note })), send: true, updatedAt: voucher.updatedAt }
    : { kind, day: today(), toUnitId: null, toPlaceId: null, toHolderId: null, supplierId: null, decisionNo: '', reason: '', note: '', lines: chosen.map((c) => ({ assetId: c.id, amount: 0, condition: null, note: '' })), send: true };
  return <FormSheet wide title={title} note={rule.hint} initial={initial} schema={VoucherInput} path={voucher ? `/vouchers/${voucher.id}` : '/vouchers'} method={voucher ? 'PUT' : 'POST'} save={(v) => v.send ? 'Gửi duyệt' : 'Lưu nháp'} saveClean onClose={onClose} onSaved={onSaved}>
    {({ v, set, err }) => {
      const line = (i: number, p: Partial<Form['lines'][number]>) => set({ lines: v.lines.map((l, k) => k === i ? { ...l, ...p } : l) }), move = rule.to === 'MUST' || rule.to === 'MAY';
      return <>
        <div className="grid gap-4 sm:grid-cols-2">
          <DayField label="Ngày thực hiện" max={today()} value={v.day} onChange={(day) => set({ day: day ?? '' })} error={err.day && 'Chọn ngày'} />
          {move && <Pick label={kind === 'TRANSFER' ? 'Chuyển đến khoa, phòng' : 'Giao cho khoa, phòng'} value={v.toUnitId ?? ''} onChange={(e) => set({ toUnitId: id(e.target.value), toPlaceId: null, toHolderId: null })} error={err.toUnitId}><option value="">{rule.to === 'MUST' ? 'Chọn nơi nhận' : 'Để trong kho'}</option><UnitOptions units={units.data} keep={v.toUnitId} /></Pick>}
          {rule.to && <Pick label={rule.to === 'PLACE' ? 'Cất ở kho, phòng' : 'Vị trí đặt'} value={v.toPlaceId ?? ''} onChange={(e) => set({ toPlaceId: id(e.target.value) })} error={err.toPlaceId}><option value="">Chưa rõ</option>{rule.to === 'PLACE' ? o.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>) : <PlaceOptions places={o.places} unitId={v.toUnitId} keep={v.toPlaceId} />}</Pick>}
          {move && v.toUnitId && <HolderPick label="Người nhận" value={v.toHolderId} name={voucher?.toHolder} unitId={v.toUnitId} onChange={(toHolderId) => set({ toHolderId })} error={err.toHolderId} />}
          {rule.supplier && <Pick label={rule.supplier} value={v.supplierId ?? ''} onChange={(e) => set({ supplierId: id(e.target.value) })}><option value="">Không ghi</option>{o.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>}
          <Field label="Số quyết định, căn cứ" value={v.decisionNo} onChange={(e) => set({ decisionNo: e.target.value })} error={err.decisionNo} />
        </div>
        <Area label="Lý do" value={v.reason} onChange={(e) => set({ reason: e.target.value })} error={err.reason} />
        <section className="flex flex-col gap-3 border-t border-vien pt-3.5">
          <h3 className="font-semibold">Tài sản <span className="font-normal text-mo">{v.lines.length}</span></h3>
          <AddLine kind={kind} has={(x) => v.lines.some((l) => l.assetId === x)} onAdd={(a) => { setKnown((m) => new Map(m).set(a.id, a)); set({ lines: [...v.lines, { assetId: a.id, amount: 0, condition: null, note: '' }] }); }} />
          {err.lines && <p className="text-gap">{err.lines}</p>}
          <ul className="flex flex-col">{v.lines.map((l, i) => { const a = known.get(l.assetId); return <li key={l.assetId} className={cx('flex flex-col gap-2 border-b border-vien py-2.5 last:border-0', Object.keys(err).some((k) => k.startsWith(`lines.${i}.`)) && 'bg-gap-nhat')}>
            <div className="flex items-start gap-2"><p className="min-w-0 flex-1"><span className="font-medium">{a?.name}</span> <span className="font-hep text-mo">{a?.code}</span><span className="block text-sm text-mo">{[a?.unit, a?.place, a?.condition && condition(a.condition)].filter(Boolean).join(', ')}</span></p><button type="button" aria-label={`Bỏ ${a?.code}`} onClick={() => set({ lines: v.lines.filter((_, k) => k !== i) })} className="-mt-1.5 grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={17} aria-hidden /></button></div>
            <div className="grid gap-2 sm:grid-cols-3">
              {rule.amount && <MoneyField bare label={`${rule.amount} của ${a?.code}`} value={l.amount} onChange={(amount) => line(i, { amount })} error={err[`lines.${i}.amount`]} hint={rule.amount} />}
              {rule.condition && <Select aria-label={`Tình trạng ${a?.code}`} value={l.condition ?? ''} onChange={(e) => line(i, { condition: (e.target.value || null) as never })} className="h-11 rounded-md border border-vien-o bg-mat px-2.5 lg:h-9"><option value="">Tình trạng không đổi</option>{Object.entries(CONDITIONS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select>}
              <input aria-label={`Ghi chú ${a?.code}`} placeholder={kind === 'UPGRADE' ? 'Nâng cấp gì, sẽ ghi vào cấu hình' : 'Ghi chú'} value={l.note} onChange={(e) => line(i, { note: e.target.value })} className={cx('h-11 rounded-md border border-vien-o bg-mat px-3 lg:h-9', !rule.amount && !rule.condition ? 'sm:col-span-3' : rule.amount && rule.condition ? '' : 'sm:col-span-2')} />
            </div></li>; })}</ul>
        </section>
        <Field label="Ghi chú chung" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} />
        <Check label="Gửi duyệt ngay" note="Bỏ chọn thì lưu nháp. Hồ sơ tài sản chỉ thay đổi khi chứng từ được duyệt." checked={v.send} onChange={(e) => set({ send: e.target.checked })} className="-mx-2" />
      </>;
    }}
  </FormSheet>;
}
