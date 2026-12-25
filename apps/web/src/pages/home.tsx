import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { PageHeader } from '../components/ui.tsx';
import { meQuery } from '../lib/api.ts';
import { navFor } from '../lib/nav.ts';

export function HomePage() {
  const me = useSuspenseQuery(meQuery).data!;
  const mods = navFor(me).filter((m) => m.id !== 'tong-quan');
  const today = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <>
      <PageHeader title={`Chào ${me.fullName}`} note={today} />
      <p className="text-mo">{[me.title, me.departmentName].filter(Boolean).join(', ')}</p>
      {mods.length
        ? <ul className="grid border border-vien bg-mat md:grid-cols-2 xl:grid-cols-3">
            {mods.map((m) => (
              <li key={m.id} className="-mr-px -mb-px border-r border-b border-vien">
                <Link to={(m.items.find((i) => i.ready) ?? m.items[0]!).to} className="flex h-full min-h-22 items-center gap-4 px-4 py-3.5 hover:bg-mat2">
                  <m.icon size={26} className="shrink-0 text-chinh-chu" aria-hidden />
                  <span className="min-w-0 flex-1"><span className="block text-base font-semibold">{m.label}</span><span className="block text-mo">{m.about}</span>
                    {!m.items.some((i) => i.ready) && <span className="mt-1 block text-sm text-canh">Đang làm, chưa dùng được</span>}</span>
                  <ChevronRight size={18} className="text-mo" aria-hidden />
                </Link>
              </li>))}
          </ul>
        : <p>Tài khoản chưa được cấp chức năng nào. Hãy liên hệ quản trị phần mềm.</p>}
    </>
  );
}
