import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Loader2, Upload } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { MomentInput, RESTORE_WORD, RestoreInput, type BackupItem, type BackupStatus } from '@qlbs/contracts';
import { Alert, Button, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Tag, bytes, buttonClass, cx, when } from '../components/ui.tsx';
import type { ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../components/grid/local.tsx';
import { HttpError, api, backupQuery, meQuery, refresh } from '../lib/api.ts';
import { can } from '../lib/nav.ts';

const KIND = { 'tu-dong': 'Tự động', 'thu-cong': 'Làm tay', 'truoc-phuc-hoi': 'Trước phục hồi', 'tai-len': 'Tải lên', 'thoi-diem': 'Lấy lại theo giờ' };
const State = ({ b }: { b: BackupItem }) => b.problem ? <Tag tone="gap">Bị hỏng</Tag> : b.testedAt ? <Tag tone="tot">Đã phục hồi thử</Tag> : <Tag tone="canh">Chưa phục hồi thử</Tag>;
const COLUMNS: ColumnDef[] = [{ key: 'dataAt', label: 'Dữ liệu lúc', type: 'time', width: 150 }, { key: 'kind', label: 'Loại', type: 'pick', width: 140, labels: KIND }, { key: 'by', label: 'Người tạo', type: 'text', width: 170 }, { key: 'note', label: 'Ghi chú', type: 'text', width: 220 }, { key: 'rows', label: 'Số dòng dữ liệu', type: 'number', width: 130 }, { key: 'added', label: 'Tốn thêm đĩa (MB)', type: 'number', width: 132 }, { key: 'check', label: 'Kiểm tra', type: 'pick', width: 156, labels: { BAD: 'Bị hỏng', OK: 'Đã phục hồi thử', NO: 'Chưa phục hồi thử' } }, { key: 'testedAt', label: 'Phục hồi thử lúc', type: 'time', width: 150, off: true }];
const valueOf = (b: BackupItem, k: string): string | number | null => k === 'check' ? (b.problem ? 'BAD' : b.testedAt ? 'OK' : 'NO') : k === 'added' ? Math.round((b.added / 1_048_576) * 10) / 10 : b[k as 'by'];
const boot = () => fetch('/api/health').then(async (r) => r.ok ? ((await r.json()) as { startedAt: string }).startedAt : null).catch(() => null);

/** Giá trị cho ô ngày giờ, theo giờ của máy đang dùng. */
const local = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const Head = ({ title, tag, children }: { title: string; tag?: ReactNode; children?: ReactNode }) => <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><h2 className="font-semibold">{title}</h2>{tag}<div className="ml-auto flex gap-2 max-sm:ml-0 max-sm:w-full max-sm:[&>*]:flex-1">{children}</div></div>;

function LivePanel({ live, busy, canRun }: { live: NonNullable<BackupStatus['live']>; busy: boolean; canRun: boolean }) {
  const [open, setOpen] = useState(false), [at, setAt] = useState(''), [bad, setBad] = useState('');
  const take = useMutation({ mutationFn: (iso: string) => api(null, '/backups/moment', { at: iso }), onSuccess: () => setOpen(false), onSettled: () => refresh('backups') });
  const ready = !!live.from && !!live.to;
  return (
    <section className="flex flex-col gap-2 khoi p-3.5">
      <Head title="Sao lưu liên tục" tag={live.waiting ? <Tag tone="mo">Đang tạo bản đầu tiên</Tag> : live.problem ? <Tag tone="gap">Có lỗi</Tag> : <Tag tone="tot">Đang chạy</Tag>}>
        {canRun && ready && <Button disabled={busy} onClick={() => { take.reset(); setBad(''); setAt(local(Math.max(Date.parse(live.from!) + 60_000, Date.now() - 3_600_000))); setOpen(true); }}>Lấy lại dữ liệu theo giờ</Button>}
      </Head>
      {live.problem && !live.waiting && <Alert>{live.problem}</Alert>}
      {ready ? <p>Lấy lại được dữ liệu ở bất kỳ phút nào từ <b className="font-semibold">{when(live.from)}</b> đến {Date.now() - Date.parse(live.to!) < 300_000 ? 'hiện tại' : <b className="font-semibold">{when(live.to)}</b>}.</p> : live.waiting && <p>Bản đầu tiên thường xong trong vài phút.</p>}
      <p className="text-mo">Kho riêng đã mã hoá, {bytes(live.bytes)}. {live.drill ? `Phần mềm tự diễn tập phục hồi mỗi tuần, lần gần nhất ${live.drill.ok ? 'đạt' : 'không đạt'} lúc ${when(live.drill.at)}.` : 'Chưa diễn tập phục hồi lần nào.'}</p>
      {open && <Confirm open onOpenChange={setOpen} title="Lấy lại dữ liệu theo giờ" action="Lấy lại dữ liệu" busy={take.isPending} error={take.error?.message}
        text={<><p>Phần mềm dựng lại dữ liệu đúng như lúc đó và cất thành một bản sao lưu mới. Dữ liệu đang dùng không thay đổi, mọi người vẫn làm việc bình thường.</p><p>Xong việc, chọn bản đó trong danh sách nếu muốn phục hồi về.</p></>}
        onConfirm={() => { const t = Date.parse(at), v = MomentInput.safeParse({ at: Number.isNaN(t) ? '' : new Date(t).toISOString() }); if (!v.success) { setBad(v.error.issues[0]!.message); return; } if (t < Date.parse(live.from!) || t > Date.now()) { setBad(`Chọn trong khoảng từ ${when(live.from)} đến bây giờ`); return; } setBad(''); take.mutate(v.data.at); }}>
        <Field label="Dữ liệu lúc" type="datetime-local" value={at} min={local(Date.parse(live.from!) + 60_000)} max={local(Date.now())} error={bad} onChange={(e) => setAt(e.target.value)} />
      </Confirm>}
    </section>
  );
}

function SpacePanel({ d, busy, canRun, onClean }: { d: BackupStatus; busy: boolean; canRun: boolean; onClean: () => void }) {
  const h = d.host, share = h ? Math.round((h.used / h.total) * 100) : 0;
  const parts: [string, number][] = [['Dữ liệu', d.databaseBytes], ['Kho sao lưu', d.usedBytes + (d.live?.bytes ?? 0)], ...(h ? [['Phần mềm (bản đang chạy và bản trước)', h.images], ['Bộ đệm dựng của cả máy', h.cache]] as [string, number][] : [])];
  return (
    <section className="flex flex-col gap-3 khoi p-3.5">
      <Head title="Dung lượng và dọn dẹp" tag={h && (share >= 85 ? <Tag tone="gap">Sắp đầy</Tag> : <Tag tone="tot">Còn rộng</Tag>)}>{canRun && <Button disabled={busy} onClick={onClean}>Dọn dữ liệu tạm</Button>}</Head>
      {h && <div><div className="flex flex-wrap justify-between gap-x-3"><span>Đĩa máy chủ đã dùng {share}%</span><span className="text-mo">{bytes(h.used)} trên {bytes(h.total)}</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-chim" role="img" aria-label={`Đã dùng ${share}%`}><div className={cx('h-full rounded-full', share >= 85 ? 'bg-gap' : 'bg-chinh')} style={{ width: `${Math.max(1, share)}%` }} /></div></div>}
      <dl className="grid gap-x-8 sm:grid-cols-2">{parts.map(([k, n]) => <div key={k} className="flex justify-between gap-3 border-b border-vien py-1.5"><dt className="text-mo">{k}</dt><dd className="font-semibold whitespace-nowrap">{bytes(n)}</dd></div>)}</dl>
      <p className="text-mo">{h ? `Máy chủ tự dọn rác mỗi đêm và sau mỗi lần cập nhật. Lần gần nhất ${when(h.at)}, trả lại ${bytes(h.freed)}.` : 'Máy chủ chưa dọn rác lần nào.'} {d.clean ? d.clean.ok ? `Dữ liệu tạm dọn lúc ${when(d.clean.at)}${d.clean.done.length ? `: ${d.clean.done.join(', ')}` : ', không có gì phải bỏ'}.` : `Dọn dữ liệu tạm bị lỗi: ${d.clean.problem}` : ''}</p>
    </section>
  );
}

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

  if (wait) return <><PageHeader title="Đang phục hồi dữ liệu" /><div className="flex flex-col items-center gap-3 khoi p-10 text-center" role="status"><Loader2 size={28} className="animate-spin" aria-hidden /><p className="font-semibold">{phase || 'Đang chuẩn bị'}</p><p className="max-w-prose text-mo">Đừng tắt máy chủ. Trong lúc này mọi người tạm thời không dùng được phần mềm. Xong việc, trang này tự chuyển về phần đăng nhập.</p></div></>;
  if (q.error && !d) return <><PageHeader title="Sao lưu" /><Failed error={q.error} retry={() => void q.refetch()} /></>;
  if (!d) return <><PageHeader title="Sao lưu" /><Loading label="Đang tải sao lưu" /></>;
  if (!d.available) return <><PageHeader title="Sao lưu" /><div className="khoi p-5">{d.reason}</div></>;
  const facts = [['Lần tự sao lưu tới', d.nextAt ? when(d.nextAt) : 'Đang tắt'], ['Dữ liệu hiện tại', bytes(d.databaseBytes)], ['Các bản đang giữ', `${d.items.length} bản, ${bytes(d.usedBytes)}`], ['Đĩa còn trống', bytes(d.freeBytes)]];
  return (
    <>
      <PageHeader title="Sao lưu">
        {can(me, 'backup.restore') && me.isSuperAdmin && <label className={buttonClass('plain', cx('cursor-pointer has-focus-visible:outline-2', (busy || go.isPending) && 'pointer-events-none opacity-55'))}><Upload size={16} aria-hidden />Đưa bản có sẵn vào<input type="file" accept=".tar,.gz" className="sr-only" disabled={busy || go.isPending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) go.mutate({ path: '/backups/upload', body: f }); }} /></label>}
        {can(me, 'backup.run') && <Button kind="primary" disabled={busy} busy={go.isPending} onClick={() => go.mutate({ path: '/backups', body: {} })}>Sao lưu ngay</Button>}
      </PageHeader>
      {bad && <Alert>{bad}</Alert>}
      {go.error && <Alert>{go.error.message}</Alert>}
      {d.overdue && !busy && <Alert>Hơn một ngày chưa có bản sao lưu tốt. Hãy bấm Sao lưu ngay và kiểm tra lịch tự động.</Alert>}
      {d.job ? <p role="status" className="flex items-center gap-2.5 rounded-md bg-chinh-nhat px-3.5 py-2.5 font-medium text-chinh-chu"><Loader2 size={18} className="animate-spin" aria-hidden />{d.job.step}</p> : d.last && (d.last.ok ? <Done>{d.last.message} ({when(d.last.at)})</Done> : <Alert>{d.last.message} ({when(d.last.at)})</Alert>)}
      <dl className="grid grid-cols-2 khoi lg:grid-cols-4">{facts.map(([k, x]) => <div key={k} className="border-vien px-3.5 py-3 max-lg:odd:border-r max-lg:nth-[n+3]:border-t lg:not-last:border-r"><dt className="text-sm text-mo">{k}</dt><dd className="font-semibold">{x}</dd></div>)}</dl>
      {d.live && <LivePanel live={d.live} busy={busy} canRun={can(me, 'backup.run')} />}
      <section className="flex flex-col gap-2"><h2 className="font-semibold">Các bản sao lưu</h2><LocalGrid name="sao-luu" label="Các bản sao lưu" rows={d.items} defs={COLUMNS} value={valueOf} size={25} id={(b) => b.name} openId={name ?? undefined} onOpen={(b) => setName(name === b.name ? null : b.name)} empty={<p>Chưa có bản sao lưu nào.</p>}
        draw={{ dataAt: (b) => <span className="font-semibold">{when(b.dataAt)}</span>, added: (b) => bytes(b.added), check: (b) => <State b={b} /> }} card={(b) => <span className="flex items-start justify-between gap-3"><span><span className="block font-semibold">{when(b.dataAt)}</span><span className="block text-mo">{KIND[b.kind]}, tốn thêm {bytes(b.added)}</span></span><State b={b} /></span>} /></section>
      <p className="text-mo">{d.sealed ? 'Các bản được mã hoá, phần giống nhau chỉ lưu một lần. ' : ''}Tất cả nằm trên chính máy chủ này: hãy định kỳ tải một bản về cất ở máy khác, phòng khi hỏng cả máy chủ. Bản tải về không mã hoá và có dữ liệu nhân viên nên cần giữ kín.</p>
      <SpacePanel d={d} busy={busy} canRun={can(me, 'backup.run')} onClean={() => go.mutate({ path: '/backups/clean', body: {} })} />
      {pick && <Dock onClose={() => setName(null)} title={`Dữ liệu lúc ${when(pick.dataAt)}`} note={pick.problem || (pick.testedAt ? `Phục hồi thử đạt lúc ${when(pick.testedAt)}` : 'Chưa phục hồi thử')}>
        {can(me, 'backup.run') && <Button kind="dock" disabled={busy} onClick={() => go.mutate({ path: `/backups/${pick.name}/test`, body: {} })}>Phục hồi thử</Button>}
        {can(me, 'backup.run') && !pick.problem && <a href={`/api/backups/${pick.name}/download`} className={buttonClass('dock')}>Tải về</a>}
        {can(me, 'backup.restore') && me.isSuperAdmin && !pick.problem && <Button kind="dock" disabled={busy} onClick={() => { restore.reset(); setErr({}); setBad(''); setAsk('phuc-hoi'); }}>Phục hồi</Button>}
        {can(me, 'backup.run') && <Button kind="dock" disabled={busy} onClick={() => { go.reset(); setAsk('xoa'); }}>Xoá</Button>}
      </Dock>}
      {pick && ask === 'xoa' && <Confirm open onOpenChange={() => setAsk(null)} title={`Xoá bản ${when(pick.dataAt)}?`} text={<p>Bản sao lưu này bị xoá hẳn khỏi máy chủ, không lấy lại được.</p>} action="Xoá bản sao lưu" danger busy={go.isPending} onConfirm={() => go.mutate({ path: `/backups/${pick.name}`, method: 'DELETE' }, { onSuccess: () => { setAsk(null); setName(null); }, onError: () => setAsk(null) })} />}
      {pick && ask === 'phuc-hoi' && <Confirm open onOpenChange={() => setAsk(null)} title={`Phục hồi về ${when(pick.dataAt)}?`} danger action="Phục hồi dữ liệu" busy={restore.isPending} error={restore.error && !Object.keys(err).length ? restore.error.message : undefined}
        text={<><p>Toàn bộ dữ liệu quay về thời điểm đó. Những gì nhập sau đó sẽ không còn trong phần mềm.</p><p>Phần mềm tự sao lưu dữ liệu hiện tại trước, nên có thể quay lại. Mọi người sẽ phải đăng nhập lại.</p></>}
        onConfirm={() => { const r = RestoreInput.safeParse({ confirm, password }); if (!r.success) { setErr(Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message]))); return; } setErr({}); restore.mutate(); }}>
        <Field label={`Gõ ${RESTORE_WORD} để xác nhận`} value={confirm} error={err.confirm} autoComplete="off" onChange={(e) => setWord(e.target.value)} /><Field label="Mật khẩu của bạn" type="password" autoComplete="current-password" value={password} error={err.password} onChange={(e) => setPass(e.target.value)} />
      </Confirm>}
    </>
  );
}
