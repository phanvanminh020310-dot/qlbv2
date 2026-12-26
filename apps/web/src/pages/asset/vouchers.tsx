import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Check as Tick, ChevronDown, FilePlus2, FileText, MoreHorizontal, Pencil, Printer, Send, Trash2, Undo2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useState } from 'react';
import { VoucherQuery, type VoucherDetail, type VoucherKind, type VoucherState } from '@qlbs/contracts';
import { VOUCHERS, VOUCHER_COLUMNS } from '@qlbs/rules';
import { ServerGrid } from '../../components/grid/server.tsx';
import { Facts, Part, Split } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Area, Button, Confirm, Failed, Loading, PageHeader, SearchBox, Segment, Tag, Toast, box, buttonClass, cx, menuBox, menuRow, when } from '../../components/ui.tsx';
import { api, meQuery, refresh } from '../../lib/api.ts';
import { VOUCHER_KINDS, VSTATE, condition, count, optionsQuery, vnd, voucherQuery, vouchersQuery } from '../../lib/asset.ts';
import { dmy } from '../../lib/labels.ts';
import { can } from '../../lib/nav.ts';
import { VoucherMenu } from './parts.tsx';
import { VoucherForm } from './voucher-form.tsx';

const State = ({ s }: { s: VoucherState }) => <Tag tone={VSTATE[s].tone}>{VSTATE[s].label}</Tag>;
const NO_MONEY = VOUCHER_COLUMNS.filter((c) => c.key !== 'amount');
type Ask = 'no' | 'undo' | 'remove' | 'yes';
const ASK: Record<Ask, { title: (c: string) => string; text: string; go: string; why?: string }> = {
  yes: { title: (c) => `Duyệt ${c}?`, text: 'Hồ sơ các tài sản trong chứng từ sẽ đổi ngay theo nội dung này.', go: 'Duyệt' }, no: { title: (c) => `Không duyệt ${c}`, text: 'Người lập nhận thông báo kèm lý do, sửa rồi gửi lại được.', go: 'Trả lại', why: 'Lý do không duyệt' },
  undo: { title: (c) => `Huỷ chứng từ đã duyệt ${c}?`, text: 'Hồ sơ tài sản trở lại như trước khi duyệt. Chỉ huỷ được khi chưa có chứng từ nào sau đó.', go: 'Huỷ chứng từ', why: 'Lý do huỷ' }, remove: { title: (c) => `Xoá ${c}?`, text: 'Chứng từ này chưa được duyệt nên xoá không ảnh hưởng hồ sơ tài sản.', go: 'Xoá' },
};
function VoucherPanel({ id, onEdit, onDone }: { id: number; onEdit: (v: VoucherDetail) => void; onDone: (m: string, gone?: boolean) => void }) {
  const { data: v, error, refetch } = useQuery(voucherQuery(id)), [ask, setAsk] = useState<Ask | null>(null), [why, setWhy] = useState('');
  const act = useMutation({ mutationFn: (a: Ask | 'send') => (a === 'remove' ? api(null, `/vouchers/${id}`, undefined, 'DELETE') : a === 'send' ? api(null, `/vouchers/${id}/send`, {}) : a === 'undo' ? api(null, `/vouchers/${id}/undo`, { reason: why }) : api(null, `/vouchers/${id}/decide`, { ok: a === 'yes', note: a === 'yes' ? '' : why })) as Promise<{ message: string }>, onSuccess: async (r, a) => { setAsk(null); setWhy(''); onDone(r.message, a === 'remove'); await refresh('asset', 'notices'); } });
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!v) return <Loading label="Đang tải chứng từ" />;
  const start = (a: Ask) => { act.reset(); setWhy(''); setAsk(a); }, rule = VOUCHERS[v.kind], t = ask && ASK[ask], print = (as: string) => `/api/vouchers/${id}/print?as=${as}`, menu = v.can.undo || v.can.remove;
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-vien px-4 py-3">
      {v.can.decide && <><Button kind="primary" onClick={() => start('yes')}><Tick size={17} aria-hidden />Duyệt</Button><Button onClick={() => start('no')}><Undo2 size={16} aria-hidden />Không duyệt</Button></>}
      {v.can.send && <Button kind="primary" busy={act.isPending && act.variables === 'send'} onClick={() => act.mutate('send')}><Send size={16} aria-hidden />Gửi duyệt</Button>}{v.can.edit && <Button onClick={() => onEdit(v)}><Pencil size={16} aria-hidden />Sửa</Button>}
      <div className="flex"><a href={print('pdf')} target="_blank" rel="noreferrer" className={buttonClass('plain', 'rounded-r-none')}><Printer size={17} aria-hidden />In</a><DropdownMenu.Root><DropdownMenu.Trigger aria-label="Tuỳ chọn in" className={buttonClass('plain', 'rounded-l-none border-l-0 px-2')}><ChevronDown size={17} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}><DropdownMenu.Item asChild className={menuRow}><a href={print('docx')}><FileText size={17} aria-hidden />Tải bản Word</a></DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>
      {menu && <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'ml-auto px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>{v.can.undo && <DropdownMenu.Item className={cx(menuRow, 'text-gap')} onSelect={() => start('undo')}><Undo2 size={17} aria-hidden />Huỷ chứng từ đã duyệt…</DropdownMenu.Item>}{v.can.remove && <DropdownMenu.Item className={cx(menuRow, 'text-gap')} onSelect={() => start('remove')}><Trash2 size={17} aria-hidden />Xoá…</DropdownMenu.Item>}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
    </div>
    {act.error && !ask && <p role="alert" className="border-b border-vien bg-gap-nhat px-4 py-2.5 text-gap">{act.error.message}</p>}{v.blocked && <p className="border-b border-vien bg-canh-nhat px-4 py-2.5 text-canh">{v.blocked}</p>}{v.state === 'REJECTED' && v.decision && <p className="border-b border-vien bg-gap-nhat px-4 py-2.5 text-gap">{v.decidedBy} không duyệt: {v.decision}</p>}
    <Part title="Nội dung"><Facts rows={[['Trạng thái', <State key="s" s={v.state} />], ['Ngày thực hiện', dmy(v.day)], ['Sổ quản lý', v.book], ['Nơi nhận', [v.toUnit, v.toPlace].filter(Boolean).join(', ')], ['Người nhận', v.toHolder], [rule.supplier ?? 'Nhà cung cấp', v.supplier], ['Căn cứ', v.decisionNo], ['Lý do', v.reason], [rule.amount ?? 'Số tiền', v.amount ? `${vnd(v.amount)} đồng` : ''], ['Ghi chú', v.note], ['Đợt kiểm kê', v.stocktakeId && <Link key="k" to="/tai-san/kiem-ke/$id" params={{ id: String(v.stocktakeId) }} className="text-chinh-chu underline">Xem đợt kiểm kê</Link>]]} /></Part>
    <Part title={`${count(v.lines.length)} tài sản`}><ul>{v.lines.map((l) => <li key={l.assetId} className="border-b border-vien last:border-0"><Link to="/tai-san" search={{ mo: l.assetId } as never} className="block py-2 hover:text-chinh-chu"><span className="flex justify-between gap-3"><span className="min-w-0"><span className="font-medium">{l.name}</span> <span className="font-hep text-mo">{l.code}</span></span>{l.amount > 0 && <span>{vnd(l.amount)}</span>}</span><span className="block text-sm text-mo">{[`Nơi giao: ${[l.fromUnit, l.fromPlace].filter(Boolean).join(', ')}`, l.condition && condition(l.condition), l.note].filter(Boolean).join('. ')}</span></Link></li>)}</ul></Part>
    <Part title="Quá trình"><Facts rows={[['Lập', `${v.createdBy}, ${when(v.createdAt)}`], ['Gửi duyệt', v.sentAt && when(v.sentAt)], [v.state === 'REJECTED' ? 'Trả lại' : v.state === 'CANCELLED' ? 'Huỷ' : 'Duyệt', v.decidedAt && `${v.decidedBy}, ${when(v.decidedAt)}`], ['Ý kiến', v.state !== 'REJECTED' && v.decision]]} /></Part>
    {t && <Confirm open onOpenChange={(x) => { if (!x) setAsk(null); }} title={t.title(v.code)} text={<p>{t.text}</p>} action={t.go} danger={ask === 'undo' || ask === 'remove'} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask!)}>{t.why && <Area label={t.why} value={why} onChange={(e) => setWhy(e.target.value)} />}</Confirm>}
  </>;
}
export function VouchersPage() {
  const search = useSearch({ from: '/khung/tai-san/chung-tu' }), go = useNavigate({ from: '/tai-san/chung-tu' }), me = useSuspenseQuery(meQuery).data!, { mo, ...query } = search, list = useQuery(vouchersQuery(query)), opt = useQuery(optionsQuery), d = list.data;
  const [text, setText] = useState(search.q), [form, setForm] = useState<{ kind: VoucherKind; voucher?: VoucherDetail } | null>(null), [toast, setToast] = useState(''), set = (v: Partial<VoucherQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), open = (id?: number) => void go({ search: { ...query, ...(id ? { mo: id } : {}) }, replace: true });
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  const one = d?.items.find((x) => x.id === mo), SHOW: { id: VoucherState | 'ALL'; label: string }[] = [{ id: 'ALL', label: 'Tất cả' }, { id: 'SENT', label: d?.waiting ? `Chờ duyệt ${d.waiting}` : 'Chờ duyệt' }, { id: 'DRAFT', label: 'Nháp' }, { id: 'DONE', label: 'Đã duyệt' }, { id: 'REJECTED', label: 'Không duyệt' }];
  return <>
    <PageHeader title="Chứng từ tài sản" note={d && `${count(d.total)} chứng từ`}>{can(me, 'asset.edit') && opt.data && <VoucherMenu kind="primary" align="end" list={[]} books={opt.data.books} onPick={(kind) => setForm({ kind })}><FilePlus2 size={17} aria-hidden />Lập chứng từ</VoucherMenu>}</PageHeader>
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap"><SearchBox className="lg:w-72" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm chứng từ" placeholder="Số, lý do, mã tài sản" />
      <Select aria-label="Loại chứng từ" className={cx(box, 'min-w-0', !search.kind && 'max-lg:hidden')} value={search.kind ?? ''} onChange={(e) => set({ kind: (e.target.value || undefined) as VoucherQuery['kind'] })}><option value="">Mọi loại</option>{VOUCHER_KINDS.map((k) => <option key={k} value={k}>{VOUCHERS[k].label}</option>)}</Select>
      <Segment className="col-span-2 max-w-full lg:ml-auto" label="Trạng thái" value={search.state ?? 'ALL'} options={SHOW} onChange={(s) => set({ state: s === 'ALL' ? undefined : s })} /></div>
    <Split title={one ? `${VOUCHERS[one.kind].label} ${one.code}` : 'Chứng từ'} note={one?.toUnit} onClose={() => open()} side={mo ? <VoucherPanel key={mo} id={mo} onEdit={(voucher) => setForm({ kind: voucher.kind, voucher })} onDone={(m, gone) => { if (gone) open(); setToast(m); }} /> : null}>
      <ServerGrid name="chung-tu" label="Danh sách chứng từ" list={list} loading="Đang tải chứng từ" path="/vouchers" query={query} set={set} defs={can(me, 'asset.edit') || can(me, 'asset.approve') || can(me, 'asset.finance') ? VOUCHER_COLUMNS : NO_MONEY} id={(v) => v.id} openId={mo} onOpen={(v) => open(v.id)}
        narrowed={!!(search.q || search.kind || search.state)} onWiden={() => { setText(''); void go({ search: { ...VoucherQuery.parse({}), pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>Chưa có chứng từ nào. Mọi thay đổi khoa, trạng thái của tài sản đều đi qua chứng từ.</p>}
        draw={{ code: (v) => <span className="font-hep whitespace-nowrap">{v.code}</span>, kind: (v) => <span className="font-semibold">{VOUCHERS[v.kind].label}</span>, first: (v) => <span className="line-clamp-2">{v.first}{v.count > 1 && <span className="text-mo"> và {v.count - 1} tài sản khác</span>}</span>, state: (v) => <State s={v.state} /> }}
        card={(v) => <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{VOUCHERS[v.kind].label}{v.toUnit && ` cho ${v.toUnit}`}</span><span className="block truncate text-mo">{v.first}{v.count > 1 && ` và ${v.count - 1} tài sản khác`}</span><span className="block text-sm text-mo"><span className="font-hep">{v.code}</span>, {dmy(v.day)}</span></span><State s={v.state} /></span>} />
    </Split>
    {form && <VoucherForm key={form.voucher?.id ?? form.kind} kind={form.kind} voucher={form.voucher} chosen={form.voucher?.lines.map((l) => ({ id: l.assetId, code: l.code, name: l.name, unit: l.fromUnit, place: l.fromPlace, status: l.status, bookId: form.voucher!.bookId })) ?? []} onClose={() => setForm(null)} onSaved={async (r) => { setForm(null); setToast(r.message); if (r.id) open(r.id); await refresh('asset', 'notices'); }} />}
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
