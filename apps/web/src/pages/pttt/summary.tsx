import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, FileSpreadsheet, FileUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { PtttSheetImport, type PtttBlock, type PtttSumQuery } from '@qlbs/contracts';
import { today } from '@qlbs/rules';
import { UnitOptions } from '../../components/picks.tsx';
import { Select } from '../../components/select.tsx';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Confirm, Failed, Loading, PageHeader, Tag, Toast, box, buttonClass, cx, table } from '../../components/ui.tsx';
import { XLSX, api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { count, params } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { summaryQuery } from '../../lib/pttt.ts';
import { SheetTag } from './parts.tsx';

const mmyy = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`, fundOf = (x: PtttBlock) => x.funds.reduce((n, y) => n + y.amount, 0), num = 'text-right tabular-nums whitespace-nowrap', wide = 'khoi overflow-x-auto [contain:inline-size]';
const Money = ({ n }: { n: number }) => <td className={num}>{n ? count(n) : ''}</td>;

function ImportSheet({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [file, setFile] = useState<File | null>(null), send = useMutation({ mutationFn: ({ f, save }: { f: File; save: boolean }) => api(PtttSheetImport, `/pttt/sheets/import?save=${save ? 1 : 0}`, new Blob([f], { type: XLSX })), onSuccess: (r, v) => { if (v.save) onDone(r.message); } }), r = send.data, again = r?.blocks.filter((x) => x.replace).length ?? 0;
  return <Sheet title="Nhập số liệu khoa" note="Danh sách theo yêu cầu khoa gửi hằng tháng" open onClose={onClose} foot={<div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{send.error && <Alert>{send.error.message}</Alert>}<div className="flex justify-end gap-2"><Button onClick={onClose}>Đóng</Button><Button kind="primary" disabled={!r || send.isPending || !!r.errors.length || !r.blocks.length || r.blocks.some((x) => x.stop)} busy={send.isPending && send.variables.save} onClick={() => send.mutate({ f: file!, save: true })}>Lưu</Button></div></div>}><div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
    <label className={buttonClass('plain', 'h-11 w-full cursor-pointer focus-within:outline-2 focus-within:outline-chinh')}><FileSpreadsheet size={17} aria-hidden /><span className="truncate">{file?.name ?? 'Chọn tệp .xlsx'}</span><input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFile(f); send.mutate({ f, save: false }); } }} /></label>
    {!file && <p className="text-mo">Tiền chia lấy đúng số khoa ghi, đã trừ vật tư. Phần mềm chia lại theo bộ tỷ lệ của tháng. <a className="font-medium text-chinh underline" href="/api/pttt/sheets/template">Tải tệp mẫu</a></p>}{send.isPending && !send.variables.save && <Loading label="Đang đọc tệp" />}
    {r && !send.isPending && <><p className="text-lg font-semibold">{r.message}</p>{again > 0 && <p className="text-canh">{again} bảng đã có trên hệ thống, lưu là thay toàn bộ số liệu cũ của khoa trong tháng đó.</p>}
      {r.errors.length > 0 && <div className="khoi shrink-0"><table className={table}><thead><tr><th className="w-20">Dòng</th><th>Cần sửa</th></tr></thead><tbody>{r.errors.map((e, i) => <tr key={i}><td>{e.row}</td><td>{e.text}</td></tr>)}</tbody></table></div>}
      {r.blocks.length > 0 && <div className="khoi shrink-0"><table className={table}><thead><tr><th>Khoa</th><th>Tháng</th><th className="text-right!">Số ca</th><th className="text-right!">Tiền chia</th></tr></thead><tbody>{r.blocks.map((x) => <tr key={x.month + x.unit}><td>{x.unit}{x.stop && <span className="block text-sm text-gap">{x.stop}</span>}</td><td>{mmyy(x.month)}</td><td className={num}>{count(x.rows)}</td><td className={num}>{count(x.base)}</td></tr>)}</tbody></table></div>}
      {r.matched.length > 0 && <><p>Có tên trùng trong bệnh viện. Phần mềm chọn người thuộc khoa của vị trí, xem lại trước khi lưu. Chỗ nào chưa đúng thì ghi mã nhân viên sau tên trong tệp, ví dụ Nguyễn Văn A (NV001).</p><div className="khoi shrink-0"><table className={table}><thead><tr><th>Tên trong tệp</th><th>Chọn người của</th><th className="text-right!">Số lần</th></tr></thead><tbody>{r.matched.map((x) => <tr key={x.name + x.unit}><td>{x.name}</td><td>{x.unit}</td><td className={num}>{x.count}</td></tr>)}</tbody></table></div></>}
      {r.unknown.length > 0 && <><p>{r.unknown.length} tên chưa gắn được với hồ sơ nhân sự. Vẫn lưu và tính tiền theo tên trong tệp.</p><div className="khoi shrink-0"><table className={table}><thead><tr><th>Tên trong tệp</th><th className="text-right!">Số lần</th><th>Lý do</th></tr></thead><tbody>{r.unknown.map((x) => <tr key={x.name}><td>{x.name}</td><td className={num}>{x.count}</td><td>{x.why}</td></tr>)}</tbody></table></div></>}</>}
  </div></Sheet>;
}

function Detail({ x, onRemove }: { x: PtttBlock; onRemove: () => void }) {
  const stick = 'sticky left-0 z-[1] bg-mat', line = (name: string, n: number, by: number[]) => <tr><td className={cx(stick, 'text-mo')}>{name}</td><Money n={n} />{by.map((v, i) => <Money key={i} n={v} />)}</tr>;
  return <section className="flex flex-col gap-2"><div className="flex flex-wrap items-center gap-x-4 gap-y-2"><h2 className="text-lg font-semibold">{x.unit}, tháng {mmyy(x.month)}</h2><p className="text-mo">{x.people.length} người có tên. Tính theo bộ {x.rule}.</p>{x.sheetState && <SheetTag s={x.sheetState} />}{x.sheetId && x.canEdit && <Button className="ml-auto" onClick={onRemove}><Trash2 size={16} aria-hidden />Xoá số liệu đã nhập</Button>}</div>
    {x.sheetState === 'NHAP' && <p className="text-gap">Số liệu bị trả lại: {x.returned}. Sửa tệp rồi nhập lại, số liệu mới thay toàn bộ số liệu cũ.</p>}
    {x.rows > 0 && x.cases > 0 && <p className="text-canh">Tháng này khoa vừa có {count(x.rows)} dòng nhập từ tệp, vừa có {count(x.cases)} phiếu hoàn tất. Kiểm tra xem có ca nào bị tính hai lần.</p>}
    <div className={wide}><table className={table}><thead><tr><th className={stick}>Họ tên</th><th className="text-right!">Tổng</th>{x.groups.map((g) => <th key={g} className="min-w-28 text-right!">{g}</th>)}</tr></thead><tbody>
      {x.people.map((p) => <tr key={p.name + p.staffCode}><td className={cx(stick, 'min-w-44')}>{p.name}{!p.known && <span className="block text-sm text-canh">Chưa khớp nhân sự</span>}</td><td className={cx(num, 'font-semibold')}>{count(p.total)}</td>{p.by.map((v, i) => <Money key={i} n={v} />)}</tr>)}
      {x.people.length > 0 && line(`Cộng ${x.people.length} người có tên`, x.named, x.groups.map((_, i) => x.people.reduce((n, p) => n + p.by[i]!, 0)))}{x.unnamed > 0 && line('Chưa ghi tên', x.unnamed, x.unnamedBy)}{fundOf(x) > 0 && line('Quỹ khoa', fundOf(x), x.fundBy)}</tbody></table></div></section>;
}

export function PtttSummaryPage() {
  const q = useSearch({ from: '/khung/pttt/tong-hop' }), go = useNavigate({ from: '/pttt/tong-hop' }), me = useSuspenseQuery(meQuery).data!, units = useQuery(unitsQuery), { data: d, error, refetch, isPlaceholderData } = useQuery(summaryQuery(q)), now = today().slice(0, 7), from = q.from ?? q.to ?? now, to = q.to ?? from;
  const [open, setOpen] = useState(''), [importing, setImporting] = useState(false), [ask, setAsk] = useState<PtttBlock | null>(null), [toast, setToast] = useState(''), set = (v: Partial<PtttSumQuery>) => void go({ search: { ...q, from, to, ...v }, replace: true }), key = (x: PtttBlock) => `${x.month} ${x.unitId}`, done = async (m: string) => { setImporting(false); setAsk(null); setToast(m); await refresh('pttt'); };
  const drop = useMutation({ mutationFn: (x: PtttBlock) => api(null, `/pttt/sheets/${x.sheetId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => done(r.message) }), l = d?.blocks ?? [], one = l.find((x) => key(x) === open) ?? (l.length === 1 ? l[0] : undefined), sum = (f: (x: PtttBlock) => number) => l.reduce((n, x) => n + f(x), 0);
  return <>
    <PageHeader title="Tổng hợp theo khoa" note="Tiền theo yêu cầu và trọn gói của từng người">{can(me, 'pttt.entry') && <Button onClick={() => setImporting(true)}><FileUp size={17} aria-hidden />Nhập số liệu khoa</Button>}<a className={buttonClass('primary')} href={`/api/pttt/summary/xlsx?${params({ ...q, from, to })}`}><Download size={17} aria-hidden />Tải Excel</a></PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center"><label className="flex min-w-0 items-center gap-2">Từ<input type="month" aria-label="Từ tháng" className={cx(box, 'min-w-0 flex-1')} value={from} onChange={(e) => { const v = e.target.value; if (v) set({ from: v, to: v > to ? v : to }); }} /></label><label className="flex min-w-0 items-center gap-2">đến<input type="month" aria-label="Đến tháng" className={cx(box, 'min-w-0 flex-1')} value={to} onChange={(e) => { const v = e.target.value; if (v) set({ to: v, from: v < from ? v : from }); }} /></label>
      <Select aria-label="Khoa, phòng" className={cx(box, 'col-span-2 min-w-0 lg:max-w-72')} value={q.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi khoa được xem</option><UnitOptions units={units.data} keep={q.unitId} /></Select></div>
    {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading label="Đang cộng số liệu" /> : !l.length ? <p className="khoi p-6">Chưa có số liệu trong khoảng này. Chọn tháng khác, hoặc nhập danh sách khoa gửi.</p> : <div className={cx('flex flex-col gap-5', isPlaceholderData && 'pointer-events-none opacity-60')}>
      <section className="flex flex-col gap-2">{l.some((x) => !x.official) && <p><Tag tone="canh">Số tạm tính</Tag> Bộ tỷ lệ đang dùng là dự thảo, chưa có văn bản chính thức.</p>}<div className={wide}><table className={table}><thead><tr><th>Tháng</th><th>Khoa</th><th>Số liệu Excel</th>{['Số ca', 'Tiền đem chia', 'Cho người có tên', 'Chưa ghi tên', 'Quỹ khoa'].map((h) => <th key={h} className="text-right!">{h}</th>)}</tr></thead>
        <tbody>{l.map((x) => <tr key={key(x)} className={cx(one === x && 'bg-chim')}><td>{mmyy(x.month)}</td><td><button type="button" className="min-h-11 text-left font-medium text-chinh underline lg:min-h-0" aria-pressed={one === x} onClick={() => setOpen(key(x))}>{x.unit}</button></td><td>{x.sheetState && <SheetTag s={x.sheetState} />}</td><td className={num}>{count(x.rows + x.cases)}</td><Money n={x.base} /><Money n={x.named} /><Money n={x.unnamed} /><Money n={fundOf(x)} /></tr>)}
          {l.length > 1 && <tr className="font-semibold"><td colSpan={3}>Cộng</td><td className={num}>{count(sum((x) => x.rows + x.cases))}</td><Money n={sum((x) => x.base)} /><Money n={sum((x) => x.named)} /><Money n={sum((x) => x.unnamed)} /><Money n={sum(fundOf)} /></tr>}</tbody></table></div>{!one && <p className="text-mo">Bấm tên khoa để xem tiền của từng người.</p>}</section>
      {one && <Detail x={one} onRemove={() => setAsk(one)} />}</div>}
    <Confirm open={!!ask} onOpenChange={(v) => { if (!v) setAsk(null); }} title={`Xoá số liệu đã nhập tháng ${ask ? mmyy(ask.month) : ''}?`} text={`Xoá ${count(ask?.rows ?? 0)} dòng nhập từ tệp của ${ask?.unit ?? ''}. Phiếu lập trên hệ thống không bị ảnh hưởng.`} action="Xoá" busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate(ask!)} />
    {importing && <ImportSheet onClose={() => setImporting(false)} onDone={(m) => void done(m)} />}{toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
