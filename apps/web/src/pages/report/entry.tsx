import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useBlocker, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ReportDay } from '@qlbs/contracts';
import { WEEKDAYS, addDays, dm, dmyy, fillForm, monthDays, today, weekday, type Cells, type FormCol, type FormRow } from '@qlbs/rules';
import { PrintButton } from '../../components/print-button.tsx';
import { Select } from '../../components/select.tsx';
import { Alert, Button, Confirm, Dock, Failed, Loading, PageHeader, Toast, box, buttonClass, cx, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { params } from '../../lib/asset.ts';
import { readNumber, reportDayQuery, showNumber } from '../../lib/report.ts';
import { FormGrid } from './grid.tsx';

export function ReportEntryPage() {
  const q = useSearch({ from: '/khung/bao-cao' }), go = useNavigate({ from: '/bao-cao' }), { data: d, error, refetch, isPlaceholderData } = useQuery(reportDayQuery(q)), set = (v: typeof q) => void go({ search: { ...q, ...v }, replace: true }), [toast, setToast] = useState('');
  if (error && !d) return <><PageHeader title="Nhập báo cáo" /><Failed error={error} retry={() => void refetch()} /></>;
  if (!d) return <Loading label="Đang tải báo cáo" />;
  const { form, unit, day } = d; if (!form || !unit) return <><PageHeader title="Nhập báo cáo" /><p className="khoi p-6">Khoa của bạn chưa được gán mẫu báo cáo nào. Người thiết kế mẫu chọn khoa trong trang Mẫu báo cáo.</p></>;
  const units = d.forms.find((x) => x.id === form.id)!.units, view = params({ formId: form.id, unitId: unit.id, day });
  return <>
    <PageHeader title="Nhập báo cáo" note={units.length > 1 || d.forms.length > 1 ? undefined : `${unit.name}, ${form.name}`}><Link to="/bao-cao/tong-hop" search={{ formId: form.id, unitId: unit.id, day } as never} className={buttonClass()}>Xem theo kỳ</Link><PrintButton path={`/reports/view?${view}&mode=DAY`} /></PageHeader>
    <div className="flex flex-wrap items-center gap-2">
      {d.forms.length > 1 && <Select aria-label="Mẫu báo cáo" className={cx(box, 'max-w-full min-w-0')} value={form.id} onChange={(e) => set({ formId: Number(e.target.value), unitId: undefined })}>{d.forms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
      {units.length > 1 && <Select aria-label="Khoa, phòng" className={cx(box, 'max-w-full min-w-0')} value={unit.id} onChange={(e) => set({ formId: form.id, unitId: Number(e.target.value) })}>{units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
      <div className="flex items-center gap-1"><Button aria-label="Ngày trước" className="px-2.5" onClick={() => set({ day: addDays(day, -1) })}><ChevronLeft size={18} aria-hidden /></Button><input type="date" aria-label="Ngày báo cáo" className={box} value={day} max={today()} onChange={(e) => { if (e.target.value) set({ day: e.target.value }); }} /><Button aria-label="Ngày sau" className="px-2.5" disabled={day >= today()} onClick={() => set({ day: addDays(day, 1) })}><ChevronRight size={18} aria-hidden /></Button></div>
      {day !== today() && <Button onClick={() => set({ day: undefined })}>Hôm nay</Button>}
    </div>
    <MonthStrip day={day} filled={d.filled} onPick={(x) => set({ day: x })} />
    {form.note && <p className="max-w-prose text-mo">{form.note}</p>}
    <div className={cx('flex min-h-0 flex-1 flex-col gap-4', isPlaceholderData && 'pointer-events-none opacity-60')}><Entry key={`${form.id}.${unit.id}.${day}.${d.at}`} d={d} onSaved={async (m) => { await refresh('report', 'notices'); setToast(m); }} /></div>
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}

/** Cả tháng trên một dải: biết ngay ngày nào còn thiếu, chạm vào là nhập. */
function MonthStrip({ day, filled, onPick }: { day: string; filled: string[]; onPick: (d: string) => void }) {
  const now = today(), on = useRef<HTMLButtonElement>(null), had = new Set(filled), days = monthDays(day.slice(0, 7)), miss = days.filter((x) => x < now && !had.has(x)).length;
  useEffect(() => { const b = on.current, p = b?.closest('div'); if (b && p) p.scrollLeft = b.offsetLeft - p.clientWidth / 2; }, [day]);
  return <section className="khoi" aria-label={`Tháng ${Number(day.slice(5, 7))}`}><p className="flex flex-wrap gap-x-4 border-b border-vien px-3.5 py-2"><b className="font-semibold">Tháng {Number(day.slice(5, 7))}</b><span className="text-mo">Đã nhập {filled.length} ngày</span>{miss > 0 && <span className="text-canh">Còn thiếu {miss} ngày</span>}</p>
    <div className="cuon-an relative overflow-x-auto p-1.5"><ol className="flex w-max min-w-full gap-1">{days.map((x) => { const off = x > now, ok = had.has(x), w = weekday(x); return <li key={x} className="flex-1"><button ref={x === day ? on : undefined} type="button" disabled={off} aria-current={x === day ? 'date' : undefined} aria-label={`${WEEKDAYS[w]} ${dmyy(x)}, ${off ? 'chưa tới' : ok ? 'đã nhập' : 'chưa nhập'}`} onClick={() => onPick(x)}
      className={cx('flex h-12 w-full min-w-11 flex-col items-center justify-center rounded-md border font-hep lg:h-11 lg:min-w-8', x === day ? 'border-chinh bg-chinh text-white' : ok ? 'border-transparent bg-tot-nhat text-tot' : off ? 'border-transparent text-mo opacity-50' : 'border-dashed border-canh text-canh hover:bg-canh-nhat')}><span className="text-xs">{w === 7 ? 'CN' : `T${w + 1}`}</span><span className="font-semibold">{Number(x.slice(8))}</span></button></li>; })}</ol></div></section>;
}

const at = (r: { key: string }, c: { key: string }) => `${r.key}.${c.key}`;
function Entry({ d, onSaved }: { d: ReportDay; onSaved: (m: string) => Promise<void> }) {
  const form = d.form!, unit = d.unit!, rows = form.body.rows, cols = form.body.cols, [edit, setEdit] = useState<Record<string, string>>({}), host = useRef<HTMLDivElement>(null), locked = !!d.closed || d.future;
  const was = (r: string, c: string) => d.cells[r]?.[c], ins = useMemo(() => ({ rows: rows.filter((r) => !r.formula && !r.off), cols: cols.filter((c) => !c.formula && !c.off) }), [rows, cols]);
  const changed = Object.entries(edit).flatMap(([k, s]) => { const [row, col] = k.split('.') as [string, string], value = readNumber(s); return value === (was(row, col) ?? null) ? [] : [{ row, col, value }]; }), bad = changed.filter((x) => x.value === undefined).length, dirty = changed.length > 0;
  const raw = useMemo(() => { const out: Cells = structuredClone(d.cells); for (const [k, s] of Object.entries(edit)) { const [r, c] = k.split('.') as [string, string], n = readNumber(s); if (typeof n === 'number') (out[r] ??= {})[c] = n; else delete out[r]?.[c]; } return fillForm(form.body, out); }, [d.cells, edit, form.body]);
  const save = useMutation({ mutationFn: () => api(null, '/reports/day', { formId: form.id, unitId: unit.id, day: d.day, at: d.at, cells: changed }, 'PUT') as Promise<{ message: string }>, onSuccess: (r) => { setEdit({}); return onSaved(r.message); } }), send = () => { if (dirty && !bad && !save.isPending) save.mutate(); };
  const leave = useBlocker({ shouldBlockFn: () => dirty && !save.isSuccess, enableBeforeUnload: () => dirty, withResolver: true });
  useEffect(() => { const h = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); send(); } }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); });
  const value = (r: FormRow, c: FormCol) => edit[at(r, c)] ?? showNumber(was(r.key, c.key)), empty = (r: FormRow, c: FormCol) => !value(r, c), fill = (l: FormRow[], n: (r: FormRow, c: FormCol) => number | undefined) => setEdit((o) => { const next = { ...o }; for (const r of l) for (const c of ins.cols) if (empty(r, c)) { const v = n(r, c); if (v !== undefined) next[at(r, c)] = String(v).replace('.', ','); } return next; });
  const last = ins.rows.filter((r) => r.how === 'LAST'), carry = d.before && last.some((r) => ins.cols.some((c) => empty(r, c) && d.before!.cells[r.key]?.[c.key] !== undefined)) ? d.before : null, blank = ins.rows.some((r) => ins.cols.some((c) => empty(r, c)));
  /** Mũi tên và Enter đi giữa các ô như trong bảng tính. */
  const move = (e: KeyboardEvent<HTMLInputElement>, r: FormRow, c: FormCol) => {
    const t = e.currentTarget, ri = ins.rows.indexOf(r), ci = ins.cols.indexOf(c), end = t.selectionStart === t.value.length && t.selectionEnd === t.value.length, start = t.selectionStart === 0 && t.selectionEnd === 0, all = t.selectionStart === 0 && t.selectionEnd === t.value.length;
    const to = e.key === 'ArrowDown' || e.key === 'Enter' ? [ri + 1, ci] : e.key === 'ArrowUp' ? [ri - 1, ci] : e.key === 'ArrowRight' && (end || all) ? [ri, ci + 1] : e.key === 'ArrowLeft' && (start || all) ? [ri, ci - 1] : null; if (!to) return;
    const a = ins.rows[to[0]!], b = ins.cols[to[1]!]; e.preventDefault(); if (a && b) host.current?.querySelector<HTMLInputElement>(`[data-o="${at(a, b)}"]`)?.focus();
  };
  const cell = (r: FormRow, c: FormCol) => { if (r.formula || c.formula || r.off || c.off || locked) return <span className="px-2">{showNumber(raw[r.key]?.[c.key])}</span>; const k = at(r, c), s = value(r, c), wrong = readNumber(s) === undefined, mod = k in edit && readNumber(s) !== (was(r.key, c.key) ?? null); return <input data-o={k} inputMode="decimal" autoComplete="off" aria-label={`${r.label}, ${c.label}`} aria-invalid={wrong} value={s} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => move(e, r, c)} onChange={(e) => { const t = e.target.value; setEdit((o) => ({ ...o, [k]: t })); }} className={cx('h-11 w-16 rounded border px-2 text-right tabular-nums lg:h-8 lg:w-26', wrong ? 'border-gap bg-gap-nhat text-gap' : mod ? 'border-chinh bg-chinh-nhat' : 'border-vien bg-mat hover:border-vien-o')} />; };
  return <>
    {d.closed && <p className="flex items-center gap-2 rounded-md bg-chim px-3.5 py-2.5"><Lock size={17} aria-hidden />Số liệu từ {dmyy(d.closed.from)} đến {dmyy(d.closed.to)} đã chốt{d.closed.by && ` bởi ${d.closed.by}`}, chỉ xem.</p>}
    <section className="khoi" ref={host}><div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-vien px-3.5 py-2"><h2 className="font-semibold">{WEEKDAYS[weekday(d.day)]}, {dmyy(d.day)}</h2><p className="text-mo">{d.at ? `${d.by || 'Không rõ ai'} nhập lúc ${when(d.at)}` : 'Chưa có số liệu'}</p>
      {!locked && <div className="flex flex-wrap gap-2 lg:ml-auto">{carry && <Button onClick={() => fill(last, (r, c) => carry.cells[r.key]?.[c.key])}>Chép {last.map((r) => r.label).join(', ')} từ {dm(carry.day)}</Button>}{blank && <Button onClick={() => fill(ins.rows, () => 0)}>Điền 0 vào ô trống</Button>}</div>}</div>
      <FormGrid body={form.body} cell={cell} tight /></section>
    {save.error && <Alert>{save.error.message}</Alert>}
    {dirty && <Dock title={`Đã sửa ${changed.length} ô`} note={bad ? `${bad} ô chưa phải là số` : 'Chưa lưu'}><Button kind="dock" disabled={save.isPending} onClick={() => setEdit({})}>Bỏ phần vừa sửa</Button><Button kind="primary" busy={save.isPending} disabled={bad > 0} onClick={send}>Lưu số liệu</Button></Dock>}
    <Confirm open={leave.status === 'blocked'} onOpenChange={(v) => { if (!v) leave.reset?.(); }} title="Đi mà không lưu?" text={<p>{changed.length} ô vừa sửa của ngày {dmyy(d.day)} sẽ mất.</p>} action="Bỏ phần vừa sửa" danger onConfirm={() => leave.proceed?.()} />
  </>;
}
