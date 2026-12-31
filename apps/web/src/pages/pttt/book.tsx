/** Nhập sổ phẫu thuật xuất từ phần mềm bệnh viện: xem trước rồi mới lập phiếu nháp. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { PtttBookImport, type Me } from '@qlbs/contracts';
import { UnitOptions } from '../../components/picks.tsx';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Loading, Pick, buttonClass, table } from '../../components/ui.tsx';
import { api, unitsQuery } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', num = 'text-right tabular-nums';
export function ImportBook({ me, onClose, onDone }: { me: Me; onClose: () => void; onDone: (m: string) => void }) {
  const units = useQuery(unitsQuery).data, reach = me.access['pttt.entry'], mine = units?.filter((x) => reach === 'ALL' || reach?.includes(x.id)), [file, setFile] = useState<File | null>(null), [unitId, setUnitId] = useState<number | null>(null);
  const send = useMutation({ mutationFn: ({ f, unit, save }: { f: File; unit: number | null; save: boolean }) => api(PtttBookImport, `/pttt/cases/import?save=${save ? 1 : 0}${unit ? `&unitId=${unit}` : ''}`, new Blob([f], { type: XLSX })), onSuccess: (r, v) => { if (v.save) onDone(r.message); } }), r = send.data, test = (f: File, unit: number | null) => send.mutate({ f, unit, save: false });
  return <Sheet title="Nhập sổ phẫu thuật" note="Tệp Excel xuất từ phần mềm bệnh viện" open center onClose={onClose} foot={<div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{send.error && <Alert>{send.error.message}</Alert>}<div className="flex justify-end gap-2"><Button onClick={onClose}>Đóng</Button><Button kind="primary" disabled={!r || send.isPending || !r.add || !!r.homeless} busy={send.isPending && send.variables.save} onClick={() => send.mutate({ f: file!, unit: unitId, save: true })}>Lập phiếu nháp</Button></div></div>}><div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
    <label className={buttonClass('plain', 'h-11 w-full cursor-pointer focus-within:outline-2 focus-within:outline-chinh')}><FileSpreadsheet size={17} aria-hidden /><span className="truncate">{file?.name ?? 'Chọn tệp .xlsx'}</span><input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFile(f); test(f, unitId); } }} /></label>
    {!file && <p className="text-mo">Mỗi dòng trong sổ thành một phiếu nháp, người bệnh làm ba loại thì có ba phiếu. Chỗ sổ không có thì để trống. Nhập lại cùng một sổ không ra phiếu trùng.</p>}{send.isPending && !send.variables.save && <Loading label="Đang đọc sổ" />}
    {r && !send.isPending && <><div><p className="text-lg font-semibold">{r.message}</p>{r.same > 0 && <p className="text-mo">{count(r.same)} dòng đã có phiếu, bỏ qua.</p>}{r.other > 0 && <p className="text-mo">{count(r.other)} dòng của khoa bạn không phụ trách, bỏ qua.</p>}</div>
      {(r.homeless > 0 || unitId) && <Pick label="Khoa cho các ca chưa rõ khoa" value={unitId ?? ''} error={r.homeless ? `${count(r.homeless)} dòng chưa biết của khoa nào vì người làm chính trùng tên hoặc chưa ghi khoa` : undefined} onChange={(e) => { const x = Number(e.target.value) || null; setUnitId(x); test(file!, x); }}><option value="">Chọn khoa</option><UnitOptions units={mine} keep={unitId} /></Pick>}
      {r.units.length > 0 && <><p>Khoa lấy theo người làm chính trong hồ sơ nhân sự, sửa được ở từng phiếu.</p><div className="khoi shrink-0"><table className={table}><thead><tr><th>Khoa</th><th className="text-right!">Số phiếu</th></tr></thead><tbody>{r.units.map((x) => <tr key={x.unit}><td>{x.unit}</td><td className={num}>{count(x.rows)}</td></tr>)}</tbody></table></div></>}
      {r.names.length > 0 && <><p>{count(r.names.length)} tên trong ê-kíp để riêng, vào phiếu chọn đúng người.</p><div className="khoi shrink-0"><table className={table}><thead><tr><th>Tên trong sổ</th><th>Lý do</th><th className="text-right!">Số lần</th></tr></thead><tbody>{r.names.map((x) => <tr key={x.name}><td>{x.name}</td><td>{x.why}</td><td className={num}>{count(x.count)}</td></tr>)}</tbody></table></div></>}
      {r.services.length > 0 && <><p>{count(r.services.length)} dịch vụ chưa khớp danh mục, vào phiếu chọn lại.</p><div className="khoi shrink-0"><table className={table}><thead><tr><th>Tên trong sổ</th><th className="text-right!">Số phiếu</th></tr></thead><tbody>{r.services.map((x) => <tr key={x.name}><td>{x.name}</td><td className={num}>{count(x.count)}</td></tr>)}</tbody></table></div></>}
      {r.skippedTotal > 0 && <><p className="text-canh">{count(r.skippedTotal)} dòng không lập được phiếu.</p><div className="khoi shrink-0"><table className={table}><thead><tr><th className="w-20">Dòng</th><th>Lý do</th></tr></thead><tbody>{r.skipped.map((x) => <tr key={x.row}><td>{x.row}</td><td>{x.text}</td></tr>)}</tbody></table></div></>}</>}
  </div></Sheet>;
}
