import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import type { PtttPay } from '@qlbs/contracts';
import { today } from '@qlbs/rules';
import { Area, Button, Confirm, Failed, Loading, PageHeader, SearchBox, Tag, Toast, box, buttonClass, cx, table, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { count } from '../../lib/asset.ts';
import { matches } from '../../lib/nav.ts';
import { payQuery } from '../../lib/pttt.ts';
import { dong } from './parts.tsx';

const mmyy = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`, num = 'text-right tabular-nums whitespace-nowrap', wide = 'khoi overflow-x-auto [contain:inline-size]', Money = ({ n }: { n: number }) => <td className={num}>{n ? count(n) : ''}</td>;
const Small = ({ title, rows, empty, head = 'Khoa' }: { title: string; head?: string; rows: PtttPay['funds']; empty: string }) => <section className="flex min-w-0 flex-col gap-2"><h2 className="text-lg font-semibold">{title}</h2>{!rows.length ? <p className="khoi p-4 text-mo">{empty}</p> : <div className={wide}><table className={table}><thead><tr><th>{head}</th><th className="text-right!">Số tiền</th></tr></thead><tbody>{rows.map((x) => <tr key={x.unit}><td>{x.unit}</td><Money n={x.amount} /></tr>)}<tr className="font-semibold"><td>Cộng</td><Money n={rows.reduce((n, x) => n + x.amount, 0)} /></tr></tbody></table></div>}</section>;

/** Tình trạng của tháng: đã chốt, chốt được, hay còn vướng gì. */
function Status({ d }: { d: PtttPay }) {
  const top = d.log[0], left = [d.waiting > 0 && `${count(d.waiting)} phiếu chờ duyệt`, d.sheetsWaiting.length > 0 && `số liệu chờ duyệt của ${d.sheetsWaiting.join(', ')}`, d.sheetsReturned.length > 0 && `số liệu bị trả lại, chưa nhập lại của ${d.sheetsReturned.join(', ')}`].filter(Boolean);
  return <div className="khoi flex flex-col gap-1.5 p-4">
    {d.closed ? <p><Tag tone="tot">Đã chốt</Tag> {top!.closedBy} chốt lúc {when(top!.closedAt)}. Số tiền không đổi nữa.</p> : <p><Tag tone="canh">Chưa chốt</Tag> {!d.ended ? 'Tháng chưa kết thúc nên chưa chốt được.' : left.length ? `Chưa chốt được, còn ${left.join('; ')}.` : d.cases ? 'Mọi thứ đã duyệt, chốt được.' : 'Chưa có gì được duyệt trong tháng này.'}</p>}
    {!d.closed && !d.ended && left.length > 0 && <p>Còn {left.join('; ')}.</p>}
    {d.drafts > 0 && <p className="text-canh">Có {count(d.drafts)} phiếu nháp trong tháng, không nằm trong bảng chi{d.closed ? '' : '. Chốt tháng rồi thì không hoàn tất được các phiếu này'}.</p>}
    {!d.official && <p className="text-canh">Số tạm tính: bộ tỷ lệ đang dùng là dự thảo, chưa có văn bản chính thức.</p>}
    {d.log.filter((x) => x.openedAt).map((x) => <p key={x.closedAt} className="text-mo">{x.openedBy} mở lại lúc {when(x.openedAt)}: {x.reason}</p>)}
  </div>;
}

export function PtttPayPage() {
  const q = useSearch({ from: '/khung/pttt/bang-chi' }), go = useNavigate({ from: '/pttt/bang-chi' }), month = q.month ?? today().slice(0, 7), { data: d, error, refetch, isPlaceholderData } = useQuery(payQuery(month));
  const [text, setText] = useState(''), [ask, setAsk] = useState<'close' | 'open' | null>(null), [why, setWhy] = useState(''), [toast, setToast] = useState('');
  const act = useMutation({ mutationFn: (a: 'close' | 'open') => api(null, `/pttt/pay/${a}`, a === 'close' ? { month, total: d!.totals.all } : { month, reason: why }) as Promise<{ message: string }>, onSuccess: async (r) => { setAsk(null); setWhy(''); setToast(r.message); await refresh('pttt'); } }), start = (a: 'close' | 'open') => { act.reset(); setWhy(''); setAsk(a); };
  const l = d?.people.filter((x) => !text.trim() || matches(`${x.name} ${x.staffCode} ${x.unit}`, text)) ?? [], sum = (f: (x: PtttPay['people'][number]) => number) => l.reduce((n, x) => n + f(x), 0);
  return <>
    <PageHeader title="Bảng chi" note="Tiền PT/TT toàn viện, chỉ gồm phần đã duyệt">{d?.can.reopen && <Button onClick={() => start('open')}><LockOpen size={17} aria-hidden />Mở lại tháng…</Button>}<a className={buttonClass()} href={`/api/pttt/pay/xlsx?month=${month}`}><Download size={17} aria-hidden />Tải Excel</a>{d?.can.close && <Button kind="primary" disabled={isPlaceholderData} onClick={() => start('close')}><Lock size={17} aria-hidden />Chốt tháng</Button>}</PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><input type="month" aria-label="Tháng" className={cx(box, 'min-w-0')} value={month} onChange={(e) => { if (e.target.value) void go({ search: { month: e.target.value }, replace: true }); }} /><SearchBox className="min-w-0 lg:w-80" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm người" placeholder="Họ tên, mã, khoa" /></div>
    {error && !d ? <Failed error={error} retry={() => void refetch()} /> : !d ? <Loading label="Đang cộng bảng chi" /> : <div className={cx('flex flex-col gap-5', isPlaceholderData && 'pointer-events-none opacity-60')}>
      <Status d={d} />
      <dl className="khoi grid grid-cols-2 gap-x-6 gap-y-3 p-4 lg:grid-cols-4">{([['Tổng phải chi', d.totals.all], ['Cho người có tên', d.totals.named], ['Quỹ khoa', d.totals.funds], ['Chưa ghi tên', d.totals.unnamed]] as const).map(([k, n]) => <div key={k}><dt className="text-mo">{k}</dt><dd className="text-lg font-semibold tabular-nums">{dong(n)}</dd></div>)}</dl>
      <section className="flex flex-col gap-2"><h2 className="text-lg font-semibold">Từng người</h2>{!l.length ? <p className="khoi p-4 text-mo">{d.people.length ? 'Không có ai khớp chữ đang tìm.' : 'Chưa có tiền của ai trong tháng này.'}</p> : <div className={wide}><table className={table}><thead><tr><th>Họ tên</th><th>Mã NV</th><th>Khoa, phòng</th>{['Theo yêu cầu', 'Trọn gói', 'Theo mục', 'Phụ cấp PT/TT', 'Tổng'].map((h) => <th key={h} className="text-right!">{h}</th>)}</tr></thead><tbody>
        {l.map((x, i) => <tr key={i}><td className="min-w-44">{x.name}{!x.known && <span className="block text-sm text-canh">Chưa khớp nhân sự</span>}</td><td className="font-hep">{x.staffCode}</td><td className="min-w-40">{x.unit}</td><Money n={x.request} /><Money n={x.pack} /><Money n={x.other} /><Money n={x.allowance} /><td className={cx(num, 'font-semibold')}>{count(x.total)}</td></tr>)}
        <tr className="font-semibold"><td colSpan={3}>Cộng {count(l.length)} người</td><Money n={sum((x) => x.request)} /><Money n={sum((x) => x.pack)} /><Money n={sum((x) => x.other)} /><Money n={sum((x) => x.allowance)} /><Money n={sum((x) => x.total)} /></tr></tbody></table></div>}</section>
      <div className="grid gap-5 lg:grid-cols-2"><Small title="Quỹ khoa" rows={d.funds} empty="Không có khoản vào quỹ khoa." /><Small title="Chưa ghi tên người nhận" rows={d.unnamed} empty="Mọi khoản đều đã ghi tên." />
        <section className="flex min-w-0 flex-col gap-2"><h2 className="text-lg font-semibold">Quỹ bệnh viện</h2><div className={wide}><table className={table}><tbody>{([['Phần được chia', d.hospital.income], ['Chi phụ cấp PT/TT', -d.hospital.allowance]] as const).map(([k, n]) => <tr key={k}><td>{k}</td><td className={num}>{count(n)}</td></tr>)}<tr className="font-semibold"><td>Còn lại</td><td className={cx(num, d.hospital.left < 0 && 'text-gap')}>{count(d.hospital.left)}</td></tr></tbody></table></div></section>
        <Small title="Các ban, phòng" head="Nơi nhận" rows={d.outer.map((x) => ({ unit: x.name, amount: x.amount }))} empty="Không có phần của ban, phòng." /></div></div>}
    {d && <Confirm open={ask === 'close'} onOpenChange={(v) => { if (!v) setAsk(null); }} title={`Chốt tháng ${mmyy(month)}?`} text={<><p>Tổng phải chi {dong(d.totals.all)}. Chốt rồi thì số tiền giữ nguyên dù sau này đổi giá hay tỷ lệ, các khoa không thêm, sửa được phiếu và số liệu của tháng này.</p>{d.drafts > 0 && <p className="text-canh">Còn {count(d.drafts)} phiếu nháp không được tính.</p>}</>} action="Chốt tháng" busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate('close')} />}
    <Confirm open={ask === 'open'} onOpenChange={(v) => { if (!v) setAsk(null); }} title={`Mở lại tháng ${mmyy(month)}?`} text={<p>Phiếu và số liệu về bước đã duyệt, trả lại cho khoa sửa được. Số liệu nhập từ Excel sẽ tính lại theo tỷ lệ hiện tại nên tổng tiền có thể khác. Lý do được lưu lại.</p>} action="Mở lại tháng" busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate('open')}><Area label="Lý do" value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} /></Confirm>
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
