import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { UnitInput, type UnitItem } from '@qlbs/contracts';
import { cellOf, type ColumnDef } from '@qlbs/rules';
import { LocalGrid } from '../components/grid/local.tsx';
import { FormSheet } from '../components/sheet.tsx';
import { Facts, Part, Split } from '../components/side.tsx';
import { Button, Check, Confirm, Done, Failed, Field, InUse, Loading, PageHeader, Pick, SearchBox, Tag, buttonClass, cx } from '../components/ui.tsx';
import { api, meQuery, refresh, unitsQuery } from '../lib/api.ts';
import { IN_USE, KIND } from '../lib/labels.ts';
import { can, matches } from '../lib/nav.ts';

/** Các đơn vị nằm dưới một đơn vị; danh sách đã xếp theo cây nên chỉ cần đọc tới khi hết nhánh. */
function under(list: UnitItem[], id: number) { const at = list.findIndex((u) => u.id === id), out: UnitItem[] = []; for (const u of list.slice(at + 1)) { if (u.depth <= list[at]!.depth) break; out.push(u); } return out; }

const COLUMNS: ColumnDef[] = [{ key: 'name', label: 'Đơn vị', type: 'text', width: 300 }, { key: 'code', label: 'Mã', type: 'text', width: 116 }, { key: 'shortName', label: 'Tên ngắn', type: 'text', width: 130, off: true }, { key: 'kind', label: 'Loại', type: 'pick', width: 118, labels: KIND }, { key: 'parent', label: 'Thuộc đơn vị', type: 'text', width: 190, off: true }, { key: 'headName', label: 'Phụ trách', type: 'text', width: 180 }, { key: 'phone', label: 'Điện thoại', type: 'text', width: 124 }, { key: 'email', label: 'Thư điện tử', type: 'text', width: 180, off: true }, { key: 'people', label: 'Số người', type: 'number', width: 98, sum: true }, { key: 'note', label: 'Ghi chú', type: 'text', width: 200, off: true }, { key: 'active', label: 'Tình trạng', type: 'pick', width: 118, labels: IN_USE }];
export function UnitsPage() {
  const me = useSuspenseQuery(meQuery).data!, { data, error, isPending, refetch } = useQuery(unitsQuery), edit = can(me, 'org.edit');
  const [q, setQ] = useState(''), [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const all = data ?? [], rows = q.trim() ? all.filter((u) => matches(`${u.code} ${u.name} ${u.shortName}`, q.trim())) : all, pick = all.find((u) => u.id === pickId) ?? null, cur = open === 'sua' ? pick : null, below = pick ? under(all, pick.id) : [], names = new Map(all.map((u) => [u.id, u.name])), parents = new Set(all.map((u) => u.parentId));
  const drop = useMutation({ mutationFn: () => api(null, `/units/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('units'); } });
  const initial: UnitInput = cur ? { code: cur.code, name: cur.name, shortName: cur.shortName, kind: cur.kind, parentId: cur.parentId, headName: cur.headName, phone: cur.phone, email: cur.email, note: cur.note, sortOrder: cur.sortOrder, active: cur.active, updatedAt: cur.updatedAt }
    : { code: '', name: '', shortName: '', kind: 'KHOA', parentId: pick?.id ?? all.find((u) => !u.parentId)?.id ?? null, headName: '', phone: '', email: '', note: '', sortOrder: Math.max(0, ...all.map((u) => u.sortOrder)) + 1, active: true };
  const inside = new Set(cur ? [cur.id, ...under(all, cur.id).map((u) => u.id)] : []);
  return (
    <>
      <PageHeader title="Đơn vị" note={data && `${data.length} đơn vị`}><SearchBox className="max-lg:flex-1 lg:w-64" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm đơn vị" placeholder="Tên hoặc mã" />{edit && <Button kind="primary" onClick={() => { setDone(''); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm đơn vị</Button>}</PageHeader>
      {done && <Done>{done}</Done>}
      <Split title={pick?.name ?? ''} note={pick && `${KIND[pick.kind]}, mã ${pick.code}`} onClose={() => setPick(null)} side={pick && (
        <>
          <Part title="Thông tin" action={edit && <Button onClick={() => setOpen('sua')}><Pencil size={15} aria-hidden />Sửa</Button>}><Facts rows={[['Phụ trách', pick.headName || 'Chưa khai báo'], ['Điện thoại', pick.phone], ['Thư điện tử', pick.email], ['Thuộc', all.find((u) => u.id === pick.parentId)?.name], ['Trực thuộc', below.length > 0 && below.map((u) => u.name).join(', ')], ['Ghi chú', pick.note], ['Tình trạng', !pick.active && <Tag tone="gap">Ngừng dùng</Tag>]]} /></Part>
          <Part title={`${pick.people} người`} action={can(me, 'people.view') && <Link to="/quan-tri/nhan-su" search={{ q: '', show: 'working', page: 1, pageSize: 25, unitId: pick.id }} className={buttonClass()}>Xem danh sách</Link>}><p className="text-mo">Đang thuộc đơn vị này, không tính đơn vị trực thuộc.</p></Part>
          {edit && <div className="px-4 py-3"><button type="button" onClick={() => { drop.reset(); setAsk(true); }} className="min-h-9 text-gap hover:underline">Xoá đơn vị</button></div>}
        </>)}>
        {isPending ? <Loading label="Đang tải đơn vị" /> : error ? <Failed error={error} retry={() => void refetch()} /> : <LocalGrid name="don-vi" label="Danh sách đơn vị" rows={rows} defs={COLUMNS} value={(u, k) => k === 'parent' ? names.get(u.parentId ?? 0) ?? '' : cellOf(u, k)} size={200} id={(u) => u.id} openId={pickId ?? undefined} onOpen={(u) => setPick(u.id)} narrowed={!!q.trim()} onWiden={() => setQ('')} empty={<p>Chưa có đơn vị nào.</p>}
          draw={(plain) => ({ name: (u) => <span className={cx('block', (u.depth === 0 || parents.has(u.id)) && 'font-semibold')} style={plain && !q.trim() ? { paddingLeft: `${u.depth * 1.25}rem` } : undefined}>{u.name}</span>, code: (u) => <span className="font-hep">{u.code}</span>, people: (u) => u.people || <span className="text-mo">0</span>, active: (u) => <InUse on={u.active} /> })}
          card={(u) => <span className="flex items-center justify-between gap-3"><span className="min-w-0" style={{ paddingLeft: q.trim() ? 0 : `${u.depth}rem` }}><span className={cx('block', (u.depth === 0 || parents.has(u.id)) && 'font-semibold')}>{u.name}</span><span className="block text-sm text-mo">{[u.code, u.headName].filter(Boolean).join(', ')}</span></span><span className="shrink-0 text-mo">{u.active ? `${u.people} người` : <Tag>Ngừng dùng</Tag>}</span></span>} />}
      </Split>
      {open && <FormSheet key={`${open}${pickId}`} title={cur ? cur.name : 'Thêm đơn vị'} initial={initial} schema={UnitInput} path={cur ? `/units/${cur.id}` : '/units'} method={cur ? 'PUT' : 'POST'} save={cur ? 'Lưu' : 'Thêm đơn vị'} onClose={() => setOpen(null)} onSaved={(r) => { setOpen(null); setDone(r.message); return refresh('units', 'people', 'me'); }}>
        {({ v, set, err }) => (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Tên đơn vị" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <Field label="Mã" value={v.code} error={err.code} onChange={(e) => set({ code: e.target.value })} /><Field label="Tên ngắn" value={v.shortName} error={err.shortName} hint="Dùng trong lịch và bảng công" onChange={(e) => set({ shortName: e.target.value })} />
            <Pick label="Loại" value={v.kind} error={err.kind} onChange={(e) => set({ kind: e.target.value as UnitInput['kind'] })}>{Object.entries(KIND).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Pick>
            <Pick label="Thuộc đơn vị" value={v.parentId ?? ''} error={err.parentId} onChange={(e) => set({ parentId: Number(e.target.value) || null })}><option value="">Không thuộc đơn vị nào</option>{all.filter((u) => !inside.has(u.id)).map((u) => <option key={u.id} value={u.id}>{'\u2003'.repeat(u.depth)}{u.name}</option>)}</Pick>
            <Field label="Người phụ trách" value={v.headName} error={err.headName} onChange={(e) => set({ headName: e.target.value })} /><Field label="Điện thoại" type="tel" value={v.phone} error={err.phone} onChange={(e) => set({ phone: e.target.value })} />
            <Field label="Thư điện tử" value={v.email} error={err.email} onChange={(e) => set({ email: e.target.value })} /><Field label="Thứ tự hiển thị" type="number" min={0} value={v.sortOrder} error={err.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} />
            <div className="sm:col-span-2"><Field label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} /></div>
            <div className="sm:col-span-2"><Check label="Đang dùng" note="Tắt thì không chọn được khi thêm mới, dữ liệu cũ giữ nguyên" checked={v.active} onChange={(e) => set({ active: e.target.checked })} /></div>
          </div>)}
      </FormSheet>}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá ${pick.name}?`} text={<p>Chỉ xoá được khi không còn người và không còn đơn vị trực thuộc. Nếu chỉ muốn thôi dùng, hãy chọn Sửa rồi tắt Đang dùng.</p>} action="Xoá đơn vị" danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
