import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DepartmentInput, type DepartmentItem } from '@qlbs/contracts';
import { FormSheet } from '../components/sheet.tsx';
import { Button, Check, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Pick, Tag, box, cx, table } from '../components/ui.tsx';
import { api, departmentsQuery, meQuery, refresh } from '../lib/api.ts';
import { KIND } from '../lib/labels.ts';
import { can, fold } from '../lib/nav.ts';

/** Xếp theo cây; đơn vị có cấp trên không nằm trong danh sách thì coi như gốc. */
function tree(list: DepartmentItem[]) {
  const ids = new Set(list.map((d) => d.id)), out: { d: DepartmentItem; depth: number }[] = [];
  const walk = (parent: number | null, depth: number) => { for (const d of list) if ((d.parentId && ids.has(d.parentId) && d.parentId !== d.id ? d.parentId : null) === parent) { out.push({ d, depth }); walk(d.id, depth + 1); } };
  walk(null, 0); return out;
}

export function DepartmentsPage() {
  const me = useSuspenseQuery(meQuery).data!, { data, error, isPending, refetch } = useQuery(departmentsQuery);
  const [q, setQ] = useState(''), [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const all = useMemo(() => tree(data ?? []), [data]), rows = all.filter(({ d }) => fold(`${d.code} ${d.name} ${d.shortName}`).includes(fold(q.trim()))), pick = data?.find((d) => d.id === pickId) ?? null;
  const whole = me.dataScope === 'ALL', edit = whole && can(me, 'department.update');
  const drop = useMutation({ mutationFn: () => api(null, `/departments/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('departments'); } });
  const cur = open === 'sua' ? pick : null, root = data?.find((d) => d.parentId === null);
  const initial: DepartmentInput = cur ? { code: cur.code, name: cur.name, shortName: cur.shortName, kind: cur.kind as DepartmentInput['kind'], parentId: cur.parentId, headName: cur.headName, phone: cur.phone, email: cur.email, note: cur.note, reportEnabled: cur.reportEnabled, sortOrder: cur.sortOrder, active: cur.active, updatedAt: cur.updatedAt }
    : { code: '', name: '', shortName: '', kind: 'KHOA', parentId: root?.id ?? null, headName: '', phone: '', email: '', note: '', reportEnabled: true, sortOrder: Math.max(0, ...(data ?? []).map((d) => d.sortOrder)) + 1, active: true };
  return (
    <>
      <PageHeader title="Khoa phòng" note={data && `${data.length} đơn vị`}><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm khoa phòng" placeholder="Tìm theo tên hoặc mã" className={cx(box, 'min-w-0 max-lg:flex-1 lg:w-72')} />{whole && can(me, 'department.create') && <Button kind="primary" onClick={() => { setDone(''); setPick(null); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm đơn vị</Button>}</PageHeader>
      {done && <Done>{done}</Done>}
      <div className="border border-vien bg-mat">
        {isPending ? <Loading label="Đang tải khoa phòng" /> : error ? <Failed error={error} retry={() => void refetch()} /> : !rows.length ? <p className="p-6">Không có đơn vị nào khớp.</p> : (
          <>
            <ul className="lg:hidden">{rows.map(({ d, depth }) => <li key={d.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={pickId === d.id} onClick={() => setPick(pickId === d.id ? null : d.id)} className={cx('flex w-full items-start justify-between gap-3 py-3 pr-3.5 text-left', pickId === d.id && 'bg-chinh-nhat')} style={{ paddingLeft: `${0.875 + depth}rem` }}><span className="min-w-0"><span className="block font-semibold">{d.name}</span><span className="block text-mo">{[d.code, d.headName].filter(Boolean).join(', ')}</span></span>{d.active ? <span className="whitespace-nowrap text-mo">{d.userCount} người</span> : <Tag tone="gap">Ngừng dùng</Tag>}</button></li>)}</ul>
            <div className="overflow-x-auto max-lg:hidden"><table className={table}><thead><tr><th scope="col">Tên đơn vị</th><th scope="col">Mã</th><th scope="col">Loại</th><th scope="col">Phụ trách</th><th scope="col">Điện thoại</th><th scope="col" className="text-right">Số người</th><th scope="col">Trạng thái</th></tr></thead><tbody>{rows.map(({ d, depth }) => (
              <tr key={d.id} onClick={() => setPick(d.id)} className={cx('cursor-pointer', pickId === d.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><td style={{ paddingLeft: `${0.75 + depth * 1.5}rem` }}><button type="button" aria-pressed={pickId === d.id} className="text-left font-semibold">{d.name}</button></td><td>{d.code}</td><td>{KIND[d.kind as keyof typeof KIND] ?? d.kind}</td><td>{d.headName}</td><td>{d.phone}</td><td className="text-right">{d.userCount}</td><td>{d.active ? <Tag tone="tot">Đang dùng</Tag> : <Tag tone="gap">Ngừng dùng</Tag>}</td></tr>))}</tbody></table></div>
          </>)}
      </div>
      {pick && <Dock onClose={() => setPick(null)} title={pick.name} note={`Mã ${pick.code}; ${pick.userCount} người đang dùng phần mềm`}>
        {edit && <Button kind="dock" onClick={() => setOpen('sua')}>Sửa</Button>}
        {can(me, 'user.view') && <Link to="/quan-tri/nguoi-dung" search={{ q: '', status: 'active', page: 1, pageSize: 25, departmentId: pick.id }} className="inline-flex min-h-11 items-center rounded-[5px] border border-white/30 px-3.5 text-white hover:bg-white/15 lg:min-h-9">Xem người trong khoa</Link>}
        {whole && can(me, 'department.delete') && <Button kind="dock" onClick={() => { drop.reset(); setAsk(true); }}>Xoá</Button>}
      </Dock>}
      {open && <FormSheet key={`${open}${pickId}`} title={cur ? cur.name : 'Thêm đơn vị'} initial={initial} schema={DepartmentInput} path={cur ? `/departments/${cur.id}` : '/departments'} method={cur ? 'PUT' : 'POST'} save={cur ? 'Lưu' : 'Thêm đơn vị'} onClose={() => setOpen(null)} onSaved={(r) => { setOpen(null); setDone(r.message); return refresh('departments', 'users', 'me'); }}>
        {({ v, set, err }) => (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Tên đơn vị" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <Field label="Mã" value={v.code} error={err.code} onChange={(e) => set({ code: e.target.value })} /><Field label="Tên ngắn" value={v.shortName} error={err.shortName} onChange={(e) => set({ shortName: e.target.value })} />
            <Pick label="Loại" value={v.kind} error={err.kind} onChange={(e) => set({ kind: e.target.value as DepartmentInput['kind'] })}>{!(v.kind in KIND) && <option value={v.kind}>{v.kind}</option>}{Object.entries(KIND).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Pick>
            <Pick label="Thuộc đơn vị" value={v.parentId ?? ''} error={err.parentId} onChange={(e) => set({ parentId: Number(e.target.value) || null })}><option value="">Không thuộc đơn vị nào</option>{all.filter(({ d }) => !cur || !(d.id === cur.id || (cur.path && d.path.startsWith(cur.path)))).map(({ d, depth }) => <option key={d.id} value={d.id}>{'\u2003'.repeat(depth)}{d.name}</option>)}</Pick>
            <Field label="Người phụ trách" value={v.headName} error={err.headName} onChange={(e) => set({ headName: e.target.value })} /><Field label="Điện thoại" type="tel" value={v.phone} error={err.phone} onChange={(e) => set({ phone: e.target.value })} />
            <Field label="Thư điện tử" value={v.email} error={err.email} onChange={(e) => set({ email: e.target.value })} /><Field label="Thứ tự hiển thị" type="number" min={0} value={v.sortOrder} error={err.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} />
            <div className="sm:col-span-2"><Field label="Ghi chú" value={v.note} error={err.note} onChange={(e) => set({ note: e.target.value })} /></div>
            <Check label="Có nhập báo cáo công tác" checked={v.reportEnabled} onChange={(e) => set({ reportEnabled: e.target.checked })} /><Check label="Đang dùng" note="Tắt thì không chọn được khi thêm mới" checked={v.active} onChange={(e) => set({ active: e.target.checked })} />
          </div>)}
      </FormSheet>}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá ${pick.name}?`} text={<p>Chỉ xoá được khi không còn người và không còn đơn vị trực thuộc. Nếu chỉ muốn thôi dùng, hãy chọn Sửa rồi tắt Đang dùng.</p>} action="Xoá đơn vị" danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
