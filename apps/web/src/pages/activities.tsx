import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityQuery, type ActivityItem } from '@qlbs/contracts';
import { ACTIVITY_COLUMNS, SIGNIN_COLUMNS } from '@qlbs/rules';
import { ServerGrid } from '../components/grid/server.tsx';
import { Facts, Part, Split } from '../components/side.tsx';
import { Select } from '../components/select.tsx';
import { PageHeader, SearchBox, Segment, Tag, box, cx, when } from '../components/ui.tsx';
import { activitiesQuery } from '../lib/api.ts';
import { ACTIONS, areaName, areasOf, fieldName } from '../lib/labels.ts';

const Detail = ({ i, log }: { i: ActivityItem; log: boolean }) => <>
  <Part title="Việc đã làm"><Facts rows={[['Nội dung', i.summary || i.action], ['Kết quả', !i.ok && <Tag tone="gap">Không thành công</Tag>], ['Phân hệ', log && areaName(i.area)], ['Thao tác', log && (ACTIONS[i.action] ?? i.action)]]} /></Part>
  {i.changes.length > 0 && <Part title={`${i.changes.length} mục thay đổi`}><dl className="flex flex-col gap-3">{i.changes.map((c) => <div key={c.field}><dt className="text-sm text-mo">{fieldName(c.field, i.area)}</dt><dd className="break-words">{c.before && <><del className="text-mo">{c.before}</del> thành </>}<span className="font-medium">{c.after || 'trống'}</span></dd></div>)}</dl></Part>}
  <Part title="Từ đâu"><Facts rows={[['Người làm', i.who || 'Phần mềm tự làm'], ['Lúc', when(i.at)], ['Địa chỉ mạng', i.ip && <span className="font-hep">{i.ip}</span>], ['Thiết bị', i.device]]} /></Part>
</>;
export function ActivitiesPage() {
  const search = useSearch({ from: '/khung/quan-tri/nhat-ky' }), go = useNavigate({ from: '/quan-tri/nhat-ky' }), list = useQuery(activitiesQuery(search)), d = list.data, [text, setText] = useState(search.q), [one, setOne] = useState<ActivityItem | null>(null), log = search.kind === 'thao-tac';
  const set = (v: Partial<ActivityQuery>) => { setOne(null); void go({ search: { ...search, page: 1, ...v }, replace: true }); };
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 300); return () => clearTimeout(t); });
  const defs = useMemo(() => log ? ACTIVITY_COLUMNS.map((c) => c.key === 'area' ? { ...c, labels: areasOf() } : c.key === 'action' ? { ...c, labels: ACTIONS } : c) : SIGNIN_COLUMNS, [log]);
  return (
    <>
      <PageHeader title="Nhật ký" note={d && `${d.total.toLocaleString('vi-VN')} dòng`}><Segment label="Loại nhật ký" value={search.kind} options={[{ id: 'thao-tac', label: 'Thao tác' }, { id: 'dang-nhap', label: 'Đăng nhập' }]} onChange={(kind) => set({ kind, area: '', filter: undefined, order: undefined })} /></PageHeader>
      <div className="grid grid-cols-2 gap-2 lg:flex">
        <SearchBox className="col-span-2 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm trong nhật ký" placeholder={log ? 'Nội dung, người làm' : 'Người đăng nhập, địa chỉ máy'} />
        {log && <Select aria-label="Phân hệ" className={cx(box, 'col-span-2 min-w-0', !search.area && 'max-lg:hidden')} value={search.area} onChange={(e) => set({ area: e.target.value })}><option value="">Mọi phân hệ</option>{d?.areas.map((m) => <option key={m} value={m}>{areaName(m)}</option>)}</Select>}
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">Từ ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.from ?? ''} max={search.to} onChange={(e) => set({ from: e.target.value || undefined })} /></label>
        <label className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch max-lg:gap-1"><span className="text-mo">đến ngày</span><input type="date" className={cx(box, 'min-w-0')} value={search.to ?? ''} min={search.from} onChange={(e) => set({ to: e.target.value || undefined })} /></label>
      </div>
      <Split title={one ? when(one.at) : 'Chi tiết'} note={one?.who || undefined} onClose={() => setOne(null)} side={one ? <Detail i={one} log={log} /> : null}>
        <ServerGrid key={search.kind} name={log ? 'nhat-ky' : 'nhat-ky-dang-nhap'} label="Nhật ký" list={list} loading="Đang tải nhật ký" path="/activities" query={search} set={set} defs={defs} id={(i) => i.id} openId={one?.id} onOpen={setOne} empty={<p>Chưa có dòng nào.</p>}
          narrowed={!!(search.q || search.area || search.from || search.to)} onWiden={() => { setText(''); setOne(null); void go({ search: { ...ActivityQuery.parse({}), kind: search.kind, pageSize: search.pageSize }, replace: true }); }}
          draw={{ who: (i) => i.who ? <span className="font-medium">{i.who}</span> : <span className="text-mo">Phần mềm tự làm</span>, summary: (i) => <span className="line-clamp-2" title={i.summary}>{i.summary || i.action}{log && !i.ok && <span className="ml-2"><Tag tone="gap">Không thành công</Tag></span>}{i.changes.length > 0 && <span className="text-mo"> ({i.changes.length} mục đổi)</span>}</span>, ok: (i) => i.ok ? 'Thành công' : <Tag tone="gap">Không vào được</Tag>, ip: (i) => <span className="font-hep">{i.ip}</span>, device: (i) => <span className="line-clamp-1 text-mo" title={i.device}>{i.device}</span> }}
          card={(i) => <span className="block"><span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{i.who || 'Phần mềm tự làm'}</span><span className="shrink-0 text-sm text-mo">{when(i.at)}</span></span><span className="line-clamp-2">{log && <span className="text-mo">{areaName(i.area)}. </span>}{i.summary || i.action}</span>{!i.ok && <Tag tone="gap">Không thành công</Tag>}</span>} />
      </Split>
    </>
  );
}
