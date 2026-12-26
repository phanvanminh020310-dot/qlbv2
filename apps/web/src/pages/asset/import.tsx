import { useMutation } from '@tanstack/react-query';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { ImportResult, type AssetOptions } from '@qlbs/contracts';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Loading, Pick, Tag, buttonClass, table } from '../../components/ui.tsx';
import { XLSX, api } from '../../lib/api.ts';

/** Nhập Excel hai bước: xem thử đúng những gì sẽ xảy ra, rồi mới lưu. */
export function ImportSheet({ books, bookId, onClose, onDone }: { books: AssetOptions['books']; bookId?: number; onClose: () => void; onDone: (message: string) => void }) {
  const [book, setBook] = useState(bookId ?? books[0]?.id ?? 0), [file, setFile] = useState<File | null>(null);
  const send = useMutation({ mutationFn: ({ f, save, b }: { f: File; save: boolean; b: number }) => api(ImportResult, `/assets/import?bookId=${b}&save=${save ? 1 : 0}`, new Blob([f], { type: XLSX })), onSuccess: (r, v) => { if (v.save) onDone(r.message); } }), r = send.data, ready = r && !r.errors.length && r.add + r.change > 0;
  const look = (f: File, b = book) => { setFile(f); send.mutate({ f, b, save: false }); };
  return <Sheet wide title="Nhập, cập nhật từ Excel" note="Dòng có mã thì cập nhật, dòng không có mã thì thêm mới" open onClose={onClose} foot={<div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{send.error && <Alert>{send.error.message}</Alert>}<div className="flex justify-end gap-2"><Button onClick={onClose}>Đóng</Button><Button kind="primary" disabled={!ready || !file} busy={send.isPending && send.variables.save} onClick={() => send.mutate({ f: file!, b: book, save: true })}>{ready ? `Lưu ${(r.add + r.change).toLocaleString('vi-VN')} dòng` : 'Lưu'}</Button></div></div>}>
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2">{books.length > 1 && <Pick label="Vào sổ" value={book} onChange={(e) => { const b = Number(e.target.value); setBook(b); if (file) look(file, b); }}>{books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Pick>}
        <div><p className="mb-1.5 font-medium">Tệp Excel</p><label className={buttonClass('plain', 'h-11 w-full cursor-pointer focus-within:outline-2 focus-within:outline-chinh')}><FileSpreadsheet size={17} aria-hidden /><span className="truncate">{file?.name ?? 'Chọn tệp .xlsx'}</span><input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) look(f); }} /></label></div></div>
      {!file && <p className="text-mo">Cách nhanh nhất để có đúng cột: bấm Tải danh sách đang lọc, sửa trong tệp đó rồi nhập lại. Tên cột viết khác một chút phần mềm vẫn nhận ra. Khoa và trạng thái không đổi qua Excel, phải lập chứng từ.</p>}
      {send.isPending && !send.variables.save && <Loading label="Đang đọc tệp và chạy thử" />}
      {r && !send.isPending && <>
        <p className="text-lg font-semibold">{r.message}</p>{r.same > 0 && <p className="text-mo">{r.same.toLocaleString('vi-VN')} dòng giống hệt hồ sơ đang có nên giữ nguyên.</p>}
        {r.unknown.length > 0 && <p className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">Các cột không nhận ra nên bỏ qua: {r.unknown.join(', ')}.</p>}
        {r.errors.length > 0 && <div className="khoi shrink-0"><table className={table}><thead><tr><th className="w-20">Dòng</th><th>Cần sửa</th></tr></thead><tbody>{r.errors.map((e, i) => <tr key={i}><td>{e.row}</td><td>{e.text}</td></tr>)}</tbody></table></div>}
        {r.sample.length > 0 && <div className="khoi shrink-0"><table className={table}><thead><tr><th className="w-20">Dòng</th><th className="w-24">Việc</th><th>Tài sản</th></tr></thead><tbody>{r.sample.map((x) => <tr key={x.row}><td>{x.row}</td><td><Tag tone={x.what === 'Thêm' ? 'tot' : 'canh'}>{x.what}</Tag></td><td>{x.name} <span className="font-hep text-mo">{x.code}</span></td></tr>)}</tbody></table></div>}
        {r.sample.length >= 30 && <p className="text-mo">Chỉ hiện 30 dòng đầu.</p>}</>}
    </div></Sheet>;
}
