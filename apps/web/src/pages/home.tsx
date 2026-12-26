import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { PageHeader } from '../components/ui.tsx';
import { meQuery } from '../lib/api.ts';
import { navFor } from '../lib/nav.ts';

export function HomePage() {
  const me = useSuspenseQuery(meQuery).data!, mods = navFor(me).filter((m) => m.id !== 'hom-nay'), ready = mods.filter((m) => m.items.some((i) => i.ready)), later = mods.filter((m) => !ready.includes(m));
  const day = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <>
      <PageHeader title={day.charAt(0).toUpperCase() + day.slice(1)} note={[me.fullName, me.profession, me.unitName].filter(Boolean).join(', ')} />
      {ready.map((m) => (
        <section key={m.id} className="khoi"><h2 className="flex items-center gap-2.5 border-b border-vien px-4 py-2.5 font-semibold"><m.icon size={18} className="text-chinh-chu" aria-hidden />{m.label}</h2>
          <ul className="grid sm:grid-cols-2 xl:grid-cols-4">{m.items.filter((i) => i.ready).map((i) => <li key={i.to} className="-mr-px -mb-px border-r border-b border-vien"><Link to={i.to} className="flex min-h-12 items-center justify-between gap-3 px-4 hover:bg-mat2">{i.label}<ChevronRight size={17} className="text-mo" aria-hidden /></Link></li>)}</ul></section>))}
      {later.length > 0 && <section><h2 className="mb-1.5 font-semibold">Đang làm, chưa dùng được</h2><p className="max-w-prose text-mo">{later.map((m) => m.label).join(', ')}. Các phần này hiện vẫn làm trên phần mềm cũ.</p></section>}
    </>
  );
}
