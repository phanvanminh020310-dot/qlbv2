import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PTTT_CLASSES, PTTT_METHODS, PTTT_MODES, allowanceRates, calculate, outerShares, requestMoney, ruleOn, today, type PtttMethod, type PtttMode } from '@qlbs/rules';
import { DayField, NumField } from '../../components/picks.tsx';
import { Failed, Loading, PageHeader, Pick, Segment } from '../../components/ui.tsx';
import { rulesQuery } from '../../lib/pttt.ts';
import { Dong, MoneyTable, RuleNote, dong } from './parts.tsx';

export const options = <T extends string>(o: Record<T, string>) => Object.entries(o).map(([id, label]) => ({ id: id as T, label: label as string }));
/** Tính thử: cùng công thức với phiếu thật, không lưu gì. */
export function PtttTrialPage() {
  const { data: rules, error, refetch } = useQuery(rulesQuery), [v, setV] = useState({ mode: 'GOI' as PtttMode, method: 'CHI_TIET' as PtttMethod, deptCount: 1, day: today() as string | null, base: null as number | null, qty: 1, unitPrice: null as number | null, cost: null as number | null, klass: 'P1' }), set = (p: Partial<typeof v>) => setV((o) => ({ ...o, ...p }));
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!rules) return <Loading label="Đang tải bộ tỷ lệ" />;
  const rule = ruleOn(rules, v.day ?? today()), asked = v.mode === 'YEU_CAU', pay = v.mode === 'PHU_CAP', money = asked ? requestMoney(v.qty > 0 ? v.qty : 0, v.unitPrice ?? 0, v.cost ?? 0, true) : { price: 0, base: pay ? 0 : v.base ?? 0 };
  const r = rule && calculate(rule.config, { mode: v.mode, method: asked ? v.method : 'CHI_TIET', deptCount: v.deptCount, base: money.base, allowances: allowanceRates(rule.config, v.klass, v.deptCount) ?? [] });
  return <>
    <PageHeader title="Tính thử PT/TT" note="Xem trước cách chia tiền. Không lưu gì." />
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]"><section className="khoi flex flex-col gap-4 p-4" aria-label="Số liệu để tính">
      <div><p className="mb-1.5 font-medium">Hình thức</p><Segment className="max-w-full" label="Hình thức" value={v.mode} options={options(PTTT_MODES)} onChange={(mode) => set({ mode })} /></div>
      <div className="flex flex-wrap gap-4"><div><p className="mb-1.5 font-medium">Số khoa</p><Segment className="max-w-full" label="Số khoa" value={String(v.deptCount)} options={[{ id: '1', label: 'Một khoa' }, { id: '2', label: 'Hai khoa' }]} onChange={(n) => set({ deptCount: Number(n) })} /></div>{asked && <div><p className="mb-1.5 font-medium">Cách chia</p><Segment className="max-w-full" label="Cách chia" value={v.method} options={options(PTTT_METHODS)} onChange={(method) => set({ method })} /></div>}</div>
      <DayField label="Ngày thực hiện" value={v.day} hint="Lấy bộ tỷ lệ áp dụng vào ngày này" onChange={(day) => set({ day })} />
      {v.mode === 'GOI' && <Dong label="Tiền chênh lệch" value={v.base} hint="Giá thu của gói trừ chi phí" onChange={(base) => set({ base })} />}
      {asked && <><div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4"><NumField label="Số lượng" value={v.qty} min={0} step="any" onChange={(qty) => set({ qty })} /><Dong label="Giá theo yêu cầu" value={v.unitPrice} onChange={(unitPrice) => set({ unitPrice })} /></div><Dong label="Chi phí" value={v.cost} onChange={(cost) => set({ cost })} /></>}
      {pay && <Pick label="Loại PT/TT" value={v.klass} onChange={(e) => set({ klass: e.target.value })}>{options(PTTT_CLASSES).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Pick>}
    </section><section className="khoi flex flex-col gap-4 p-4" aria-label="Kết quả">{!r ? <p className="text-canh">Chưa có bộ tỷ lệ áp dụng cho ngày này.</p> : <>
      {!pay && <p><span className="text-mo">{asked ? `Tiền thu ${dong(money.price)}, đem chia ` : 'Đem chia '}</span><span className="text-lg font-semibold tabular-nums">{dong(money.base)}</span></p>}
      <MoneyTable total={pay ? undefined : 'Cộng'} groups={[{ title: pay ? 'Phụ cấp từng người' : 'Chia cho người', rows: r.people.map((x) => ({ name: x.role, percent: x.percent, amount: x.amount })) }, { title: 'Vào quỹ khoa', rows: r.funds.map((x) => ({ name: x.side ? 'Khoa phối hợp' : 'Khoa chính', percent: x.percent, amount: x.amount })) }, { title: 'Ngoài khối điều trị', rows: outerShares(rule.config, v.mode, money.base) }]} />
      <RuleNote r={rule} /></>}</section></div>
  </>;
}
