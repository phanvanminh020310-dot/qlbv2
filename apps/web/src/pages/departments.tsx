import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Failed, Loading, PageHeader } from '../components/ui.tsx';
import { departmentsQuery } from '../lib/api.ts';
import { fold } from '../lib/nav.ts';

export function DepartmentsPage() {
  const { data, error, isPending, refetch } = useQuery(departmentsQuery);
  const [q, setQ] = useState('');
  const rows = data?.filter((d) => fold(`${d.code} ${d.name}`).includes(fold(q.trim()))) ?? [];
  return (
    <>
      <PageHeader title="Khoa phòng" note={data && `${data.length} đơn vị`}><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm khoa phòng" placeholder="Tìm theo tên hoặc mã" className="h-11 w-full rounded-[5px] border border-vien-o bg-mat px-3 lg:h-9 lg:w-72" /></PageHeader>
      <div className="border border-vien bg-mat">
        {isPending ? <Loading label="Đang tải khoa phòng" /> : error ? <Failed error={error} retry={() => void refetch()} /> : !rows.length ? <p className="p-6">Không có đơn vị nào khớp.</p> : (
          <ul className="md:grid md:grid-cols-2 xl:grid-cols-3">
            {rows.map((d) => (
              <li key={d.id} className="-mr-px flex items-center justify-between gap-3 border-b border-vien px-3.5 py-3 md:border-r">
                <div className="min-w-0"><p className="font-semibold">{d.name}</p><p className="text-mo">{[d.code, d.headName, !d.active && 'ngừng dùng'].filter(Boolean).join(', ')}</p></div>
                <Link to="/quan-tri/nguoi-dung" search={{ q: '', status: 'active', page: 1, pageSize: 25, departmentId: d.id }} className="flex min-h-11 shrink-0 items-center text-chinh-chu hover:underline">{d.userCount} người</Link>
              </li>))}
          </ul>)}
      </div>
    </>
  );
}
