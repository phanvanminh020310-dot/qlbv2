import { useMutation, useQuery } from '@tanstack/react-query';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, refresh } from '../lib/api.ts';
import { talkQuery, trailQuery } from '../lib/record.ts';
import { Part } from './side.tsx';
import { Area, Button, Failed, Loading, bytes, when } from './ui.tsx';

export const ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,.doc,.docx,.xls,.xlsx';
export async function upload(entity: string, id: number, l: File[]) { for (const f of l) { if (f.size > 12 * 1_048_576) throw new Error(`${f.name} quá lớn, tối đa 12 MB`); await api(null, `/talk/${entity}/${id}/files?name=${encodeURIComponent(f.name)}`, new Blob([f])); } }
/** Tệp đính kèm, trao đổi và dòng thời gian của một phiếu hay một việc. */
export function TalkParts({ entity, id }: { entity: string; id: number }) {
  const { data: d, error, refetch } = useQuery(talkQuery(entity, id)), [text, setText] = useState(''), [log, setLog] = useState(false), pick = useRef<HTMLInputElement>(null), path = `/talk/${entity}/${id}`, done = () => refresh('talk');
  const say = useMutation({ mutationFn: () => api(null, `${path}/comments`, { body: text }), onSuccess: async () => { setText(''); await done(); } });
  const add = useMutation({ mutationFn: (l: File[]) => upload(entity, id, l), onSettled: done });
  const drop = useMutation({ mutationFn: (p: string) => api(null, `${path}/${p}`, undefined, 'DELETE'), onSuccess: done });
  if (error) return <Part title="Trao đổi"><Failed error={error} retry={() => void refetch()} /></Part>; if (!d) return <Loading label="Đang tải trao đổi" />;
  const bin = (p: string, name: string) => <button type="button" aria-label={`Xoá ${name}`} title="Xoá" disabled={drop.isPending} onClick={() => drop.mutate(p)} className="grid size-11 shrink-0 place-items-center rounded-md text-mo hover:bg-chim hover:text-gap lg:size-9"><Trash2 size={16} aria-hidden /></button>;
  return <>
    <Part title="Tệp đính kèm" action={d.write && <><input ref={pick} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) add.mutate(l); }} /><Button busy={add.isPending} onClick={() => pick.current?.click()}><Paperclip size={16} aria-hidden />Thêm tệp</Button></>}>
      {add.error && <p role="alert" className="mb-2 text-gap">{add.error.message}</p>}
      {d.files.length ? <ul>{d.files.map((f) => <li key={f.id} className="flex items-center gap-1 border-b border-vien last:border-0"><a href={`/api${path}/files/${f.id}`} target="_blank" rel="noreferrer" className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 hover:text-chinh-chu"><FileText size={18} className="shrink-0 text-mo" aria-hidden /><span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="block text-sm text-mo">{[bytes(f.size), f.by, when(f.at)].filter(Boolean).join(', ')}</span></span></a>{f.can && bin(`files/${f.id}`, f.name)}</li>)}</ul> : <p className="text-mo">Chưa có tệp nào.{d.write && ' Nhận ảnh, PDF, Word, Excel.'}</p>}
    </Part>
    <Part title="Trao đổi">
      {d.comments.length > 0 ? <ul className="mb-3 flex flex-col gap-3">{d.comments.map((c) => <li key={c.id} className="flex items-start gap-1"><div className="min-w-0 flex-1"><p><span className="font-semibold">{c.by || 'Không rõ'}</span> <span className="text-sm text-mo">{when(c.at)}</span></p><p className="break-words whitespace-pre-wrap">{c.body}</p></div>{c.can && bin(`comments/${c.id}`, 'trao đổi này')}</li>)}</ul> : <p className="mb-3 text-mo">Chưa có trao đổi.</p>}
      {d.write && <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) say.mutate(); }}><Area label="Viết trao đổi" rows={2} maxLength={4000} value={text} error={say.error?.message} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) say.mutate(); }} />{text.trim() && <div className="flex justify-end"><Button type="submit" kind="primary" busy={say.isPending}>Gửi</Button></div>}</form>}{drop.error && <p role="alert" className="mt-2 text-gap">{drop.error.message}</p>}
    </Part>
    <Part title="Dòng thời gian" action={<Button onClick={() => setLog(!log)} aria-expanded={log}>{log ? 'Thu gọn' : 'Xem'}</Button>}>{log && <Trail entity={entity} id={id} />}</Part>
  </>;
}
function Trail({ entity, id }: { entity: string; id: number }) {
  const { data, error, refetch } = useQuery(trailQuery(entity, id)); if (error) return <Failed error={error} retry={() => void refetch()} />; if (!data) return <Loading label="Đang tải dòng thời gian" />;
  return data.length ? <ol className="flex flex-col gap-3">{data.map((e) => <li key={e.id}><p className="break-words">{e.text}</p><p className="text-sm text-mo">{when(e.at)}, {e.by || 'Hệ thống'}</p></li>)}</ol> : <p className="text-mo">Chưa có gì.</p>;
}
