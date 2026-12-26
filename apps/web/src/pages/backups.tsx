import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Loader2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { RESTORE_WORD, RestoreInput, type BackupItem } from '@qlbs/contracts';
import { Alert, Button, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Tag, bytes, buttonClass, cx, table, when } from '../components/ui.tsx';
import { HttpError, api, backupQuery, meQuery, refresh } from '../lib/api.ts';
import { can } from '../lib/nav.ts';

const KIND = { 'tu-dong': 'Tự động', 'thu-cong': 'Làm tay', 'truoc-phuc-hoi': 'Trước phục hồi', 'tai-len': 'Tải lên' };
const State = ({ b }: { b: BackupItem }) => b.problem ? <Tag tone="gap">Bị hỏng</Tag> : b.testedAt ? <Tag tone="tot">Đã phục hồi thử</Tag> : <Tag tone="canh">Chưa phục hồi thử</Tag>;
const boot = () => fetch('/api/health').then(async (r) => r.ok ? ((await r.json()) as { startedAt: string }).startedAt : null).catch(() => null);

export function BackupsPage() {
  const me = useSuspenseQuery(meQuery).data!, q = useQuery(backupQuery), d = q.data;
  const [name, setName] = useState<string | null>(null), [ask, setAsk] = useState<'phuc-hoi' | 'xoa' | null>(null), [confirm, setWord] = useState(''), [password, setPass] = useState(''), [err, setErr] = useState<Record<string, string>>({}), [wait, setWait] = useState<string | null>(null), [phase, setPhase] = useState(''), [bad, setBad] = useState('');
  const pick = d?.items.find((b) => b.name === name) ?? null, busy = !!d?.job;
  const go = useMutation({ mutationFn: (p: { path: string; body?: unknown; method?: string }) => api(null, p.path, p.body, p.method ?? 'POST') as Promise<{ message: string }>, onSettled: () => refresh('backups') });
  const restore = useMutation({
    mutationFn: async () => { const at = await boot(); await api(null, `/backups/${name}/restore`, { confirm, password }); return at; },
    onSuccess: (at) => { setAsk(null); setPass(''); setWord(''); setWait(at ?? 'cu'); }, onError: (e) => { if (e instanceof HttpError) setErr(e.fields); },
  });
  // Phục hồi xong máy chủ tự khởi động lại; đợi mốc khởi động đổi rồi mời đăng nhập lại.
  useEffect(() => {
    if (!wait) return; let stop = false;
    void (async () => { while (!stop) {
      await new Promise((r) => setTimeout(r, 1_500));
      const at = await boot(); if (at && at !== wait) { location.assign('/dang-nhap'); return; }
      const s = await fetch('/api/backups/status').then((r) => r.ok ? r.json() as Promise<NonNullable<typeof d>> : null).catch(() => null);
      if (s?.job) setPhase(s.job.step); else if (s && s.last && !s.last.ok) { setBad(s.last.message); setWait(null); void refresh('backups'); return; }
    } })();
    return () => { stop = true; };
  }, [wait]);

  if (wait) return <><PageHeader title="Đang phục hồi dữ liệu" /><div className="flex flex-col items-center gap-3 border border-vien bg-mat p-10 text-center" role="status"><Loader2 size={28} className="animate-spin" aria-hidden /><p className="font-semibold">{phase || 'Đang chuẩn bị'}</p><p className="max-w-prose text-mo">Đừng tắt máy chủ. Trong lúc này mọi người tạm thời không dùng được phần mềm. Xong việc, trang này tự chuyển về phần đăng nhập.</p></div></>;
  if (q.error && !d) return <><PageHeader title="Sao lưu" /><Failed error={q.error} retry={() => void q.refetch()} /></>;
  if (!d) return <><PageHeader title="Sao lưu" /><Loading label="Đang tải sao lưu" /></>;
  if (!d.available) return <><PageHeader title="Sao lưu" /><div className="border border-vien bg-mat p-5">{d.reason}</div></>;
  const facts = [['Lần tự sao lưu tới', d.nextAt ? when(d.nextAt) : 'Đang tắt'], ['Dữ liệu hiện tại', bytes(d.databaseBytes)], ['Các bản đang giữ', `${d.items.length} bản, ${bytes(d.usedBytes)}`], ['Đĩa còn trống', bytes(d.freeBytes)]];
  return (
    <>
      <PageHeader title="Sao lưu">
        {can(me, 'backup.restore') && me.isSuperAdmin && <label className={buttonClass('plain', cx('cursor-pointer has-focus-visible:outline-2', (busy || go.isPending) && 'pointer-events-none opacity-55'))}><Upload size={16} aria-hidden />Đưa bản có sẵn vào<input type="file" accept=".tar" className="sr-only" disabled={busy || go.isPending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) go.mutate({ path: '/backups/upload', body: f }); }} /></label>}
        {can(me, 'backup.create') && <Button kind="primary" disabled={busy} busy={go.isPending} onClick={() => go.mutate({ path: '/backups', body: {} })}>Sao lưu ngay</Button>}
      </PageHeader>
      {bad && <Alert>{bad}</Alert>}
      {go.error && <Alert>{go.error.message}</Alert>}
      {d.overdue && !busy && <Alert>Hơn một ngày chưa có bản sao lưu tốt. Hãy bấm Sao lưu ngay và kiểm tra lịch tự động.</Alert>}
      {d.job ? <p role="status" className="flex items-center gap-2.5 rounded-[5px] bg-chinh-nhat px-3.5 py-2.5 font-medium text-chinh-chu"><Loader2 size={18} className="animate-spin" aria-hidden />{d.job.step}</p> : d.last && (d.last.ok ? <Done>{d.last.message} ({when(d.last.at)})</Done> : <Alert>{d.last.message} ({when(d.last.at)})</Alert>)}
      <dl className="grid grid-cols-2 border border-vien bg-mat lg:grid-cols-4">{facts.map(([k, x]) => <div key={k} className="border-vien px-3.5 py-3 max-lg:odd:border-r max-lg:nth-[n+3]:border-t lg:not-last:border-r"><dt className="text-sm text-mo">{k}</dt><dd className="font-semibold">{x}</dd></div>)}</dl>
      <div className="border border-vien bg-mat">{!d.items.length ? <p className="p-6">Chưa có bản sao lưu nào.</p> : (
        <><ul className="lg:hidden">{d.items.map((b) => <li key={b.name} className="border-b border-vien last:border-0"><button type="button" aria-pressed={name === b.name} onClick={() => setName(name === b.name ? null : b.name)} className={cx('flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left', name === b.name && 'bg-chinh-nhat')}><span><span className="block font-semibold">{when(b.createdAt)}</span><span className="block text-mo">{KIND[b.kind]}, {bytes(b.size)}</span></span><State b={b} /></button></li>)}</ul>
          <div className="overflow-x-auto max-lg:hidden"><table className={table}><thead><tr><th scope="col">Thời điểm</th><th scope="col">Loại</th><th scope="col">Người tạo</th><th scope="col">Ghi chú</th><th scope="col" className="text-right">Số dòng dữ liệu</th><th scope="col" className="text-right">Dung lượng</th><th scope="col">Kiểm tra</th></tr></thead><tbody>{d.items.map((b) => <tr key={b.name} onClick={() => setName(b.name)} className={cx('cursor-pointer', name === b.name ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><td><button type="button" aria-pressed={name === b.name} className="font-semibold">{when(b.createdAt)}</button></td><td>{KIND[b.kind]}</td><td>{b.by}</td><td className="text-mo">{b.note}</td><td className="text-right">{b.rows.toLocaleString('vi-VN')}</td><td className="text-right">{bytes(b.size)}</td><td><State b={b} /></td></tr>)}</tbody></table></div></>)}
      </div>
      <p className="text-mo">Các bản này nằm trên chính máy chủ. Hãy định kỳ tải một bản về cất ở máy khác, phòng khi hỏng cả máy chủ. Bản tải về chứa dữ liệu nhân viên nên cần giữ kín.</p>
      {pick && <Dock onClose={() => setName(null)} title={`Bản ${when(pick.createdAt)}`} note={pick.problem || (pick.testedAt ? `Phục hồi thử đạt lúc ${when(pick.testedAt)}` : 'Chưa phục hồi thử')}>
        {can(me, 'backup.create') && <Button kind="dock" disabled={busy} onClick={() => go.mutate({ path: `/backups/${pick.name}/test`, body: {} })}>Phục hồi thử</Button>}
        {can(me, 'backup.download') && !pick.problem && <a href={`/api/backups/${pick.name}/download`} className={buttonClass('dock')}>Tải về</a>}
        {can(me, 'backup.restore') && me.isSuperAdmin && !pick.problem && <Button kind="dock" disabled={busy} onClick={() => { restore.reset(); setErr({}); setBad(''); setAsk('phuc-hoi'); }}>Phục hồi</Button>}
        {can(me, 'backup.delete') && <Button kind="dock" disabled={busy} onClick={() => { go.reset(); setAsk('xoa'); }}>Xoá</Button>}
      </Dock>}
      {pick && ask === 'xoa' && <Confirm open onOpenChange={() => setAsk(null)} title={`Xoá bản ${when(pick.createdAt)}?`} text={<p>Bản sao lưu này bị xoá hẳn khỏi máy chủ, không lấy lại được.</p>} action="Xoá bản sao lưu" danger busy={go.isPending} onConfirm={() => go.mutate({ path: `/backups/${pick.name}`, method: 'DELETE' }, { onSuccess: () => { setAsk(null); setName(null); }, onError: () => setAsk(null) })} />}
      {pick && ask === 'phuc-hoi' && <Confirm open onOpenChange={() => setAsk(null)} title={`Phục hồi về ${when(pick.createdAt)}?`} danger action="Phục hồi dữ liệu" busy={restore.isPending} error={restore.error && !Object.keys(err).length ? restore.error.message : undefined}
        text={<><p>Toàn bộ dữ liệu quay về thời điểm đó. Những gì nhập sau đó sẽ không còn trong phần mềm.</p><p>Phần mềm tự sao lưu dữ liệu hiện tại trước, nên có thể quay lại. Mọi người sẽ phải đăng nhập lại.</p></>}
        onConfirm={() => { const r = RestoreInput.safeParse({ confirm, password }); if (!r.success) { setErr(Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message]))); return; } setErr({}); restore.mutate(); }}>
        <Field label={`Gõ ${RESTORE_WORD} để xác nhận`} value={confirm} error={err.confirm} autoComplete="off" onChange={(e) => setWord(e.target.value)} /><Field label="Mật khẩu của bạn" type="password" autoComplete="current-password" value={password} error={err.password} onChange={(e) => setPass(e.target.value)} />
      </Confirm>}
    </>
  );
}
