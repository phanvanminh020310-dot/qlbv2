import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AssetInput, NewAssetInput, type AssetDetail, type AssetOptions, type DueInput, type DueKind } from '@qlbs/contracts';
import { CONDITIONS, DUES, plusMonths } from '@qlbs/rules';
import { FormSheet, Sheet, type FormState } from '../../components/sheet.tsx';
import { Area, Failed, Field, Loading, Pick, Segment } from '../../components/ui.tsx';
import { unitsQuery } from '../../lib/api.ts';
import { optionsQuery } from '../../lib/asset.ts';
import { groupBy } from '../../lib/labels.ts';
import { DayField, HolderPick, MoneyField, NumField, PlaceOptions, UnitOptions } from './parts.tsx';

type Form = AssetInput & { copies: number; serials: string[]; unitId: number | null };
const id = (v: string) => Number(v) || null, two = 'grid gap-4 sm:grid-cols-2';
const Head = ({ children }: { children: string }) => <h3 className="border-t border-vien pt-3.5 font-semibold">{children}</h3>;

/** Hạn lấy theo nhóm: nhóm nào phải bảo dưỡng, kiểm định thì có sẵn chu kỳ. */
const duesOf = (g: AssetOptions['groups'][number] | undefined, old: DueInput[]): DueInput[] => {
  const keep = old.filter((d) => d.lastOn || d.dueOn || (d.kind !== 'CARE' && d.kind !== 'CALIBRATE')), add = (kind: DueKind, every: number): DueInput[] => (every && !keep.some((d) => d.kind === kind) ? [{ kind, everyMonths: every, lastOn: null, dueOn: null }] : []);
  return [...keep, ...add('CARE', g?.careMonths ?? 0), ...add('CALIBRATE', g?.calibrateMonths ?? 0)];
};
function Dues({ v, set, err }: FormState<Form>) {
  const get = (kind: DueKind) => v.dues.find((d) => d.kind === kind) ?? { kind, everyMonths: 0, lastOn: null, dueOn: null };
  const put = (kind: DueKind, p: Partial<DueInput>) => { const d = { ...get(kind), ...p }; if ((p.lastOn !== undefined || p.everyMonths !== undefined) && d.lastOn && d.everyMonths > 0) d.dueOn = plusMonths(d.lastOn, d.everyMonths); set({ dues: [...v.dues.filter((x) => x.kind !== kind), ...(d.everyMonths || d.lastOn || d.dueOn ? [d] : [])] }); };
  return <>{(['CARE', 'CALIBRATE'] as const).map((k) => { const d = get(k); return <div key={k} className="grid gap-4 sm:grid-cols-3"><NumField label={`${DUES[k]} mỗi (tháng)`} min={0} max={240} value={d.everyMonths || null} onChange={(n) => put(k, { everyMonths: Number.isNaN(n) ? 0 : n })} /><DayField label="Lần gần nhất" value={d.lastOn} onChange={(lastOn) => put(k, { lastOn })} /><DayField label="Hạn tiếp theo" value={d.dueOn} onChange={(dueOn) => put(k, { dueOn })} /></div>; })}
    <div className={two}><DayField label="Bảo hành đến" value={get('WARRANTY').dueOn} onChange={(dueOn) => put('WARRANTY', { dueOn })} /><DayField label="Bản quyền phần mềm đến" value={get('LICENSE').dueOn} onChange={(dueOn) => put('LICENSE', { dueOn })} /></div>{err.dues && <p className="text-gap">{err.dues}</p>}</>;
}
/** `asset` có `copy` là thêm chiếc mới giống chiếc đang xem. */
export function AssetForm({ asset, copy, bookId, onClose, onSaved }: { asset?: AssetDetail; copy?: boolean; bookId?: number; onClose: () => void; onSaved: (r: { message: string; id?: number; ids?: number[] }) => void | Promise<unknown> }) {
  const opt = useQuery(optionsQuery), units = useQuery(unitsQuery), [many, setMany] = useState<'ONE' | 'SERIALS' | 'COUNT'>('ONE'), edit = asset && !copy ? asset : undefined, title = edit ? `Sửa ${edit.code}` : copy ? 'Thêm chiếc giống vậy' : 'Thêm tài sản';
  if (opt.error || units.error) return <Sheet title={title} open onClose={onClose}><Failed error={(opt.error ?? units.error)!} retry={() => { void opt.refetch(); void units.refetch(); }} /></Sheet>;
  if (!opt.data || !units.data) return <Sheet title={title} open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const o = opt.data, first = bookId ?? o.books[0]?.id ?? 0;
  const blank: Form = { bookId: first, groupId: 0, modelId: null, name: '', hostname: '', modelName: '', serial: '', maker: '', madeIn: '', madeYear: null, specs: '', extra: {}, unitName: 'Cái', quantity: 1, condition: 'GOOD', grade: null, placeId: null, holderId: null, gotOn: null, usedOn: null, fundId: null, supplierId: null, papers: '', cost: 0, wearFrom: null, lifeMonths: 60, rate: 20, openWorn: 0, openYear: 0, note: '', dues: [], copies: 1, serials: [], unitId: null };
  const from = (a: AssetDetail): Form => ({ ...Object.fromEntries(Object.keys(blank).map((k) => [k, a[k as keyof AssetDetail] ?? blank[k as keyof Form]])) as unknown as Form, copies: 1, serials: [], unitId: a.unitId, updatedAt: a.updatedAt });
  const initial = asset ? copy ? { ...from(asset), serial: '', hostname: '', openWorn: 0, openYear: 0, holderId: null, updatedAt: undefined, dues: duesOf(o.groups.find((g) => g.id === asset.groupId), []) } : from(asset) : blank;
  const schema = edit ? AssetInput : NewAssetInput, money = !edit || edit.money;
  return <FormSheet wide title={title} note={edit ? 'Đổi khoa hoặc trạng thái thì lập chứng từ, không sửa ở đây' : undefined} initial={initial} schema={schema} path={edit ? `/assets/${edit.id}` : '/assets'} method={edit ? 'PUT' : 'POST'} save={(v) => edit ? 'Lưu' : many === 'SERIALS' && v.serials.length > 1 ? `Thêm ${v.serials.length} chiếc` : many === 'COUNT' && v.copies > 1 ? `Thêm ${v.copies} chiếc` : 'Thêm tài sản'} onClose={onClose} onSaved={onSaved}>
    {({ v, set, err }) => {
      const book = o.books.find((b) => b.id === v.bookId), groups = o.groups.filter((g) => g.bookId === v.bookId), group = groups.find((g) => g.id === v.groupId), fixed = edit ? edit.unitId : v.unitId;
      const pickGroup = (groupId: number) => { const g = groups.find((x) => x.id === groupId); set({ groupId, modelId: null, ...(g ? { lifeMonths: g.lifeMonths, rate: g.rate, dues: duesOf(g, v.dues), ...(v.name ? {} : { name: g.name }) } : {}) }); };
      return <>
        <div className={two}>
          {!edit && o.books.length > 1 && <Pick label="Sổ quản lý" value={v.bookId} onChange={(e) => set({ bookId: Number(e.target.value), groupId: 0, modelId: null, extra: {} })} error={err.bookId}>{o.books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Pick>}
          <Pick label="Nhóm" value={v.groupId || ''} onChange={(e) => pickGroup(Number(e.target.value))} error={err.groupId}><option value="">Chọn nhóm</option>{groups.map((g) => <option key={g.id} value={g.id}>{'\u2003'.repeat(g.depth)}{g.name}</option>)}</Pick>
          <Field label="Tên tài sản" value={v.name} onChange={(e) => set({ name: e.target.value })} error={err.name} hint="Ghi ngắn gọn, ví dụ Máy tính. Danh sách và bản in tự ghép thêm thông số kỹ thuật" />
          <Pick label="Mẫu máy" value={v.modelId ?? ''} onChange={(e) => { const m = o.models.find((x) => x.id === Number(e.target.value)); set({ modelId: m?.id ?? null, ...(m ? { unitName: m.unitName, ...(v.modelName ? {} : { modelName: m.name }), ...(!v.cost && m.price ? { cost: m.price } : {}) } : {}) }); }} error={err.modelId} hint="Chọn mẫu thì có sẵn đơn vị tính và đơn giá"><option value="">Không theo mẫu</option>{o.models.filter((m) => m.bookId === v.bookId && (!m.groupId || !v.groupId || m.groupId === v.groupId || m.id === v.modelId)).map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</Pick>
          <Field label="Kiểu, model ghi trên máy" value={v.modelName} onChange={(e) => set({ modelName: e.target.value })} error={err.modelName} />
          <Field label="Tên máy trong viện" value={v.hostname} onChange={(e) => set({ hostname: e.target.value })} error={err.hostname} hint="Đổi được bất cứ lúc nào, mã tài sản không đổi" />
          {many === 'ONE' && <Field label="Số máy (serial)" value={v.serial} onChange={(e) => set({ serial: e.target.value })} error={err.serial} />}
        </div>
        {!edit && <div className="flex flex-col gap-3"><div><p className="mb-1.5 font-medium">Số lượng thêm</p><Segment label="Số lượng thêm" value={many} onChange={(m) => { setMany(m); set({ copies: 1, serials: [], ...(m === 'ONE' ? {} : { serial: '' }) }); }} options={[{ id: 'ONE', label: 'Một chiếc' }, { id: 'SERIALS', label: 'Nhiều chiếc, có số máy' }, { id: 'COUNT', label: 'Nhiều chiếc' }]} /></div>
          {many === 'SERIALS' && <Area label="Số máy, mỗi dòng một chiếc" rows={5} value={v.serials.join('\n')} onChange={(e) => set({ serials: e.target.value.split('\n') })} error={err.serials ?? Object.entries(err).find(([k]) => k.startsWith('serials'))?.[1]} hint={`${v.serials.filter((x) => x.trim()).length} chiếc. Có thể quét liên tiếp bằng máy quét.`} />}
          {many === 'COUNT' && <div className="sm:w-1/3"><NumField label="Số chiếc" min={1} max={200} value={v.copies} onChange={(copies) => set({ copies })} error={err.copies} hint="Mỗi chiếc một mã riêng" /></div>}</div>}
        <Head>Nơi dùng</Head>
        <div className={two}>
          {!edit && <Pick label="Giao cho khoa, phòng" value={v.unitId ?? ''} onChange={(e) => set({ unitId: id(e.target.value), placeId: null })} error={err.unitId}><option value="">Chưa giao, để trong kho</option><UnitOptions units={units.data} /></Pick>}
          <Pick label="Vị trí đặt" value={v.placeId ?? ''} onChange={(e) => set({ placeId: id(e.target.value) })} error={err.placeId}><option value="">Chưa rõ</option><PlaceOptions places={o.places} unitId={fixed} keep={v.placeId} /></Pick>
          <HolderPick label="Người giữ" value={v.holderId} name={edit?.holder} unitId={fixed} onChange={(holderId) => set({ holderId })} error={err.holderId} />
          <Pick label="Tình trạng" value={v.condition} onChange={(e) => set({ condition: e.target.value as Form['condition'] })}>{Object.entries(CONDITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Pick>
          <Pick label="Phân cấp chất lượng" value={v.grade ?? ''} onChange={(e) => set({ grade: id(e.target.value) })}><option value="">Chưa phân cấp</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Cấp {n}</option>)}</Pick>
          <DayField label="Ngày đưa vào sử dụng" value={v.usedOn} onChange={(usedOn) => set({ usedOn })} error={err.usedOn} />
        </div>
        <Head>Nguồn gốc và giá trị</Head>
        <div className={two}>
          <DayField label="Ngày nhận" value={v.gotOn} onChange={(gotOn) => set({ gotOn })} error={err.gotOn} />
          <Pick label="Nguồn vốn" value={v.fundId ?? ''} onChange={(e) => set({ fundId: id(e.target.value) })}><option value="">Chưa rõ</option>{o.funds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
          <Pick label="Nhà cung cấp" value={v.supplierId ?? ''} onChange={(e) => set({ supplierId: id(e.target.value) })}><option value="">Chưa rõ</option>{o.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
          <Field label="Số hoá đơn, hợp đồng" value={v.papers} onChange={(e) => set({ papers: e.target.value })} error={err.papers} />
          {money && <><MoneyField label="Nguyên giá một chiếc" value={v.cost} onChange={(cost) => set({ cost })} error={err.cost} disabled={edit?.can.lockCost} hint={edit?.can.lockCost ? 'Đã chốt hao mòn: đổi bằng chứng từ Đánh giá lại hoặc Nâng cấp' : undefined} />
            {group?.nature !== 'TOOL' && <div className="grid grid-cols-2 gap-4"><NumField label="Số tháng sử dụng" min={0} max={1200} value={v.lifeMonths} onChange={(lifeMonths) => set({ lifeMonths, rate: lifeMonths ? Math.round(1_200_000 / lifeMonths) / 1000 : 0 })} error={err.lifeMonths} /><NumField label="Tỉ lệ mỗi năm (%)" min={0} max={100} step="0.001" value={v.rate} onChange={(rate) => set({ rate })} error={err.rate} /></div>}</>}
        </div>
        {money && <details open={v.openWorn > 0}><summary className="min-h-9 content-center font-medium text-chinh-chu">Đã tính hao mòn trên sổ kế toán từ trước</summary><div className="mt-2 grid gap-4 sm:grid-cols-3"><MoneyField label="Hao mòn luỹ kế" value={v.openWorn} onChange={(openWorn) => set({ openWorn })} error={err.openWorn} disabled={edit?.can.lockCost} /><NumField label="Đã tính đến hết năm" min={1950} max={2100} value={v.openYear || null} onChange={(n) => set({ openYear: Number.isNaN(n) ? 0 : n })} error={err.openYear} disabled={edit?.can.lockCost} /><DayField label="Tính hao mòn từ ngày" value={v.wearFrom} onChange={(wearFrom) => set({ wearFrom })} hint="Trống là từ ngày sử dụng" /></div></details>}
        {groupBy(book?.fields ?? [], (f) => f.section || 'Thông tin riêng').map(([name, list]) => <div key={name} className="flex flex-col gap-4"><Head>{name}</Head><div className={two}>{list.map((f) => { const val = v.extra[f.key] ?? '', put = (x: string) => set({ extra: { ...v.extra, [f.key]: x } }); return f.type === 'select' ? <Pick key={f.key} label={f.label} value={val} onChange={(e) => put(e.target.value)} error={err[`extra.${f.key}`]}><option value="">Chưa rõ</option>{[...new Set([...f.options, ...(val ? [val] : [])])].map((x) => <option key={x}>{x}</option>)}</Pick> : <Field key={f.key} label={f.label} type={f.type === 'text' ? 'text' : f.type} value={val} onChange={(e) => put(e.target.value)} error={err[`extra.${f.key}`]} />; })}</div></div>)}
        <Head>Hãng và cấu hình</Head>
        <div className="grid gap-4 sm:grid-cols-3"><Field label="Hãng" value={v.maker} onChange={(e) => set({ maker: e.target.value })} error={err.maker} /><Field label="Nước sản xuất" value={v.madeIn} onChange={(e) => set({ madeIn: e.target.value })} error={err.madeIn} /><NumField label="Năm sản xuất" min={1950} max={2100} value={v.madeYear} onChange={(n) => set({ madeYear: Number.isNaN(n) ? null : n })} error={err.madeYear} /></div>
        <Area label="Cấu hình, thông số" value={v.specs} onChange={(e) => set({ specs: e.target.value })} error={err.specs} />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3"><Field label="Đơn vị tính" value={v.unitName} onChange={(e) => set({ unitName: e.target.value })} error={err.unitName} /><NumField label="Số lượng của một mã" min={1} value={v.quantity} onChange={(quantity) => set({ quantity })} error={err.quantity} hint="Thường là 1" /></div>
        <Head>Hạn cần nhắc</Head><Dues v={v} set={set} err={err} />
        <Area label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} />
      </>;
    }}
  </FormSheet>;
}
