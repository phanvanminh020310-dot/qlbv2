import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useState } from 'react';
import { api, refresh } from '../lib/api.ts';
import { noticesQuery } from '../lib/duty.ts';
import { Button, cx } from './ui.tsx';

export function ago(iso: string): string {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'vừa xong' : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.floor(m / 60)} giờ trước` : new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
/** Đường dẫn trong thông báo có thể kèm điều kiện, ví dụ ?tuan=2026-12-21. */
const target = (link: string) => { const u = new URL(link, location.origin); return { to: u.pathname, search: Object.fromEntries([...u.searchParams].map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v])) as never }; };
export function NoticeBell() {
  const { data } = useQuery(noticesQuery), [open, setOpen] = useState(false), n = data?.unread ?? 0;
  const read = useMutation({ mutationFn: (ids?: number[]) => api(null, '/notices/read', ids ? { ids } : {}), onSuccess: () => refresh('notices') });
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={n ? `Thông báo, ${n} chưa đọc` : 'Thông báo'} className="relative grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9"><Bell size={20} aria-hidden />{n > 0 && <span aria-hidden className="absolute top-1 right-0.5 min-w-4.5 rounded-full bg-gap px-1 text-center text-xs leading-4.5 font-semibold text-mat lg:-top-0.5 lg:-right-0.5">{n > 99 ? '99+' : n}</span>}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={12} aria-label="Thông báo" className="z-50 flex max-h-[min(36rem,80dvh)] w-[min(25rem,calc(100vw-1.5rem))] flex-col rounded-[0.875rem] border border-vien bg-mat shadow-2xl outline-none">
          <div className="flex min-h-12 items-center justify-between gap-2 border-b border-vien pr-2 pl-4"><h2 className="font-semibold">Thông báo</h2>{n > 0 && <Button kind="quiet" busy={read.isPending} onClick={() => read.mutate(undefined)}>Đọc hết</Button>}</div>
          <ul className="overflow-y-auto">
            {data?.items.map((x) => { const inside = <><span className="flex items-baseline justify-between gap-3"><span className={cx('min-w-0', !x.read && 'font-semibold', x.urgent && !x.read && 'text-gap')}>{x.title}</span><span className="shrink-0 text-sm text-mo">{ago(x.at)}</span></span>{x.body && <span className="mt-0.5 block text-sm text-mo">{x.body}</span>}</>, cls = cx('block w-full border-b border-vien px-4 py-2.5 text-left hover:bg-mat2', !x.read && 'bg-chinh-nhat/50'), done = () => { if (!x.read) read.mutate([x.id]); setOpen(false); };
              return <li key={x.id}>{x.link ? <Link {...target(x.link)} className={cls} onClick={done}>{inside}</Link> : <button type="button" className={cls} onClick={done}>{inside}</button>}</li>; })}
            {!data?.items.length && <li className="px-4 py-8 text-center text-mo">Chưa có thông báo nào.</li>}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
