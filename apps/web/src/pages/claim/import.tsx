import { useMutation } from '@tanstack/react-query';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { ClaimImport, type BatchItem } from '@qlbs/contracts';
import { CLAIM_FIELDS, type ClaimField } from '@qlbs/rules';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Check, Field, Loading, Pick, buttonClass, table } from '../../components/ui.tsx';
import { XLSX, api } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';

type Sheets = ClaimImport['sheets'];
const F = Object.entries(CLAIM_FIELDS) as [ClaimField, string][];
/** Chọn tệp là thấy ngay kết quả; chỉ phải ghép cột khi phần mềm không nhận ra. */
export function ClaimImportSheet({ batches, batchId, onClose, onDone }: { batches: BatchItem[]; batchId?: number; onClose: () => void; onDone: (m: string, batch: number) => void }) {
  const [file, setFile] = useState<File | null>(null), [batch, setBatch] = useState(batchId ?? 0), [title, setTitle] = useState(''), [open, setOpen] = useState<string | null>(null);
  const send = useMutation({ mutationFn: (v: { f: File; b: number; save: boolean; sheets?: Sheets }) => api(ClaimImport, `/claims/import?${params({ name: v.f.name, batch: v.b || undefined, title: title.trim(), save: v.save ? 1 : 0, sheets: v.sheets && JSON.stringify(v.sheets.filter((s) => s.on).map((s) => ({ name: s.name, map: s.map }))) })}`, new Blob([v.f], { type: XLSX })), onSuccess: (r, v) => { if (v.save) onDone(r.message, r.batchId!); else setSeen(r); } }), [r, setSeen] = useState<ClaimImport | null>(null);
  const look = (f: File, b = batch, sheets?: Sheets) => send.mutate({ f, b, save: false, sheets }), change = (name: string, p: Partial<Sheets[number]>) => { const l = r!.sheets.map((s) => (s.name === name ? { ...s, ...p } : s)); setSeen({ ...r!, sheets: l }); look(file!, batch, l); }, ready = r && r.issues > 0 && r.sheets.filter((s) => s.on).every((s) => s.map.code);
  return <Sheet wide title="Nhập tệp cảnh báo BHYT từ HIS" note="Các dòng cùng mã lượt khám được gom thành một việc" open onClose={onClose} foot={<div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{send.error && <Alert>{send.error.message}</Alert>}<div className="flex items-center justify-end gap-2">{r && <p role="status" className="mr-auto font-semibold">{r.message}</p>}<Button onClick={onClose}>Đóng</Button><Button kind="primary" disabled={!ready || !file} busy={send.isPending && send.variables.save} onClick={() => send.mutate({ f: file!, b: batch, save: true, sheets: r!.sheets })}>Nhập</Button></div></div>}>
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2"><div><p className="mb-1.5 font-medium">Tệp Excel</p><label className={buttonClass('plain', 'h-11 w-full cursor-pointer focus-within:outline-2 focus-within:outline-chinh')}><FileSpreadsheet size={17} aria-hidden /><span className="truncate">{file?.name ?? 'Chọn tệp .xlsx'}</span><input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFile(f); setSeen(null); setTitle(f.name.replace(/\.xlsx?$/i, '')); look(f); } }} /></label></div>
        <Pick label="Đưa vào" value={batch} onChange={(e) => { const b = Number(e.target.value); setBatch(b); if (file) look(file, b, r?.sheets); }}><option value={0}>Đợt mới</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Pick>{!batch && file && <Field label="Tên đợt" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />}</div>
      {!file && <p className="text-mo">Tối đa 15 MB, 20.000 dòng. Dòng giống hệt dòng đã có trong đợt sẽ được bỏ qua, nên nhập lại cùng một tệp không bị lặp. Tệp có cột Bác sĩ thì phần mềm giao luôn cho người đó.</p>}
      {send.isPending && !r && <Loading label="Đang đọc tệp" />}
      {r && <div className="flex flex-col gap-3">{r.sheets.map((s) => <section key={s.name} className="khoi shrink-0"><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2"><Check label={<span className="font-semibold">{s.name}</span>} note={s.on ? [s.map.code ? `Thêm ${count(s.add)} dòng` : 'Chưa chọn cột mã lượt khám', s.same && `${count(s.same)} dòng trùng, bỏ qua`, s.bad && `${count(s.bad)} dòng thiếu mã lượt khám`].filter(Boolean).join(', ') : `${count(s.rows)} dòng, không nhập`} checked={s.on} onChange={(e) => change(s.name, { on: e.target.checked })} />{s.on && <Button aria-expanded={open === s.name || !s.map.code} onClick={() => setOpen(open === s.name ? null : s.name)}>Ghép cột</Button>}</div>
        {s.on && (open === s.name || !s.map.code) && <div className="grid gap-3 border-t border-vien p-3.5 sm:grid-cols-2 lg:grid-cols-3">{F.map(([f, l]) => <Pick key={f} label={l} value={s.map[f] ?? ''} error={f === 'code' && !s.map.code ? 'Bắt buộc' : undefined} onChange={(e) => change(s.name, { map: { ...s.map, [f]: e.target.value || undefined } })}><option value="">Không có</option>{s.headers.map((h, i) => <option key={i} value={h}>{h}</option>)}</Pick>)}</div>}
        {s.on && s.sample.length > 0 && <div className="overflow-x-auto border-t border-vien"><table className={table}><thead><tr>{F.filter(([f]) => s.map[f]).map(([f, l]) => <th key={f}>{l}</th>)}</tr></thead><tbody>{s.sample.map((x, i) => <tr key={i}>{F.filter(([f]) => s.map[f]).map(([f]) => <td key={f} className="max-w-56 truncate">{x[f]}</td>)}</tr>)}</tbody></table></div>}</section>)}
        {r.auto > 0 && <p>{count(r.auto)} lượt sẽ được giao ngay theo tên bác sĩ trong tệp.</p>}</div>}
    </div></Sheet>;
}
