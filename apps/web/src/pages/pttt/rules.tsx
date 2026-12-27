import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { PtttRuleInput, type PtttRuleItem } from '@qlbs/contracts';
import { configProblem, dmyy, ruleOn, today, type PtttConfig } from '@qlbs/rules';
import { DayField, NumField } from '../../components/picks.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Part, Split } from '../../components/side.tsx';
import { Button, Check, Confirm, Failed, Field, Loading, PageHeader, Tag, Toast, box, cx } from '../../components/ui.tsx';
import { api, meQuery, refresh } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { rulesQuery } from '../../lib/pttt.ts';
import { AllowanceTable, NumCell, RatioTable } from './parts.tsx';

const head = 'border-t border-vien pt-3.5 font-semibold', OUTER = [['goi', 'Trọn gói'], ['yeuCau', 'Theo yêu cầu']] as const, percent = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}%`;
/** Các nơi nhận phần ngoài khối điều trị; thêm, bớt, đổi tên được. */
function OuterEdit({ c, onChange }: { c: PtttConfig; onChange: (c: PtttConfig) => void }) {
  return <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">{OUTER.map(([k, title]) => { const l = c.outer[k], put = (next: typeof l) => onChange({ ...c, outer: { ...c.outer, [k]: next } }); return <div key={k}><p className="mb-1.5 font-medium">{title}</p><ul className="flex flex-col gap-1.5">{l.map((x, i) => <li key={i} className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-1.5"><input aria-label={`${title}, nơi nhận ${i + 1}`} className={cx(box, 'min-w-0')} value={x.name} maxLength={100} onChange={(e) => put(l.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} /><NumCell label={`${title}, phần trăm của ${x.name || `nơi nhận ${i + 1}`}`} value={x.percent} onChange={(n) => put(l.map((y, j) => (j === i ? { ...y, percent: n } : y)))} /><button type="button" aria-label={`Bỏ ${x.name || 'dòng này'}`} onClick={() => put(l.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={16} aria-hidden /></button></li>)}</ul>{l.length < 20 && <Button kind="quiet" className="mt-1.5" onClick={() => put([...l, { name: '', percent: 0 }])}><Plus size={16} aria-hidden />Thêm nơi nhận</Button>}</div>; })}</div>;
}
function RuleForm({ r, from, onClose, onSaved }: { r?: PtttRuleItem; from: PtttRuleItem; onClose: () => void; onSaved: (m: string) => void }) {
  const initial = { name: r?.name ?? '', fromDay: r?.fromDay ?? '', basis: r?.basis ?? '', official: r?.official ?? false, config: structuredClone(from.config), updatedAt: r?.updatedAt };
  return <FormSheet<typeof initial> wide title={r ? 'Sửa bộ tỷ lệ' : 'Thêm bộ tỷ lệ'} note={r ? undefined : `Chép sẵn từ "${from.name}", chỉ cần sửa chỗ khác`} initial={initial} schema={PtttRuleInput} path={r ? `/pttt/rules/${r.id}` : '/pttt/rules'} method={r ? 'PUT' : 'POST'} onClose={onClose} onSaved={(x) => onSaved(x.message)}>{({ v, set, err }) => { const c = v.config, bad = configProblem(c), put = (config: PtttConfig) => set({ config }); return <>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]"><Field label="Tên bộ tỷ lệ" value={v.name} error={err.name} placeholder="Ví dụ: Quyết định năm 2027" onChange={(e) => set({ name: e.target.value })} />{r ? <Field label="Áp dụng từ" value={dmyy(r.fromDay)} readOnly hint="Muốn đổi ngày thì thêm bộ mới" /> : <DayField label="Áp dụng từ" value={v.fromDay || null} error={err.fromDay} onChange={(d) => set({ fromDay: d ?? '' })} />}</div>
    <Field label="Căn cứ" value={v.basis} error={err.basis} placeholder="Số, ngày của quyết định" onChange={(e) => set({ basis: e.target.value })} /><Check label="Đã có văn bản chính thức" note="Chưa chọn thì phiếu ghi rõ đang tính theo bản tham khảo" checked={v.official} onChange={(e) => set({ official: e.target.checked })} />
    <h3 className={head}>Tỷ lệ chia</h3><RatioTable c={c} onChange={put} />{bad ? <p role="alert" className="text-gap">{bad}</p> : <p className="text-tot">Các cách chia đều đủ 100%.</p>}
    <h3 className={head}>Phần ngoài khối điều trị</h3><OuterEdit c={c} onChange={put} />
    <h3 className={head}>Phụ cấp phẫu thuật</h3><AllowanceTable a={c.allowance} onChange={(allowance) => put({ ...c, allowance })} /><div className="sm:w-64"><NumField label="Thủ thuật bằng bao nhiêu % phẫu thuật" value={Number.isNaN(c.allowance.procedureFactor) ? null : Math.round(c.allowance.procedureFactor * 1e6) / 1e4} min={0} max={100} step="any" onChange={(n) => put({ ...c, allowance: { ...c.allowance, procedureFactor: n / 100 } })} /></div>
  </>; }}</FormSheet>;
}
export function PtttRulesPage() {
  const me = useSuspenseQuery(meQuery).data!, edit = can(me, 'pttt.setup'), { data, error, refetch } = useQuery(rulesQuery), [at, setAt] = useState<number | null>(null), [form, setForm] = useState<{ r?: PtttRuleItem; from: PtttRuleItem } | null>(null), [drop, setDrop] = useState(false), [toast, setToast] = useState('');
  const done = async (m: string) => { setForm(null); setDrop(false); setToast(m); await refresh('pttt'); }, one = data?.find((x) => x.id === at), remove = useMutation({ mutationFn: () => api(null, `/pttt/rules/${at}`, {}, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAt(null); void done(r.message); } });
  if (error && !data) return <Failed error={error} retry={() => void refetch()} />; if (!data) return <Loading label="Đang tải bộ tỷ lệ" />; const now = ruleOn(data, today()), first = data[data.length - 1];
  return <>
    <PageHeader title="Tỷ lệ chia PT/TT" note="Phiếu tính theo bộ áp dụng vào ngày thực hiện">{edit && data[0] && <Button kind="primary" onClick={() => setForm({ from: data[0]! })}><Plus size={17} aria-hidden />Thêm bộ tỷ lệ</Button>}</PageHeader>
    <Split title={one?.name ?? 'Bộ tỷ lệ'} note={one && `Áp dụng từ ${dmyy(one.fromDay)}`} onClose={() => setAt(null)} side={one ? <>
      {edit && <div className="flex flex-wrap gap-2 border-b border-vien px-4 py-3">{one.used ? <Button onClick={() => setForm({ from: one })}><Copy size={16} aria-hidden />Chép thành bộ mới</Button> : <><Button onClick={() => setForm({ r: one, from: one })}><Pencil size={16} aria-hidden />Sửa</Button><Button onClick={() => setForm({ from: one })}><Copy size={16} aria-hidden />Chép thành bộ mới</Button>{one !== first && <Button onClick={() => { remove.reset(); setDrop(true); }}><Trash2 size={16} aria-hidden />Xoá…</Button>}</>}</div>}
      {one.used > 0 && <p className="border-b border-vien bg-chim px-4 py-3">{count(one.used)} phiếu đã hoàn tất theo bộ này nên không sửa được. Muốn đổi thì thêm bộ mới với ngày áp dụng mới.</p>}
      <Part title="Tỷ lệ chia"><RatioTable c={one.config} />{one.basis && <p className="mt-2 text-mo">{one.basis}</p>}</Part>
      <Part title="Phần ngoài khối điều trị">{OUTER.map(([k, title]) => <div key={k} className="mb-3 last:mb-0"><p className="font-medium">{title}</p><ul>{one.config.outer[k].map((x) => <li key={x.name} className="flex justify-between gap-3 border-b border-vien py-1"><span>{x.name}</span><span className="tabular-nums">{percent(x.percent)}</span></li>)}</ul></div>)}</Part>
      <Part title="Phụ cấp phẫu thuật"><AllowanceTable a={one.config.allowance} /><p className="mt-2 text-mo">Thủ thuật bằng {percent(one.config.allowance.procedureFactor * 100)} mức phẫu thuật cùng loại.</p></Part></> : null}>
      <ul className="khoi">{data.map((x) => <li key={x.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={x.id === at} onClick={() => setAt(x.id)} className={cx('flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-mat2', x.id === at && 'bg-chinh-nhat')}><span className="min-w-0"><span className="block font-semibold">{x.name}</span><span className="block text-mo">Từ {dmyy(x.fromDay)}{x.used > 0 && `, ${count(x.used)} phiếu đã hoàn tất`}</span></span><span className="flex gap-1.5">{x === now && <Tag tone="tot">Đang áp dụng</Tag>}{!x.official && <Tag tone="canh">Bản tham khảo</Tag>}</span></button></li>)}</ul>
    </Split>
    {form && <RuleForm {...form} onClose={() => setForm(null)} onSaved={(m) => void done(m)} />}{one && <Confirm open={drop} onOpenChange={setDrop} title={`Xoá bộ "${one.name}"?`} text={<p>Phiếu nháp đang theo bộ này chuyển về bộ liền trước và phải lưu lại để tính lại tiền.</p>} action="Xoá bộ tỷ lệ" danger busy={remove.isPending} error={remove.error?.message} onConfirm={() => remove.mutate()} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
