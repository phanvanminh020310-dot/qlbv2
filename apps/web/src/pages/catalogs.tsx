import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { CatalogInput, type CatalogName } from '@qlbs/contracts';
import { FormSheet } from '../components/sheet.tsx';
import { Button, Check, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Tag, cx, table } from '../components/ui.tsx';
import { api, catalogQuery, meQuery, refresh } from '../lib/api.ts';
import { can } from '../lib/nav.ts';

const LIST: { id: CatalogName; label: string; one: string; perm: string }[] = [
  { id: 'chuc-danh', label: 'Chức danh', one: 'chức danh', perm: 'job_title' }, { id: 'chuc-vu', label: 'Chức vụ', one: 'chức vụ', perm: 'management_position' }, { id: 'loai-nhan-vien', label: 'Loại nhân viên', one: 'loại nhân viên', perm: 'employee_type' }];

export function CatalogsPage() {
  const me = useSuspenseQuery(meQuery).data!, mine = LIST.filter((c) => can(me, `${c.perm}.view`)), { muc } = useSearch({ from: '/khung/quan-tri/danh-muc' }), go = useNavigate({ from: '/quan-tri/danh-muc' });
  const cat = mine.find((c) => c.id === muc) ?? mine[0]!;
  const { data, error, isPending, refetch } = useQuery(catalogQuery(cat.id));
  const [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const pick = data?.find((x) => x.id === pickId) ?? null, cur = open === 'sua' ? pick : null;
  const drop = useMutation({ mutationFn: () => api(null, `/catalogs/${cat.id}/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('catalogs'); } });
  const initial: CatalogInput = cur ? { code: cur.code, name: cur.name, note: cur.note, sortOrder: cur.sortOrder, active: cur.active, updatedAt: cur.updatedAt } : { code: '', name: '', note: '', sortOrder: Math.max(0, ...(data ?? []).map((x) => x.sortOrder)) + 1, active: true };
  return (
    <>
      <PageHeader title="Danh mục chung">{can(me, `${cat.perm}.create`) && <Button kind="primary" onClick={() => { setDone(''); setPick(null); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm {cat.one}</Button>}</PageHeader>
      <div role="group" aria-label="Chọn danh mục" className="flex gap-1 self-start rounded-[6px] bg-chim p-1 max-sm:w-full">{mine.map((c) => <button key={c.id} type="button" aria-pressed={c.id === cat.id} onClick={() => { setPick(null); setDone(''); void go({ search: { muc: c.id }, replace: true }); }} className={cx('min-h-10 rounded px-3 max-sm:flex-1 lg:min-h-8', c.id === cat.id ? 'bg-mat font-semibold' : 'text-mo hover:text-chu')}>{c.label}</button>)}</div>
      {done && <Done>{done}</Done>}
      <div className="border border-vien bg-mat">
        {isPending ? <Loading label={`Đang tải ${cat.one}`} /> : error ? <Failed error={error} retry={() => void refetch()} /> : !data.length ? <p className="p-6">Chưa có {cat.one} nào.</p> : (
          <table className={table}><thead><tr><th scope="col">Tên</th><th scope="col" className="max-sm:hidden">Mã</th><th scope="col" className="max-md:hidden">Ghi chú</th><th scope="col" className="text-right">Số người</th><th scope="col">Trạng thái</th></tr></thead><tbody>{data.map((x) => (
            <tr key={x.id} onClick={() => setPick(x.id)} className={cx('cursor-pointer', pickId === x.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><td><button type="button" aria-pressed={pickId === x.id} className="min-h-8 text-left font-semibold lg:min-h-0">{x.name}</button></td><td className="max-sm:hidden">{x.code}</td><td className="text-mo max-md:hidden">{x.note}</td><td className="text-right">{x.userCount}</td><td>{x.active ? <Tag tone="tot">Đang dùng</Tag> : <Tag tone="gap">Ngừng dùng</Tag>}</td></tr>))}</tbody></table>)}
      </div>
      {pick && <Dock onClose={() => setPick(null)} title={pick.name} note={`Mã ${pick.code}; ${pick.userCount} người`}>
        {can(me, `${cat.perm}.update`) && <Button kind="dock" onClick={() => setOpen('sua')}>Sửa</Button>}{can(me, `${cat.perm}.delete`) && <Button kind="dock" onClick={() => { drop.reset(); setAsk(true); }}>Xoá</Button>}
      </Dock>}
      {open && <FormSheet key={`${open}${pickId}`} title={cur ? cur.name : `Thêm ${cat.one}`} note={cur && cur.userCount > 0 ? `Đổi tên thì hồ sơ của ${cur.userCount} người đổi theo` : undefined} initial={initial} schema={CatalogInput} path={`/catalogs/${cat.id}${cur ? `/${cur.id}` : ''}`} method={cur ? 'PUT' : 'POST'} save={cur ? 'Lưu' : `Thêm ${cat.one}`} onClose={() => setOpen(null)} onSaved={(r) => { setOpen(null); setDone(r.message); return refresh('catalogs', 'users'); }}>
        {({ v, set, err }) => <><Field label="Tên" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /><Field label="Mã" value={v.code} error={err.code} onChange={(e) => set({ code: e.target.value })} /><Field label="Thứ tự hiển thị" type="number" min={0} value={v.sortOrder} error={err.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} /><Field label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} /><Check label="Đang dùng" note="Tắt thì không chọn được khi thêm mới, hồ sơ cũ giữ nguyên" checked={v.active} onChange={(e) => set({ active: e.target.checked })} /></>}
      </FormSheet>}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá ${pick.name}?`} text={<p>Chỉ xoá được khi không còn ai dùng. Không phục hồi được sau khi xoá.</p>} action={`Xoá ${cat.one}`} danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
