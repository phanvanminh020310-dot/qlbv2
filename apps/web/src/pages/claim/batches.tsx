import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileUp, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { BatchInput, type BatchItem } from '@qlbs/contracts';
import { FormSheet } from '../../components/sheet.tsx';
import { Area, Button, Confirm, Failed, Field, Loading, PageHeader, Toast, cx, table, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { batchesQuery } from '../../lib/claim.ts';
import { ClaimImportSheet } from './import.tsx';

const Bar = ({ b }: { b: BatchItem }) => { const w = (n: number) => ({ width: `${b.claims ? (n / b.claims) * 100 : 0}%` }), done = b.states.CLOSED; return <div className="min-w-32"><div role="img" aria-label={`Đã xong ${done} trên ${b.claims} lượt`} className="flex h-2 overflow-hidden rounded-full bg-chim"><span className="bg-tot" style={w(done)} /><span className="bg-canh" style={w(b.states.FIXED + b.states.CONFIRMED)} /></div><p className="mt-1 text-sm text-mo">{count(done)} xong, {count(b.states.FIXED)} chờ đối chiếu, {count(b.states.CONFIRMED)} đang sửa</p></div>; };
export function BatchesPage() {
  const { data, error, refetch } = useQuery(batchesQuery), [importing, setImporting] = useState<{ id?: number } | null>(null), [edit, setEdit] = useState<BatchItem | null>(null), [drop, setDrop] = useState<BatchItem | null>(null), [toast, setToast] = useState('');
  const done = async (m: string) => { setToast(m); await refresh('claim', 'notices'); }, remove = useMutation({ mutationFn: (b: BatchItem) => api(null, `/claim-batches/${b.id}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setDrop(null); void done(r.message); } });
  const tools = (b: BatchItem) => <div className="flex justify-end gap-1"><Button onClick={() => setImporting({ id: b.id })} aria-label={`Nhập thêm vào ${b.name}`} title="Nhập thêm" className="px-2.5"><FileUp size={16} aria-hidden /></Button><Button onClick={() => setEdit(b)} aria-label={`Sửa ${b.name}`} title="Sửa tên, ghi chú" className="px-2.5"><Pencil size={16} aria-hidden /></Button><Button disabled={!b.canRemove} onClick={() => { remove.reset(); setDrop(b); }} aria-label={`Xoá ${b.name}`} title={b.canRemove ? 'Xoá đợt' : 'Đã giao hoặc đã xử lý nên không xoá được'} className="px-2.5"><Trash2 size={16} aria-hidden /></Button></div>;
  const link = (b: BatchItem) => <Link to="/bhyt" search={{ batch: b.id, state: 'TODO' } as never} className="font-semibold text-chinh-chu hover:underline">{b.name}</Link>;
  return <>
    <PageHeader title="Đợt giám định" note={data && `${count(data.length)} đợt, ${count(data.reduce((n, b) => n + b.claims - b.states.CLOSED, 0))} lượt khám chưa xong`}><Button kind="primary" onClick={() => setImporting({})}><FileUp size={17} aria-hidden />Nhập tệp HIS</Button></PageHeader>
    <div className="khoi @container">{error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải các đợt" /> : !data.length ? <p className="p-6">Chưa có đợt nào. Bấm Nhập tệp HIS để bắt đầu.</p> : <>
      <ul className="@3xl:hidden">{data.map((b) => <li key={b.id} className="flex flex-col gap-2 border-b border-vien px-3.5 py-3 last:border-0"><div>{link(b)}<p className="text-mo">{when(b.importedAt)}, {count(b.claims)} lượt, {count(b.issues)} lỗi{b.free > 0 && `, ${count(b.free)} chưa giao`}</p></div><Bar b={b} />{tools(b)}</li>)}</ul>
      <table className={cx(table, 'hidden @3xl:table')}><thead><tr><th>Đợt</th><th className="text-right!">Lượt khám</th><th className="text-right!">Dòng lỗi</th><th className="text-right!">Chưa giao</th><th className="w-1/4">Tiến độ</th><th className="hidden @5xl:table-cell">Nhập gần nhất</th><th><span className="sr-only">Thao tác</span></th></tr></thead><tbody>{data.map((b) => <tr key={b.id}><td>{link(b)}{b.note && <span className="block text-mo">{b.note}</span>}</td><td className="text-right tabular-nums">{count(b.claims)}</td><td className="text-right tabular-nums">{count(b.issues)}</td><td className="text-right tabular-nums">{count(b.free)}</td><td><Bar b={b} /></td><td className="hidden @5xl:table-cell">{when(b.importedAt)}{b.by && <span className="block text-sm text-mo">{b.by}</span>}</td><td>{tools(b)}</td></tr>)}</tbody></table></>}</div>
    {importing && <ClaimImportSheet batches={data ?? []} batchId={importing.id} onClose={() => setImporting(null)} onDone={(m) => { setImporting(null); void done(m); }} />}
    {edit && <FormSheet title="Sửa đợt" note={edit.fileName} initial={{ name: edit.name, note: edit.note, updatedAt: edit.updatedAt }} schema={BatchInput} path={`/claim-batches/${edit.id}`} method="PUT" onClose={() => setEdit(null)} onSaved={(r) => { setEdit(null); return done(r.message); }}>{({ v, set, err }) => <><Field label="Tên đợt" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /><Area label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} /></>}</FormSheet>}
    {drop && <Confirm open onOpenChange={(v) => { if (!v) setDrop(null); }} title={`Xoá đợt ${drop.name}?`} text={<p>{count(drop.claims)} lượt khám và {count(drop.issues)} dòng lỗi trong đợt sẽ bị xoá hẳn. Chưa lượt nào được giao.</p>} action="Xoá đợt" danger busy={remove.isPending} error={remove.error?.message} onConfirm={() => remove.mutate(drop)} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
