import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { CatalogInput, type CatalogName } from '@qlbs/contracts';
import type { ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../components/grid/local.tsx';
import { FormSheet } from '../components/sheet.tsx';
import { Button, Check, Confirm, Dock, Done, Failed, Field, InUse, Loading, PageHeader, Segment, Tag } from '../components/ui.tsx';
import { api, catalogQuery, refresh } from '../lib/api.ts';
import { IN_USE } from '../lib/labels.ts';

const LIST: { id: CatalogName; label: string; one: string }[] = [{ id: 'chuc-danh', label: 'Chức danh', one: 'chức danh' }, { id: 'chuc-vu', label: 'Chức vụ', one: 'chức vụ' }, { id: 'loai-nhan-vien', label: 'Loại nhân viên', one: 'loại nhân viên' }, { id: 'nguon-von', label: 'Nguồn vốn', one: 'nguồn vốn' }];

const COLUMNS: ColumnDef[] = [{ key: 'name', label: 'Tên', type: 'text', width: 280 }, { key: 'code', label: 'Mã', type: 'text', width: 140 }, { key: 'doctor', label: 'Là bác sĩ', type: 'pick', width: 104, labels: { true: 'Bác sĩ', false: 'Không' } }, { key: 'note', label: 'Ghi chú', type: 'text', width: 260 }, { key: 'used', label: 'Số người', type: 'number', width: 100, sum: true }, { key: 'sortOrder', label: 'Thứ tự', type: 'number', width: 92, off: true }, { key: 'active', label: 'Tình trạng', type: 'pick', width: 118, labels: IN_USE }];

export function CatalogsPage() {
  const { muc } = useSearch({ from: '/khung/quan-tri/danh-muc' }), go = useNavigate({ from: '/quan-tri/danh-muc' }), cat = LIST.find((c) => c.id === muc) ?? LIST[0]!;
  const { data, error, isPending, refetch } = useQuery(catalogQuery(cat.id));
  const [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const pick = data?.find((x) => x.id === pickId) ?? null, cur = open === 'sua' ? pick : null;
  const drop = useMutation({ mutationFn: () => api(null, `/catalogs/${cat.id}/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('catalogs'); } });
  const initial: CatalogInput = cur ? { code: cur.code, name: cur.name, note: cur.note, doctor: cur.doctor, sortOrder: cur.sortOrder, active: cur.active, updatedAt: cur.updatedAt } : { code: '', name: '', note: '', doctor: false, sortOrder: Math.max(0, ...(data ?? []).map((x) => x.sortOrder)) + 1, active: true };
  return (
    <>
      <PageHeader title="Danh mục"><Button kind="primary" onClick={() => { setDone(''); setPick(null); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm {cat.one}</Button></PageHeader>
      <Segment label="Chọn danh mục" value={cat.id} options={LIST} onChange={(id) => { setPick(null); setDone(''); void go({ search: { muc: id }, replace: true }); }} />
      {done && <Done>{done}</Done>}
      {isPending ? <Loading label={`Đang tải ${cat.one}`} /> : error ? <Failed error={error} retry={() => void refetch()} /> : <LocalGrid key={cat.id} name={`danh-muc-${cat.id}`} label={`Danh mục ${cat.one}`} rows={data} defs={cat.id === 'chuc-danh' ? COLUMNS : COLUMNS.filter((c) => c.key !== 'doctor')} id={(x) => x.id} openId={pickId ?? undefined} onOpen={(x) => setPick(x.id)} empty={<p>Chưa có {cat.one} nào. Bấm Thêm {cat.one} để bắt đầu.</p>}
        draw={{ name: (x) => <span className="font-semibold">{x.name}</span>, code: (x) => <span className="font-hep">{x.code}</span>, doctor: (x) => x.doctor && <Tag>Bác sĩ</Tag>, active: (x) => <InUse on={x.active} /> }}
        card={(x) => <span className="flex items-center justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{x.name}{x.doctor && <span className="ml-2"><Tag>Bác sĩ</Tag></span>}</span><span className="block text-sm text-mo">{[x.code, x.note].filter(Boolean).join(', ')}</span></span><span className="shrink-0 text-mo">{x.active ? `${x.used} người` : <Tag tone="gap">Ngừng dùng</Tag>}</span></span>} />}
      {pick && <Dock onClose={() => setPick(null)} title={pick.name} note={`Mã ${pick.code}; ${pick.used} người`}><Button kind="dock" onClick={() => setOpen('sua')}>Sửa</Button><Button kind="dock" onClick={() => { drop.reset(); setAsk(true); }}>Xoá</Button></Dock>}
      {open && <FormSheet key={`${open}${pickId}`} title={cur ? cur.name : `Thêm ${cat.one}`} note={cur && cur.used > 0 ? `${cur.used} người đang dùng, đổi tên thì hồ sơ của họ đổi theo` : undefined} initial={initial} schema={CatalogInput} path={`/catalogs/${cat.id}${cur ? `/${cur.id}` : ''}`} method={cur ? 'PUT' : 'POST'} save={cur ? 'Lưu' : `Thêm ${cat.one}`} onClose={() => setOpen(null)} onSaved={(r) => { setOpen(null); setDone(r.message); return refresh('catalogs', 'people'); }}>
        {({ v, set, err }) => <><Field label="Tên" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /><Field label="Mã" value={v.code} error={err.code} onChange={(e) => set({ code: e.target.value })} /><Field label="Thứ tự hiển thị" type="number" min={0} value={v.sortOrder} error={err.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} /><Field label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} />{cat.id === 'chuc-danh' && <Check label="Là bác sĩ" note="Người có chức danh này được xếp lịch khám và tự có phần sửa lỗi BHYT của mình" checked={v.doctor} onChange={(e) => set({ doctor: e.target.checked })} />}<Check label="Đang dùng" note="Tắt thì không chọn được khi thêm mới, hồ sơ cũ giữ nguyên" checked={v.active} onChange={(e) => set({ active: e.target.checked })} /></>}
      </FormSheet>}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá ${pick.name}?`} text={<p>Chỉ xoá được khi không còn ai dùng. Không phục hồi được sau khi xoá.</p>} action={`Xoá ${cat.one}`} danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
