import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowLeftRight, ChevronRight, ClipboardCheck, FilePen, GraduationCap, ListChecks, Users } from 'lucide-react';
import { WEEKDAYS, addDays, dm, today, weekday } from '@qlbs/rules';
import { Button, Loading, PageHeader, Tag, cx } from '../components/ui.tsx';
import { meQuery } from '../lib/api.ts';
import { studyQuery, changesQuery, myDutyQuery } from '../lib/duty.ts';
import { groupBy } from '../lib/labels.ts';
import { navFor } from '../lib/nav.ts';
import { recordTurnQuery } from '../lib/record.ts';
import { reportTurnQuery } from '../lib/report.ts';
import { taskTurnQuery } from '../lib/task.ts';

/** Ca khám của tôi, việc đang chờ tôi, rồi mới tới các chức năng. */
export function HomePage() {
  const me = useSuspenseQuery(meQuery).data!, mods = navFor(me).filter((m) => m.id !== 'hom-nay'), ready = mods.filter((m) => m.items.some((i) => i.ready)), later = mods.filter((m) => !ready.includes(m));
  const day = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), duty = useQuery(myDutyQuery), changes = useQuery(changesQuery('open', 1)), turn = useQuery(recordTurnQuery), job = useQuery(taskTurnQuery).data, head = useQuery({ ...reportTurnQuery, enabled: me.access['headcount.enter'] !== undefined }).data?.headcount ?? [], away = useQuery({ ...studyQuery(today(), addDays(today(), 30)), enabled: me.access['away.edit'] !== undefined });
  const mine = changes.data?.items.filter((c) => c.can.some((a) => a !== 'cancel' && a !== 'reject' && a !== 'decline')) ?? [], wait = away.data?.waiting.filter((w) => w.canDecide).length ?? 0;
  const todo = [...(head.length ? [{ to: '/bao-cao/quan-so', icon: Users, text: `Chưa ký quân số hôm nay: ${head.join(', ')}`, urgent: false }] : []), ...(mine.length ? [{ to: '/lich-kham/doi-lich', icon: ArrowLeftRight, text: `${mine.length} yêu cầu đổi lịch chờ bạn trả lời`, urgent: mine.some((c) => c.urgent) }] : []), ...(wait ? [{ to: '/lich-kham/lich-hoc', icon: GraduationCap, text: `${wait} đơn đăng ký học chờ duyệt`, urgent: false }] : []), ...(turn.data?.count ? [{ to: '/benh-an', icon: FilePen, text: `${turn.data.count} phiếu sửa hồ sơ chờ bạn ký`, urgent: turn.data.urgent > 0 }] : []),
    ...(job && job.late + job.today + job.fresh > 0 ? [{ to: '/cong-viec', icon: ListChecks, text: `Việc của bạn: ${[job.late && `${job.late} quá hạn`, job.today && `${job.today} đến hạn hôm nay`, job.fresh && `${job.fresh} mới giao`].filter(Boolean).join(', ')}`, urgent: job.late + job.urgent > 0 }] : []), ...(job?.review ? [{ to: '/cong-viec', icon: ClipboardCheck, search: { show: 'REVIEW' }, text: `${job.review} việc chờ bạn duyệt`, urgent: false }] : [])], days = groupBy(duty.data ?? [], (d) => d.day).slice(0, 8), shift = me.isDoctor || days.length > 0;
  return (
    <>
      <PageHeader title={day.charAt(0).toUpperCase() + day.slice(1)} note={[me.fullName, me.profession, me.unitName].filter(Boolean).join(', ')} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className={cx('khoi', !shift && 'lg:col-span-2')}><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Chờ bạn</h2>{!todo.length ? <p className="px-4 py-4 text-mo">{turn.isPending || changes.isPending ? 'Đang tải việc chờ bạn' : 'Không có việc nào chờ bạn.'}</p>
          : <ul>{todo.map((t) => <li key={t.text} className="border-b border-vien last:border-0"><Link to={t.to} search={('search' in t ? t.search : {}) as never} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-mat2"><t.icon size={18} className="shrink-0 text-mo" aria-hidden /><span className="min-w-0 flex-1">{t.text}</span>{t.urgent && <Tag tone="gap">Gấp</Tag>}<ChevronRight size={17} className="shrink-0 text-mo" aria-hidden /></Link></li>)}</ul>}</section>
        {shift && <section className="khoi"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Ca khám của tôi</h2>{duty.error ? <p className="flex items-center gap-3 px-4 py-4">{duty.error.message}<Button onClick={() => void duty.refetch()}>Tải lại</Button></p> : duty.isPending ? <Loading label="Đang tải ca khám" /> : !days.length ? <p className="px-4 py-4 text-mo">Chưa có ca khám nào sắp tới.</p>
          : <ol>{days.map(([d, l]) => <li key={d} className={cx('border-b border-vien last:border-0', d === today() && 'bg-chinh-nhat/50')}><Link to="/lich-kham" search={{ tuan: d }} className="grid min-h-12 grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-3 px-4 py-2.5 hover:bg-mat2"><span className="font-semibold">{d === today() ? 'Hôm nay' : d === addDays(today(), 1) ? 'Ngày mai' : WEEKDAYS[weekday(d)]} <span className="font-hep font-normal text-mo">{dm(d)}</span></span><span>{l.map((s) => <span key={s.postId} className="block">{s.room}, {s.shift.toLowerCase()} <span className="whitespace-nowrap text-mo">{s.start} đến {s.end}</span>{s.waiting && <span className="text-canh">, đang xin đổi</span>}</span>)}</span></Link></li>)}</ol>}</section>}
      </div>
      <section className="khoi"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Mở nhanh</h2>
        <dl>{ready.map((m) => <div key={m.id} className="border-b border-vien last:border-0 lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:items-center">
          <dt className="flex items-center gap-2.5 px-4 pt-3 font-medium lg:py-2"><m.icon size={18} className="shrink-0 text-chinh-chu" aria-hidden />{m.label}</dt>
          <dd className="flex flex-wrap gap-1 px-2 py-1.5">{m.items.filter((i) => i.ready).map((i) => <Link key={i.to} to={i.to} className="flex min-h-11 items-center rounded-md px-2.5 text-mo hover:bg-chim hover:text-chu lg:min-h-9">{i.label}</Link>)}</dd></div>)}</dl></section>
      {later.length > 0 && <section><h2 className="mb-1.5 font-semibold">Đang làm, chưa dùng được</h2><p className="max-w-prose text-mo">{later.map((m) => m.label).join(', ')}. Các phần này hiện vẫn làm trên phần mềm cũ.</p></section>}
    </>
  );
}
