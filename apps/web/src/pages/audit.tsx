import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AuditQuery } from '@qlbs/contracts';
import { Button, Failed, Loading, PageHeader, Tag, box, cx, when } from '../components/ui.tsx';
import { auditQuery } from '../lib/api.ts';
import { auditName, fieldName } from '../lib/labels.ts';

export function AuditPage() {
  const search = useSearch({ from: '/khung/quan-tri/nhat-ky' }), go = useNavigate({ from: '/quan-tri/nhat-ky' }), { data: d, error, isPending, isPlaceholderData, refetch } = useQuery(auditQuery(search)), [text, setText] = useState(search.q);
  const set = (v: Partial<AuditQuery>) => void go({ search: { ...search, page: 1, ...v }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 300); return () => clearTimeout(t); });
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  return (
    <>
      <PageHeader title="Nhật ký" note={d && `${d.total.toLocaleString('vi-VN')} dòng`} />
      <div className="grid grid-cols-2 gap-2 lg:flex">
        <select aria-label="Loại nhật ký" className={cx(box, 'min-w-0')} value={search.kind} onChange={(e) => set({ kind: e.target.value as AuditQuery['kind'], module: '' })}><option value="thao-tac">Thao tác</option><option value="dang-nhap">Đăng nhập</option></select>
        {search.kind === 'thao-tac' ? <select aria-label="Phân hệ" className={cx(box, 'min-w-0')} value={search.module} onChange={(e) => set({ module: e.target.value })}><option value="">Mọi phân hệ</option>{d?.modules.map((m) => <option key={m} value={m}>{auditName(m)}</option>)}</select> : <span className="lg:hidden" />}
        <label className={cx(box, 'col-span-2 flex items-center gap-2 lg:w-80')}><Search size={17} className="shrink-0 text-mo" aria-hidden /><input value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm trong nhật ký" placeholder={search.kind === 'thao-tac' ? 'Nội dung, người làm' : 'Người đăng nhập, địa chỉ máy'} className="min-w-0 flex-1 bg-transparent outline-none" /></label>
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">Từ ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.from ?? ''} max={search.to} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">đến ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.to ?? ''} min={search.from} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
      </div>
      <div className={cx('border border-vien bg-mat', isPlaceholderData && 'opacity-60')}>
        {isPending ? <Loading label="Đang tải nhật ký" /> : error ? <Failed error={error} retry={() => void refetch()} /> : !d.items.length ? <p className="p-6">Không có dòng nào khớp. Hãy đổi từ khoá hoặc khoảng ngày.</p> : (
          <>
            <ul>{d.items.map((i) => (
              <li key={i.id} className="border-b border-vien px-3.5 py-2.5 last:border-0 lg:grid lg:grid-cols-[9.5rem_14rem_minmax(0,1fr)] lg:gap-4">
                <p className="text-mo">{when(i.at)}</p>
                <p className="min-w-0"><span className="font-medium">{i.who || i.username || 'Hệ thống'}</span><span className="block text-sm text-mo">{[i.who && i.username, i.ip].filter(Boolean).join(', ')}</span></p>
                <div className="min-w-0">
                  <p className="break-words">{search.kind === 'thao-tac' && <span className="mr-2 text-mo">{auditName(i.module)}</span>}{i.description || i.action}{!i.ok && <span className="ml-2"><Tag tone="gap">Không thành công</Tag></span>}</p>
                  {i.changes.length > 0 && <details className="mt-0.5"><summary className="inline-flex min-h-8 items-center text-sm text-chinh-chu lg:min-h-0">{i.changes.length} mục thay đổi</summary><dl className="mt-1 flex flex-col gap-1 text-sm">{i.changes.map((c) => <div key={c.field} className="sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3"><dt className="text-mo">{fieldName(c.field)}</dt><dd className="break-words">{c.before && <><del className="text-mo">{c.before}</del> thành </>}<span className="font-medium">{c.after || 'trống'}</span></dd></div>)}</dl></details>}
                </div>
              </li>))}</ul>
            {pages > 1 && <div className="flex items-center justify-between gap-3 border-t border-vien px-3 py-2 lg:justify-end"><Button disabled={search.page <= 1} onClick={() => set({ page: search.page - 1 })}><ChevronLeft size={17} aria-hidden />Mới hơn</Button><span>Trang {d.page.toLocaleString('vi-VN')} trên {pages.toLocaleString('vi-VN')}</span><Button disabled={search.page >= pages} onClick={() => set({ page: search.page + 1 })}>Cũ hơn<ChevronRight size={17} aria-hidden /></Button></div>}
          </>)}
      </div>
    </>
  );
}
