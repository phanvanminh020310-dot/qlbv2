import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileUp, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { BatchInput, type BatchItem } from '@qlbs/contracts';
import type { ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../../components/grid/local.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Area, Button, Confirm, Failed, Field, Loading, PageHeader, Toast, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { batchesQuery } from '../../lib/claim.ts';
import { ClaimImportSheet } from './import.tsx';

const Bar = ({ b }: { b: BatchItem }) => { const w = (n: number) => ({ width: `${b.claims ? (n / b.claims) * 100 : 0}%` }), done = b.states.CLOSED; return <div className="min-w-32 text-left whitespace-normal"><div role="img" aria-label={`Đã xong ${done} trên ${b.claims} lượt`} className="flex h-2 overflow-hidden rounded-full bg-chim"><span className="bg-tot" style={w(done)} /><span className="bg-canh" style={w(b.states.FIXED + b.states.CONFIRMED)} /></div><p className="mt-1 text-sm text-mo">{count(done)} xong, {count(b.states.FIXED)} chờ đối chiếu, {count(b.states.CONFIRMED)} đang sửa</p></div>; };
/** Lượt đã có người xử lý, không bao giờ bị xoá theo đợt. */
const keepOf = (b: BatchItem) => b.claims - b.states.OPEN;
const COLUMNS: ColumnDef[] = [{ key: 'name', label: 'Đợt', type: 'text', width: 230 }, { key: 'share', label: 'Tiến độ (%)', type: 'number', width: 270 }, { key: 'claims', label: 'Lượt khám', type: 'number', width: 104, sum: true }, { key: 'issues', label: 'Dòng lỗi', type: 'number', width: 100, sum: true }, { key: 'free', label: 'Chưa giao', type: 'number', width: 104, sum: true }, { key: 'done', label: 'Đã xong', type: 'number', width: 100, sum: true, off: true }, { key: 'importedAt', label: 'Nhập gần nhất', type: 'time', width: 150 }, { key: 'by', label: 'Người nhập', type: 'text', width: 150 }, { key: 'fileName', label: 'Tệp', type: 'text', width: 200, off: true }, { key: 'note', label: 'Ghi chú', type: 'text', width: 200, off: true }];
const valueOf = (b: BatchItem, k: string): string | number => k === 'done' ? b.states.CLOSED : k === 'share' ? (b.claims ? Math.round((b.states.CLOSED / b.claims) * 100) : 0) : b[k as 'name'];
export function BatchesPage() {
  const { data, error, refetch } = useQuery(batchesQuery), [importing, setImporting] = useState<{ id?: number } | null>(null), [edit, setEdit] = useState<BatchItem | null>(null), [drop, setDrop] = useState<BatchItem | null>(null), [toast, setToast] = useState('');
  const done = async (m: string) => { setToast(m); await refresh('claim', 'notices'); }, remove = useMutation({ mutationFn: (b: BatchItem) => api(null, `/claim-batches/${b.id}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setDrop(null); void done(r.message); } });
  const tools = (b: BatchItem) => <><Button onClick={() => setImporting({ id: b.id })} aria-label={`Nhập thêm vào ${b.name}`} title="Nhập thêm" className="px-2.5"><FileUp size={16} aria-hidden /></Button><Button onClick={() => setEdit(b)} aria-label={`Sửa ${b.name}`} title="Sửa tên, ghi chú" className="px-2.5"><Pencil size={16} aria-hidden /></Button><Button disabled={!b.canRemove} onClick={() => { remove.reset(); setDrop(b); }} aria-label={`Xoá ${b.name}`} title={!b.canRemove ? 'Không còn lượt nào chưa xử lý để xoá' : keepOf(b) ? 'Xoá các lượt chưa xử lý' : 'Xoá đợt'} className="px-2.5"><Trash2 size={16} aria-hidden /></Button></>;
  const link = (b: BatchItem) => <Link to="/bhyt" search={{ batch: b.id, state: 'TODO' } as never} className="font-semibold text-chinh-chu hover:underline">{b.name}</Link>;
  return <>
    <PageHeader title="Đợt giám định" note={data && `${count(data.length)} đợt, ${count(data.reduce((n, b) => n + b.claims - b.states.CLOSED, 0))} lượt khám chưa xong`}><Button kind="primary" onClick={() => setImporting({})}><FileUp size={17} aria-hidden />Nhập tệp HIS</Button></PageHeader>
    {error ? <div className="khoi"><Failed error={error} retry={() => void refetch()} /></div> : !data ? <div className="khoi"><Loading label="Đang tải các đợt" /></div> : <LocalGrid name="dot-giam-dinh" label="Các đợt giám định" rows={data} defs={COLUMNS} value={valueOf} id={(b) => b.id} actions={tools} actionsWidth={148} empty={<p>Chưa có đợt nào. Bấm Nhập tệp HIS để bắt đầu.</p>}
      draw={{ name: link, share: (b) => <Bar b={b} />, free: (b) => b.free > 0 && count(b.free) }} card={(b) => <div className="flex flex-col gap-2"><div>{link(b)}<p className="text-mo">{when(b.importedAt)}, {count(b.claims)} lượt, {count(b.issues)} lỗi{b.free > 0 && `, ${count(b.free)} chưa giao`}</p></div><Bar b={b} /></div>} />}
    {importing && <ClaimImportSheet batches={data ?? []} batchId={importing.id} onClose={() => setImporting(null)} onDone={(m) => { setImporting(null); void done(m); }} />}
    {edit && <FormSheet title="Sửa đợt" note={edit.fileName} initial={{ name: edit.name, note: edit.note, updatedAt: edit.updatedAt }} schema={BatchInput} path={`/claim-batches/${edit.id}`} method="PUT" onClose={() => setEdit(null)} onSaved={(r) => { setEdit(null); return done(r.message); }}>{({ v, set, err }) => <><Field label="Tên đợt" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /><Area label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} /></>}</FormSheet>}
    {drop && <Confirm open onOpenChange={(v) => { if (!v) setDrop(null); }} title={keepOf(drop) ? `Xoá ${count(drop.states.OPEN)} lượt chưa xử lý?` : `Xoá đợt ${drop.name}?`} text={<>{keepOf(drop) > 0 && <p className="font-medium break-words">{drop.name}</p>}<p>{count(drop.states.OPEN)} lượt chưa xử lý cùng mọi dòng lỗi và ghi chú của các lượt đó sẽ bị xoá hẳn.{drop.given > 0 && ` Trong đó ${count(drop.given)} lượt đã giao cho bác sĩ.`}</p>{keepOf(drop) > 0 && <p>Giữ lại {count(keepOf(drop))} lượt: {([['CONFIRMED', 'đang sửa'], ['FIXED', 'chờ đối chiếu'], ['CLOSED', 'đã xong']] as const).filter(([k]) => drop.states[k]).map(([k, label]) => `${count(drop.states[k])} ${label}`).join(', ')}.</p>}</>} action={keepOf(drop) ? `Xoá ${count(drop.states.OPEN)} lượt` : 'Xoá đợt'} danger busy={remove.isPending} error={remove.error?.message} onConfirm={() => remove.mutate(drop)} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
