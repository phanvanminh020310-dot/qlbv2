import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { StocktakeItem, Tally } from '@qlbs/contracts';
import { Button, Failed, Loading, PageHeader, Tag, cx } from '../../components/ui.tsx';
import { meQuery, refresh } from '../../lib/api.ts';
import { TSTATE, count, takesQuery } from '../../lib/asset.ts';
import { dmy } from '../../lib/labels.ts';
import { can } from '../../lib/nav.ts';
import { TakeForm } from './take-form.tsx';

/** Một vạch cho cả đợt: khớp, lệch, không thấy, chưa kiểm. */
export function Bar({ t, className }: { t: Tally; className?: string }) {
  const all = Math.max(1, t.expected), wait = Math.max(0, t.expected - t.checked), parts = [['bg-tot', t.match, 'khớp'], ['bg-canh', t.moved + t.worn, 'lệch'], ['bg-gap', t.missing, 'không thấy'], ['', wait, 'chưa kiểm']] as const;
  return <div role="img" aria-label={parts.filter(([, n]) => n).map(([, n, l]) => `${n} ${l}`).join(', ') || 'Chưa có số liệu'} className={cx('flex h-2 overflow-hidden rounded-full bg-chim', className)}>{parts.map(([c, n, l]) => c && n > 0 && <span key={l} className={c} style={{ width: `${(n / all) * 100}%` }} />)}</div>;
}
const Row = ({ t }: { t: StocktakeItem }) => { const diff = t.moved + t.worn + t.missing + t.extra + t.unknown; return <li className="border-b border-vien last:border-0"><Link to="/tai-san/kiem-ke/$id" params={{ id: String(t.id) }} className="grid gap-x-6 gap-y-2 px-4 py-3.5 hover:bg-mat2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_9rem] lg:items-center">
  <div className="min-w-0"><p className="font-semibold">{t.name}</p><p className="text-mo"><span className="font-hep">{t.code}</span>, {t.scopeText}</p></div>
  {t.state === 'DRAFT' ? <p className="text-mo">{t.plannedOn ? `Dự kiến xong ${dmy(t.plannedOn)}` : 'Chưa chốt sổ'}</p> : <div className="flex flex-col gap-1.5"><Bar t={t} /><p className="text-sm text-mo">{t.expected ? <>Đã kiểm {count(t.checked)} trên {count(t.expected)}{diff > 0 && `, ${count(diff)} chênh lệch`}</> : `Đã quét ${count(t.seen)}`}</p></div>}
  <div className="lg:text-right"><Tag tone={TSTATE[t.state].tone}>{TSTATE[t.state].label}</Tag><p className="mt-1 text-sm text-mo">{t.completedAt ? dmy(t.completedAt) : t.startedAt ? `Từ ${dmy(t.startedAt)}` : ''}</p></div></Link></li>; };
export function TakesPage() {
  const { data, error, refetch } = useQuery(takesQuery), me = useSuspenseQuery(meQuery).data!, go = useNavigate(), [form, setForm] = useState(false);
  return <>
    <PageHeader title="Kiểm kê tài sản">{can(me, 'asset.edit') && <Button kind="primary" onClick={() => setForm(true)}><Plus size={17} aria-hidden />Lập đợt kiểm kê</Button>}</PageHeader>
    <div className="khoi">{error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải các đợt kiểm kê" /> : data.length ? <ul>{data.map((t) => <Row key={t.id} t={t} />)}</ul> : <p className="p-6">Chưa có đợt kiểm kê nào. Lập đợt, chốt sổ, rồi đi quét tem ở từng khoa.</p>}</div>
    {form && <TakeForm onClose={() => setForm(false)} onSaved={async (r) => { setForm(false); await refresh('asset'); if (r.id) void go({ to: '/tai-san/kiem-ke/$id', params: { id: String(r.id) } }); }} />}
  </>;
}
