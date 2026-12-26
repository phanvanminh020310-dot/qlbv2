import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Copy, History, MoreHorizontal, Pencil, Printer, Trash2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import type { AssetDetail, VoucherKind } from '@qlbs/contracts';
import { DUES, VOUCHERS, today } from '@qlbs/rules';
import { Facts, Part } from '../../components/side.tsx';
import { Button, Confirm, Failed, Loading, Tag, buttonClass, cx, menuBox, menuRow, when } from '../../components/ui.tsx';
import { HttpError, api, refresh } from '../../lib/api.ts';
import { VSTATE, assetQuery, condition, historyQuery, optionsQuery, vnd } from '../../lib/asset.ts';
import { dmy, fieldName, groupBy } from '../../lib/labels.ts';
import { StatusTag, VoucherMenu } from './parts.tsx';

export function AssetPanel({ id, canPrint, onEdit, onCopy, onVoucher, onLabel, onOpen, onDone }: { id: number; canPrint: boolean; onEdit: (a: AssetDetail) => void; onCopy: (a: AssetDetail) => void; onVoucher: (k: VoucherKind, a: AssetDetail) => void; onLabel: (id: number) => void; onOpen: (id: number) => void; onDone: (message: string, gone?: boolean) => void }) {
  const { data: a, error, refetch } = useQuery(assetQuery(id)), opt = useQuery(optionsQuery), [gone, setGone] = useState(false), [log, setLog] = useState(false), [all, setAll] = useState(false);
  const del = useMutation({ mutationFn: (anyway: boolean) => api(null, `/assets/${id}${anyway ? '?anyway=1' : ''}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: async (r) => { setGone(false); onDone(r.message, true); await refresh('asset'); } });
  if (error) return <Failed error={error} retry={() => void refetch()} />; if (!a) return <Loading label="Đang tải hồ sơ" />;
  const warn = del.error instanceof HttpError && 'anyway' in del.error.fields, extra = groupBy(a.fields.filter((f) => a.extra[f.key]), (f) => f.section || 'Thông tin riêng'), known = new Set(a.fields.map((f) => f.key)), loose = Object.entries(a.extra).filter(([k, v]) => v && !known.has(k)), next = all ? a.next : a.next.slice(0, 5);
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b border-vien px-4 py-3">
      {a.can.voucher && opt.data && <VoucherMenu kind="primary" list={[a]} books={opt.data.books} onPick={(k) => onVoucher(k, a)} />}
      {a.can.edit && <Button onClick={() => onEdit(a)}><Pencil size={16} aria-hidden />Sửa</Button>}
      <DropdownMenu.Root><DropdownMenu.Trigger aria-label="Việc khác" className={buttonClass('plain', 'ml-auto px-2.5')}><MoreHorizontal size={18} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
        {canPrint && <DropdownMenu.Item className={menuRow} onSelect={() => onLabel(id)}><Printer size={17} aria-hidden />In tem</DropdownMenu.Item>}{a.can.edit && <DropdownMenu.Item className={menuRow} onSelect={() => onCopy(a)}><Copy size={17} aria-hidden />Thêm chiếc giống vậy</DropdownMenu.Item>}
        <DropdownMenu.Item className={menuRow} onSelect={() => setLog(true)}><History size={17} aria-hidden />Xem nhật ký</DropdownMenu.Item>{a.can.remove && <><DropdownMenu.Separator className="my-1 h-px bg-vien" /><DropdownMenu.Item className={cx(menuRow, 'text-gap')} onSelect={() => { del.reset(); setGone(true); }}><Trash2 size={17} aria-hidden />Xoá hồ sơ nhập nhầm…</DropdownMenu.Item></>}
      </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
    </div>
    {a.counting && <p className="border-b border-vien bg-canh-nhat px-4 py-2.5 text-canh">Đang trong đợt kiểm kê {a.counting}. Mọi thay đổi được đồng bộ sang đợt này.</p>}
    <Part title="Đang ở đâu"><Facts rows={[['Khoa, phòng', a.unit || (a.status === 'STORED' ? 'Trong kho' : 'Chưa giao')], ['Vị trí', a.place], ['Người giữ', a.holder], ['Trạng thái', <StatusTag key="s" s={a.status} all />], ['Tình trạng', condition(a.condition)], ['Phân cấp', a.grade ? `Cấp ${a.grade}` : ''], ['Kiểm kê gần nhất', a.countedAt ? when(a.countedAt) : '']]} /></Part>
    <Part title="Máy"><Facts rows={[['Mã tài sản', <span key="c" className="font-hep font-semibold select-all">{a.code}</span>], ['Sổ', a.book], ['Nhóm', a.group], ['Tên máy', a.hostname], ['Số máy', a.serial && <span key="n" className="select-all">{a.serial}</span>], ['Mẫu máy', a.model], ['Kiểu máy', a.modelName !== a.model ? a.modelName : ''], ['Hãng', [a.maker, a.madeIn, a.madeYear].filter(Boolean).join(', ')], ['Số lượng', a.quantity > 1 ? `${a.quantity} ${a.unitName.toLowerCase()}` : ''], ['Cấu hình', a.specs && <span key="p" className="whitespace-pre-line">{a.specs}</span>], ...loose.map(([k, v]) => [fieldName(k), v] as [string, string])]} /></Part>
    {extra.map(([name, list]) => <Part key={name} title={name}><Facts rows={list.map((f) => [f.label, f.type === 'date' ? dmy(a.extra[f.key]!) : a.extra[f.key]!])} /></Part>)}
    <Part title="Nguồn gốc và giá trị"><Facts rows={[['Ngày nhận', a.gotOn && dmy(a.gotOn)], ['Ngày sử dụng', a.usedOn && dmy(a.usedOn)], ['Nguồn vốn', a.fund], ['Nhà cung cấp', a.supplier], ['Hoá đơn, hợp đồng', a.papers], ...(a.money ? [['Nguyên giá', a.cost ? `${vnd(a.cost)} đồng` : 'Chưa nhập'], ['Hao mòn luỹ kế', a.worn ? `${vnd(a.worn)} đồng, đến hết ${a.wornYear}` : ''], ['Còn lại', a.cost ? <b key="l">{vnd(a.left)} đồng</b> : ''], ['Cách tính', a.wearRule]] as [string, React.ReactNode][] : [])]} />
      {a.money && a.next.length > 0 && <><table className="mt-3 w-full text-sm"><thead className="text-mo"><tr><th className="py-1 text-left font-medium">Dự tính năm</th><th className="py-1 text-right font-medium">Hao mòn</th><th className="py-1 text-right font-medium">Còn lại</th></tr></thead><tbody>{next.map((y) => <tr key={y.year} className="border-t border-vien"><td className="py-1.5">{y.year}</td><td className="py-1.5 text-right">{vnd(y.amount)}</td><td className="py-1.5 text-right">{vnd(y.left)}</td></tr>)}</tbody></table>{a.next.length > 5 && <button type="button" className="min-h-11 text-chinh-chu lg:min-h-9" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : `Xem đủ ${a.next.length} năm`}</button>}</>}
      {a.wear.length > 0 && <p className="mt-2 text-sm text-mo">Đã chốt: {a.wear.map((w) => `${w.year}: ${vnd(w.amount)}`).join('; ')}</p>}</Part>
    {a.dues.length > 0 && <Part title="Hạn cần nhớ"><Facts rows={a.dues.map((d) => [DUES[d.kind], <span key={d.kind}>{d.dueOn ? <>{dmy(d.dueOn)}{d.dueOn < today() && <span className="ml-2"><Tag tone="gap">Quá hạn</Tag></span>}</> : 'Chưa có hạn'}{d.everyMonths > 0 && <span className="block text-sm text-mo">{d.everyMonths} tháng một lần{d.lastOn && `, lần gần nhất ${dmy(d.lastOn)}`}</span>}</span>])} /></Part>}
    {a.siblings.length > 0 && <Part title={`Cùng bộ ${a.hostname}`}><ul>{a.siblings.map((s) => <li key={s.id}><button type="button" onClick={() => onOpen(s.id)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left hover:text-chinh-chu lg:min-h-9"><span className="truncate">{s.name}</span><span className="font-hep text-mo">{s.code}</span></button></li>)}</ul></Part>}
    <Part title="Chứng từ">{a.vouchers.length ? <ul>{a.vouchers.map((v) => <li key={v.id} className="border-b border-vien last:border-0"><Link to="/tai-san/chung-tu" search={{ mo: v.id }} className="flex min-h-11 items-center justify-between gap-3 py-1.5 hover:text-chinh-chu"><span className="min-w-0"><span className="block">{VOUCHERS[v.kind].label} <span className="font-hep text-mo">{v.code}</span></span><span className="block text-sm text-mo">{[dmy(v.day), v.amount ? `${vnd(v.amount)} đồng` : '', v.note].filter(Boolean).join(', ')}</span></span>{v.state !== 'DONE' && <Tag tone={VSTATE[v.state].tone}>{VSTATE[v.state].label}</Tag>}</Link></li>)}</ul> : <p className="text-mo">Chưa có chứng từ nào.</p>}</Part>
    {a.note && <Part title="Ghi chú"><p className="whitespace-pre-line">{a.note}</p></Part>}
    {log && <Trail id={id} />}
    <Confirm open={gone} onOpenChange={setGone} title={`Xoá hồ sơ ${a.code}?`} text={<p>Chỉ dùng khi nhập nhầm. Tài sản không còn dùng thì lập chứng từ Thanh lý hoặc Báo mất để sổ còn vết. Mã này không cấp lại cho máy khác.</p>} action={warn ? 'Vẫn xoá' : 'Xoá hồ sơ'} danger busy={del.isPending} error={del.error?.message} onConfirm={() => del.mutate(warn)} />
  </>;
}
function Trail({ id }: { id: number }) {
  const { data, error, refetch } = useQuery(historyQuery(id));
  return <Part title="Nhật ký">{error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải nhật ký" /> : <ol className="flex flex-col gap-3">{data.map((e) => <li key={e.id}><p className="break-words">{e.summary}</p><p className="text-sm text-mo">{when(e.at)}, {e.who || 'Hệ thống'}</p>{e.changes.length > 0 && <ul className="mt-0.5 text-sm">{e.changes.map((c) => <li key={c.field} className="break-words"><span className="text-mo">{fieldName(c.field)}:</span> {c.before && <><del className="text-mo">{c.before}</del> thành </>}{c.after || 'trống'}</li>)}</ul>}</li>)}</ol>}</Part>;
}
