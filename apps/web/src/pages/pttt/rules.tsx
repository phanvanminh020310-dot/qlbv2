import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { PtttRuleInput, type PtttRuleItem } from '@qlbs/contracts';
import { configProblem, dmyy, isHospital, ruleOn, today, type PtttConfig } from '@qlbs/rules';
import { DayField, NumField } from '../../components/picks.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Button, Check, Confirm, Failed, Field, Loading, PageHeader, Segment, Tag, Toast, box, cx } from '../../components/ui.tsx';
import { api, meQuery, refresh } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { rulesQuery } from '../../lib/pttt.ts';
import { AllowanceTable, ExtraEdit, ExtraTable, Must, NumCell, RatioTable } from './parts.tsx';
import { TrialBox } from './trial.tsx';

const head = 'border-t border-vien pt-3.5 font-semibold', OUTER = [['goi', 'Trọn gói'], ['yeuCau', 'Theo yêu cầu']] as const, percent = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}%`;
/** Các ban, phòng nhận phần ngoài khối điều trị; Quỹ bệnh viện sửa ở bảng tỷ lệ. Thêm, bớt, đổi tên được. */
function OuterEdit({ c, onChange }: { c: PtttConfig; onChange: (c: PtttConfig) => void }) {
  return <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">{OUTER.map(([k, title]) => { const l = c.outer[k], put = (next: typeof l) => onChange({ ...c, outer: { ...c.outer, [k]: next } }); return <div key={k}><p className="mb-1.5 font-medium">{title}</p><ul className="flex flex-col gap-1.5">{l.map((x, i) => !isHospital(x.name) && <li key={i} className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-1.5"><input aria-label={`${title}, nơi nhận ${i + 1}`} className={cx(box, 'min-w-0')} value={x.name} maxLength={100} onChange={(e) => put(l.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} /><NumCell label={`${title}, phần trăm của ${x.name || `nơi nhận ${i + 1}`}`} value={x.percent} onChange={(n) => put(l.map((y, j) => (j === i ? { ...y, percent: n } : y)))} /><button type="button" aria-label={`Bỏ ${x.name || 'dòng này'}`} onClick={() => put(l.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={16} aria-hidden /></button></li>)}</ul>{l.length < 20 && <Button kind="quiet" className="mt-1.5" onClick={() => put([...l, { name: '', percent: 0 }])}><Plus size={16} aria-hidden />Thêm nơi nhận</Button>}</div>; })}</div>;
}
function RuleForm({ r, from, at, onClose, onSaved }: { /** Phần mở sẵn. */ at: 'chung' | 'khoan'; r?: PtttRuleItem; from: PtttRuleItem; onClose: () => void; onSaved: (m: string) => void }) {
  const [tab, setTab] = useState(at), initial = { name: r?.name ?? '', fromDay: r?.fromDay ?? '', basis: r?.basis ?? '', official: r?.official ?? false, config: structuredClone(from.config), updatedAt: r?.updatedAt };
  return <FormSheet<typeof initial> wide center title={r ? 'Sửa bộ tỷ lệ' : 'Thêm bộ tỷ lệ'} note={r ? undefined : `Chép sẵn từ "${from.name}", chỉ cần sửa chỗ khác`} initial={initial} schema={PtttRuleInput} path={r ? `/pttt/rules/${r.id}` : '/pttt/rules'} method={r ? 'PUT' : 'POST'} onClose={onClose} onSaved={(x) => onSaved(x.message)}>{({ v, set, err }) => { const c = v.config, bad = configProblem(c), put = (config: PtttConfig) => set({ config }); return <>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]"><Must><Field label="Tên bộ tỷ lệ" value={v.name} error={err.name} placeholder="Ví dụ: Quyết định năm 2027" onChange={(e) => set({ name: e.target.value })} /></Must>{r ? <Field label="Áp dụng từ" value={dmyy(r.fromDay)} readOnly hint="Muốn đổi ngày thì thêm bộ mới" /> : <Must><DayField label="Áp dụng từ" value={v.fromDay || null} error={err.fromDay} onChange={(d) => set({ fromDay: d ?? '' })} /></Must>}</div>
    <Field label="Căn cứ" value={v.basis} error={err.basis} placeholder="Số, ngày của quyết định" onChange={(e) => set({ basis: e.target.value })} /><Check label="Đã có văn bản chính thức" note="Chưa chọn thì phiếu ghi rõ đang tính theo bản tham khảo" checked={v.official} onChange={(e) => set({ official: e.target.checked })} />
    <Segment className="max-w-full self-start" label="Phần đang sửa" value={tab} options={[{ id: 'chung', label: 'Trọn gói, theo yêu cầu' }, { id: 'khoan', label: 'Tiền giường, bồi dưỡng, phụ cấp' }]} onChange={setTab} />
    {bad ? <p role="alert" className="text-gap">{bad}</p> : <p className="text-tot">Các tỷ lệ đã hợp lệ, trọn gói và theo yêu cầu đều đủ 100%.</p>}
    {tab === 'chung' ? <><RatioTable c={c} onChange={put} /><h3 className={head}>Các ban, phòng</h3><OuterEdit c={c} onChange={put} /></> : <>
    <h3 className={head}>Tiền giường, bồi dưỡng dịch vụ kỹ thuật, khoản khác</h3><ExtraEdit c={c} onChange={put} />
    <h3 className={head}>Phụ cấp phẫu thuật, thủ thuật</h3><AllowanceTable a={c.allowance} onChange={(allowance) => put({ ...c, allowance })} /><div className="sm:w-64"><NumField label="Thủ thuật bằng bao nhiêu % phẫu thuật" value={Number.isNaN(c.allowance.procedureFactor) ? null : Math.round(c.allowance.procedureFactor * 1e6) / 1e4} min={0} max={100} step="any" onChange={(n) => put({ ...c, allowance: { ...c.allowance, procedureFactor: n / 100 } })} /></div></>}
  </>; }}</FormSheet>;
}
const TABS = [{ id: '', label: 'Trọn gói, theo yêu cầu' }, { id: 'khoan', label: 'Tiền giường, bồi dưỡng, phụ cấp' }, { id: 'thu', label: 'Tính thử' }] as const;
const Box = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => <section className="khoi p-4"><h2 className="text-lg font-semibold">{title}</h2>{note && <p className="text-mo">{note}</p>}<div className="mt-3">{children}</div></section>;
export function PtttRulesPage() {
  const me = useSuspenseQuery(meQuery).data!, edit = can(me, 'pttt.setup'), search = useSearch({ from: '/khung/pttt/ty-le' }), go = useNavigate({ from: '/pttt/ty-le' }), { data, error, refetch } = useQuery(rulesQuery), [form, setForm] = useState<{ r?: PtttRuleItem; from: PtttRuleItem } | null>(null), [drop, setDrop] = useState(false), [toast, setToast] = useState('');
  const set = (v: Partial<typeof search>) => void go({ search: { ...search, ...v }, replace: true }), done = async (m: string) => { setForm(null); setDrop(false); setToast(m); await refresh('pttt'); }, now = ruleOn(data ?? [], today()), one = data?.find((x) => x.id === search.bo) ?? now ?? data?.[0];
  const remove = useMutation({ mutationFn: () => api(null, `/pttt/rules/${one!.id}`, {}, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { set({ bo: undefined }); void done(r.message); } });
  if (error && !data) return <Failed error={error} retry={() => void refetch()} />; if (!data) return <Loading label="Đang tải bộ tỷ lệ" />; if (!one) return <p className="khoi p-6">Chưa có bộ tỷ lệ nào.</p>; const c = one.config, tab = search.xem ?? '';
  return <>
    <PageHeader title="Tỷ lệ chia PT/TT" note="Phiếu tính theo bộ áp dụng vào ngày thực hiện">{edit && <><Button onClick={() => setForm({ from: one })}><Copy size={16} aria-hidden />Chép thành bộ mới</Button>{!one.used && one !== data[data.length - 1] && <Button onClick={() => { remove.reset(); setDrop(true); }}><Trash2 size={16} aria-hidden />Xoá…</Button>}{!one.used && <Button kind="primary" onClick={() => setForm({ r: one, from: one })}><Pencil size={16} aria-hidden />Sửa tỷ lệ</Button>}</>}</PageHeader>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><Select aria-label="Bộ tỷ lệ" className={cx(box, 'min-w-0 max-sm:w-full')} value={one.id} onChange={(e) => set({ bo: Number(e.target.value) })}>{data.map((x) => <option key={x.id} value={x.id}>{x.name.includes(dmyy(x.fromDay)) ? x.name : `${x.name}, từ ${dmyy(x.fromDay)}`}</option>)}</Select>{one === now && <Tag tone="tot">Đang áp dụng</Tag>}{!one.official && <Tag tone="canh">Bản tham khảo</Tag>}<Segment className="max-w-full lg:ml-auto" label="Phần đang xem" value={tab} options={TABS.map((x) => ({ ...x }))} onChange={(x) => set({ xem: x || undefined })} /></div>
    {one.used > 0 && <p className="khoi bg-chim! px-4 py-3">{count(one.used)} phiếu đã hoàn tất theo bộ này nên không sửa được. Muốn đổi thì chép thành bộ mới với ngày áp dụng mới.</p>}
    {tab === 'thu' ? <TrialBox key={one.id} rule={one} /> : tab === 'khoan' ? <>
      <Box title="Tiền giường, bồi dưỡng dịch vụ kỹ thuật, khoản khác" note="Dịch vụ thuộc mục nào trong danh mục thì chia theo mục đó"><ExtraTable c={c} /></Box>
      <Box title="Phụ cấp phẫu thuật, thủ thuật" note="Quỹ bệnh viện chi, theo loại PT/TT của dịch vụ. Từ 01/01/2027 chỉ phiếu chọn hình thức phụ cấp mới có"><AllowanceTable a={c.allowance} /><p className="mt-2 text-mo">Thủ thuật bằng {percent(c.allowance.procedureFactor * 100)} mức phẫu thuật cùng loại.</p></Box></> : <>
      <Box title="Tỷ lệ chia" note={one.basis}><RatioTable c={c} /></Box>
      <Box title="Các ban, phòng"><div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{OUTER.map(([k, title]) => <div key={k}><p className="font-medium">{title}</p><ul>{c.outer[k].filter((x) => !isHospital(x.name)).map((x) => <li key={x.name} className="flex justify-between gap-3 border-b border-vien py-1"><span>{x.name}</span><span className="tabular-nums">{percent(x.percent)}</span></li>)}</ul></div>)}</div></Box></>}
    {form && <RuleForm {...form} at={tab === 'khoan' ? 'khoan' : 'chung'} onClose={() => setForm(null)} onSaved={(m) => void done(m)} />}<Confirm open={drop} onOpenChange={setDrop} title={`Xoá bộ "${one.name}"?`} text={<p>Phiếu nháp đang theo bộ này chuyển về bộ liền trước và phải lưu lại để tính lại tiền.</p>} action="Xoá bộ tỷ lệ" danger busy={remove.isPending} error={remove.error?.message} onConfirm={() => remove.mutate()} />
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
