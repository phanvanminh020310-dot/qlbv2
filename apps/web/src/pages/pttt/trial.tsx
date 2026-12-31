import { useState } from 'react';
import { EXTRA_BASIS, PTTT_CLASSES, PTTT_METHODS, PTTT_MODES, calculate, extraItems, extraLines, extraOf, outerShares, requestMoney, sectionName, type PtttConfig, type PtttMethod, type PtttMode } from '@qlbs/rules';
import { NumField } from '../../components/picks.tsx';
import { Pick, Segment } from '../../components/ui.tsx';
import { Dong, MoneyTable, RuleNote, dong, options } from './parts.tsx';

/** Tính thử theo đúng bộ tỷ lệ đang xem: cùng công thức với phiếu thật, không lưu gì. */
export function TrialBox({ rule }: { rule: { name: string; basis: string; official: boolean; config: PtttConfig } }) {
  const c = rule.config, all = [...new Set(extraOf(c).map((x) => x.section))].flatMap((section) => extraItems(c, section).map((item) => ({ section, item })));
  const [v, setV] = useState({ mode: 'GOI' as PtttMode, method: 'CHI_TIET' as PtttMethod, deptCount: 1, base: null as number | null, qty: 1, unitPrice: null as number | null, cost: null as number | null, klass: '', pick: 0 }), set = (p: Partial<typeof v>) => setV((o) => ({ ...o, ...p }));
  const asked = v.mode === 'YEU_CAU', pay = v.mode === 'PHU_CAP', part = v.mode === 'KHOAN', at = part ? all[v.pick] ?? all[0] : undefined, lines = at ? extraLines(c, at.section, at.item) : [], basis = lines[0]?.basis, fixed = basis === 'DONG', qty = v.qty > 0 ? v.qty : 0, klass = pay ? v.klass || 'P1' : v.klass;
  const money = asked ? requestMoney(qty, v.unitPrice ?? 0, v.cost ?? 0, true) : { price: 0, base: pay || fixed ? 0 : v.base ?? 0 }, shape = { mode: v.mode, method: asked ? v.method : 'CHI_TIET' as const, deptCount: v.deptCount, section: at?.section, item: at?.item }, r = calculate(c, { ...shape, base: money.base, qty, klass }), outer = outerShares(c, v.mode, money.base, { ...shape, qty });
  const per = (n: number | null) => (part && fixed ? null : n);
  return <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2"><section className="khoi flex flex-col gap-4 p-4" aria-label="Số liệu để tính">
      <div><p className="mb-1.5 font-medium">Hình thức</p><Segment className="max-w-full" label="Hình thức" value={v.mode} options={options(PTTT_MODES)} onChange={(mode) => set({ mode })} /></div>
      {part && <Pick label="Mục, nội dung" value={v.pick} onChange={(e) => set({ pick: Number(e.target.value) })}>{all.map((x, i) => <option key={i} value={i}>{sectionName(x.section)}: {x.item}</option>)}</Pick>}
      {!part && <div className="flex flex-wrap gap-4"><div><p className="mb-1.5 font-medium">Số khoa</p><Segment className="max-w-full" label="Số khoa" value={String(v.deptCount)} options={[{ id: '1', label: 'Một khoa' }, { id: '2', label: 'Hai khoa' }]} onChange={(n) => set({ deptCount: Number(n) })} /></div>{asked && <div><p className="mb-1.5 font-medium">Cách chia</p><Segment className="max-w-full" label="Cách chia" value={v.method} options={options(PTTT_METHODS)} onChange={(method) => set({ method })} /></div>}</div>}
      {v.mode === 'GOI' && <Dong label="Tiền chênh lệch" value={v.base} hint="Giá thu của gói trừ chi phí" onChange={(base) => set({ base })} />}
      {part && (fixed ? <NumField label="Số lần" value={v.qty} min={0} step="any" onChange={(n) => set({ qty: n })} /> : <Dong label="Số tiền đem chia" value={v.base} hint={basis === 'CHUA_RO' ? 'Quyết định chưa ghi rõ tính trên giá, doanh thu hay lợi nhuận' : basis && `Tỷ lệ là ${EXTRA_BASIS[basis]}`} onChange={(base) => set({ base })} />)}
      {asked && <div className="grid grid-cols-1 gap-4 sm:grid-cols-3"><NumField label="Số lượng" value={v.qty} min={0} step="any" onChange={(n) => set({ qty: n })} /><Dong label="Giá theo yêu cầu" value={v.unitPrice} onChange={(unitPrice) => set({ unitPrice })} /><Dong label="Chi phí" value={v.cost} onChange={(cost) => set({ cost })} /></div>}
      <Pick label="Loại PT/TT" value={klass} hint="Có loại thì phụ cấp tự cộng, trừ phiếu trọn gói" onChange={(e) => set({ klass: e.target.value })}>{!pay && <option value="">Không có loại</option>}{options(PTTT_CLASSES).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Pick>
    </section><section className="khoi flex flex-col gap-4 p-4" aria-label="Kết quả">
      {!pay && !fixed && <p><span className="text-mo">{asked ? `Tiền thu ${dong(money.price)}, đem chia ` : 'Đem chia '}</span><span className="text-lg font-semibold tabular-nums">{dong(money.base)}</span></p>}
      <MoneyTable total={pay ? undefined : 'Cộng'} groups={[{ title: pay ? 'Phụ cấp, Quỹ bệnh viện chi' : 'Chia cho người', rows: r.people.filter((x) => (pay ? x.position > 0 : x.percent !== null)).map((x) => ({ name: x.role, percent: per(x.percent), amount: x.amount })) }, { title: 'Vào quỹ khoa', rows: r.funds.map((x) => ({ name: x.name || (x.side ? 'Khoa phối hợp' : 'Khoa chính'), percent: per(x.percent), amount: x.amount })) }, { title: 'Quỹ bệnh viện và các ban, phòng', rows: outer.map((x) => ({ ...x, percent: per(x.percent) })) }]} />
      {r.allowanceTotal > 0 && <MoneyTable groups={[{ title: 'Phụ cấp, Quỹ bệnh viện chi', rows: r.people.filter((x) => x.allowance > 0).map((x) => ({ name: x.role, percent: null, amount: x.allowance })) }]} />}
      <RuleNote r={rule} /></section></div>;
}
