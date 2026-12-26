import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { ActivityQuery } from '@qlbs/contracts';
import { Failed, Loading, PageHeader, Pager, SearchBox, Tag, box, cx, when } from '../components/ui.tsx';
import { activitiesQuery } from '../lib/api.ts';
import { areaName, fieldName } from '../lib/labels.ts';

export function ActivitiesPage() {
  const search = useSearch({ from: '/khung/quan-tri/nhat-ky' }), go = useNavigate({ from: '/quan-tri/nhat-ky' }), { data: d, error, isPending, isPlaceholderData, refetch } = useQuery(activitiesQuery(search)), [text, setText] = useState(search.q);
  const set = (v: Partial<ActivityQuery>) => void go({ search: { ...search, page: 1, ...v }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 300); return () => clearTimeout(t); });
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  return (
    <>
      <PageHeader title="Nhật ký" note={d && `${d.total.toLocaleString('vi-VN')} dòng`} />
      <div className="grid grid-cols-2 gap-2 lg:flex">
        <select aria-label="Loại nhật ký" className={cx(box, 'min-w-0')} value={search.kind} onChange={(e) => set({ kind: e.target.value as ActivityQuery['kind'], area: '' })}><option value="thao-tac">Thao tác</option><option value="dang-nhap">Đăng nhập</option></select>
        {search.kind === 'thao-tac' ? <select aria-label="Khu vực" className={cx(box, 'min-w-0')} value={search.area} onChange={(e) => set({ area: e.target.value })}><option value="">Mọi khu vực</option>{d?.areas.map((m) => <option key={m} value={m}>{areaName(m)}</option>)}</select> : <span className="lg:hidden" />}
        <SearchBox className="col-span-2 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm trong nhật ký" placeholder={search.kind === 'thao-tac' ? 'Nội dung, người làm' : 'Người đăng nhập, địa chỉ máy'} />
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">Từ ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.from ?? ''} max={search.to} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">đến ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.to ?? ''} min={search.from} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
      </div>
      <div className={cx('khoi', isPlaceholderData && 'opacity-60')}>
        {isPending ? <Loading label="Đang tải nhật ký" /> : error ? <Failed error={error} retry={() => void refetch()} /> : !d.items.length ? <p className="p-6">Không có dòng nào khớp. Hãy đổi từ khoá hoặc khoảng ngày.</p> : (
          <>
            <ul>{d.items.map((i) => (
              <li key={i.id} className="border-b border-vien px-3.5 py-2.5 last:border-0 lg:grid lg:grid-cols-[9.5rem_14rem_minmax(0,1fr)] lg:gap-4">
                <p className="text-mo">{when(i.at)}</p>
                <p className="min-w-0"><span className="font-medium">{i.who || 'Hệ thống'}</span><span className="block text-sm text-mo">{i.ip}</span></p>
                <div className="min-w-0">
                  <p className="break-words">{search.kind === 'thao-tac' && <span className="mr-2 text-mo">{areaName(i.area)}</span>}{i.summary || i.action}{!i.ok && <span className="ml-2"><Tag tone="gap">Không thành công</Tag></span>}</p>
                  {i.changes.length > 0 && <details className="mt-0.5"><summary className="inline-flex min-h-8 items-center text-sm text-chinh-chu lg:min-h-0">{i.changes.length} mục thay đổi</summary><dl className="mt-1 flex flex-col gap-1 text-sm">{i.changes.map((c) => <div key={c.field} className="sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3"><dt className="text-mo">{fieldName(c.field, i.area)}</dt><dd className="break-words">{c.before && <><del className="text-mo">{c.before}</del> thành </>}<span className="font-medium">{c.after || 'trống'}</span></dd></div>)}</dl></details>}
                </div>
              </li>))}</ul>
            <Pager page={search.page} pages={pages} back="Mới hơn" next="Cũ hơn" onPage={(page) => set({ page })} />
          </>)}
      </div>
    </>
  );
}
