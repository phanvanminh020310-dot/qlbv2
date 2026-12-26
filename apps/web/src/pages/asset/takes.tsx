import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { StocktakeItem, Tally } from '@qlbs/contracts';
import { Button, Failed, Loading, PageHeader, Tag, cx } from '../../components/ui.tsx';
import { meQuery, refresh } from '../../lib/api.ts';
import type { ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../../components/grid/local.tsx';
import { TSTATE, count, takesQuery } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';
import { TakeForm } from './take-form.tsx';

/** Một vạch cho cả đợt: khớp, lệch, không thấy, chưa kiểm. */
export function Bar({ t, className }: { t: Tally; className?: string }) {
  const all = Math.max(1, t.expected), wait = Math.max(0, t.expected - t.checked), parts = [['bg-tot', t.match, 'khớp'], ['bg-canh', t.moved + t.worn, 'lệch'], ['bg-gap', t.missing, 'không thấy'], ['', wait, 'chưa kiểm']] as const;
  return <div role="img" aria-label={parts.filter(([, n]) => n).map(([, n, l]) => `${n} ${l}`).join(', ') || 'Chưa có số liệu'} className={cx('flex h-2 overflow-hidden rounded-full bg-chim', className)}>{parts.map(([c, n, l]) => c && n > 0 && <span key={l} className={c} style={{ width: `${(n / all) * 100}%` }} />)}</div>;
}
const diffOf = (t: StocktakeItem) => t.moved + t.worn + t.missing + t.extra + t.unknown, valueOf = (t: StocktakeItem, k: string): string | number | null => k === 'diff' ? diffOf(t) : k === 'share' ? (t.expected ? Math.round((t.checked / t.expected) * 100) : null) : t[k as 'code'];
const STATES = Object.fromEntries(Object.entries(TSTATE).map(([k, v]) => [k, v.label])), COLUMNS: ColumnDef[] = [{ key: 'name', label: 'Đợt kiểm kê', type: 'text', width: 260 }, { key: 'code', label: 'Mã', type: 'text', width: 116 }, { key: 'scopeText', label: 'Phạm vi', type: 'text', width: 200 }, { key: 'state', label: 'Trạng thái', type: 'pick', width: 130, labels: STATES }, { key: 'share', label: 'Tiến độ (%)', type: 'number', width: 220 }, { key: 'diff', label: 'Chênh lệch', type: 'number', width: 112 }, { key: 'missing', label: 'Không thấy', type: 'number', width: 112, off: true }, { key: 'expected', label: 'Số theo sổ', type: 'number', width: 112, off: true }, { key: 'checked', label: 'Đã kiểm', type: 'number', width: 104, off: true }, { key: 'plannedOn', label: 'Dự kiến xong', type: 'date', width: 122 }, { key: 'startedAt', label: 'Bắt đầu', type: 'time', width: 150, off: true }, { key: 'completedAt', label: 'Hoàn tất', type: 'time', width: 150 }];
const Progress = ({ t }: { t: StocktakeItem }) => t.state === 'DRAFT' ? <span className="text-mo">Chưa chốt sổ</span> : <span className="flex flex-col gap-1 text-left"><Bar t={t} /><span className="text-sm text-mo">{t.expected ? `${count(t.checked)} trên ${count(t.expected)}` : `Đã quét ${count(t.seen)}`}</span></span>;
export function TakesPage() {
  const { data, error, refetch } = useQuery(takesQuery), me = useSuspenseQuery(meQuery).data!, go = useNavigate(), [form, setForm] = useState(false);
  return <>
    <PageHeader title="Kiểm kê tài sản">{can(me, 'asset.edit') && <Button kind="primary" onClick={() => setForm(true)}><Plus size={17} aria-hidden />Lập đợt kiểm kê</Button>}</PageHeader>
    {error ? <div className="khoi"><Failed error={error} retry={() => void refetch()} /></div> : !data ? <div className="khoi"><Loading label="Đang tải các đợt kiểm kê" /></div> : <LocalGrid name="dot-kiem-ke" label="Các đợt kiểm kê" rows={data} defs={COLUMNS} value={valueOf} id={(t) => t.id} onOpen={(t) => void go({ to: '/tai-san/kiem-ke/$id', params: { id: String(t.id) } })} empty={<p>Chưa có đợt kiểm kê nào. Lập đợt, chốt sổ, rồi đi quét tem ở từng khoa.</p>}
      draw={{ name: (t) => <span className="font-semibold">{t.name}</span>, code: (t) => <span className="font-hep whitespace-nowrap">{t.code}</span>, state: (t) => <Tag tone={TSTATE[t.state].tone}>{TSTATE[t.state].label}</Tag>, share: (t) => <Progress t={t} />, diff: (t) => diffOf(t) > 0 && <span className="font-medium text-canh">{count(diffOf(t))}</span> }}
      card={(t) => <span className="flex flex-col gap-1.5"><span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{t.name}</span><span className="block truncate text-mo"><span className="font-hep">{t.code}</span>, {t.scopeText}</span></span><Tag tone={TSTATE[t.state].tone}>{TSTATE[t.state].label}</Tag></span><Progress t={t} /></span>} />}
    {form && <TakeForm onClose={() => setForm(false)} onSaved={async (r) => { setForm(false); await refresh('asset'); if (r.id) void go({ to: '/tai-san/kiem-ke/$id', params: { id: String(r.id) } }); }} />}
  </>;
}
