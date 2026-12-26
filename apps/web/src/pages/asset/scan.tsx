import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, CloudOff, MapPin, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CountLine, ScanResult, type ScanInput, type StocktakeDetail, type Tally } from '@qlbs/contracts';
import { CONDITIONS, codeInTag, countResult } from '@qlbs/rules';
import { Sheet } from '../../components/sheet.tsx';
import { Alert, Button, Failed, Loading, Pick, Segment, Tag, cx } from '../../components/ui.tsx';
import { HttpError, api, refresh, unitsQuery } from '../../lib/api.ts';
import { RESULT, condition, count, optionsQuery, takeQuery } from '../../lib/asset.ts';
import { keep, recall } from '../../lib/store.ts';
import { PlaceOptions, UnitOptions } from './parts.tsx';
import { LineSheet } from './take.tsx';

type Scan = ScanInput['scans'][number];
/** `book` là theo nơi ghi trên sổ; `unit` là đang đứng ở một khoa, thấy ở đó thì ghi ở đó. */
interface Here { mode: 'book' | 'unit'; unitId: number | null; placeId: number | null; condition: string }
interface Seen { clientId: string; code: string; at: string; line: CountLine | null; outcome: ScanResult['results'][number]['outcome'] | 'WAITING' | 'FAILED'; text?: string }
const newId = () => `${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('')}`;
const START: Here = { mode: 'book', unitId: null, placeId: null, condition: '' };
/** Hai tiếng khác nhau để người quét không phải nhìn màn hình sau mỗi lần. */
let audio: AudioContext | null = null;
function beep(good: boolean) {
  try { audio ??= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.frequency.value = good ? 1100 : 300; g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + (good ? 0.12 : 0.4)); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.4); } catch { /* Máy không cho phát tiếng thì thôi. */ }
  navigator.vibrate?.(good ? 40 : [120, 60, 120]);
}
export function ScanPage() {
  const id = Number(useParams({ from: '/khung/tai-san/kiem-ke/$id/quet' }).id), { data: t, error, refetch } = useQuery(takeQuery(id)), [cached, setCached] = useState<StocktakeDetail | null>(null);
  useEffect(() => { if (t) void keep(`kk-dot-${id}`, t).catch(() => {}); else if (error) void recall<StocktakeDetail>(`kk-dot-${id}`).then((x) => setCached(x ?? null)).catch(() => {}); }, [t, error, id]);
  const now = t ?? (error instanceof HttpError && error.status === 0 ? cached : null);
  if (now) return now.can.count ? <Scanner key={id} t={now} /> : <div className="khoi p-6"><p>Đợt kiểm kê này không còn mở để quét.</p><Link to="/tai-san/kiem-ke/$id" params={{ id: String(id) }} className="mt-3 inline-block text-chinh-chu underline">Xem kết quả</Link></div>;
  return error ? <Failed error={error} retry={() => void refetch()} /> : <Loading label="Đang mở đợt kiểm kê" />;
}
function Scanner({ t }: { t: StocktakeDetail }) {
  const key = `kk-${t.id}`, opt = useQuery(optionsQuery), units = useQuery(unitsQuery), [queue, setQueue] = useState<Scan[] | null>(null), [pack, setPack] = useState<Map<string, CountLine>>(new Map()), [seen, setSeen] = useState<Seen[]>([]), [tally, setTally] = useState<Tally>(t), [here, setHere] = useState<Here>(START), [where, setWhere] = useState(false), [code, setCode] = useState(''), [offline, setOffline] = useState(false), [fail, setFail] = useState(''), [line, setLine] = useState<CountLine | null>(null);
  const input = useRef<HTMLInputElement>(null), sending = useRef(false), rows = useRef<Scan[]>([]);
  const put = useCallback((next: Scan[]) => { rows.current = next; setQueue(next); keep(`${key}-cho`, next).catch(() => setFail('Trình duyệt không cho lưu tạm trên máy này. Đừng đóng trang khi đang mất mạng.')); }, [key]);
  const index = (l: CountLine[]) => { const m = new Map<string, CountLine>(); for (const x of l) if (x.serial) m.set(x.serial.toLowerCase(), x); for (const x of l) m.set(x.code.toLowerCase(), x); return m; };
  const mark = useCallback((r: ScanResult) => { const by = new Map(r.results.map((x) => [x.clientId, x])); setSeen((l) => l.map((s) => { const x = by.get(s.clientId); return x ? { ...s, line: x.line, outcome: x.outcome } : s; })); setTally(r.tally); setPack((m) => { const n = new Map(m); for (const x of r.results) if (x.line) { n.set(x.line.code.toLowerCase(), x.line); if (x.line.serial) n.set(x.line.serial.toLowerCase(), x.line); } return n; }); for (const x of r.results) if (x.outcome === 'EXTRA' || x.outcome === 'UNKNOWN' || (x.line && x.line.result !== 'MATCH' && x.line.result !== '')) { beep(false); break; } }, []);
  /** Gửi hết hàng chờ. Một mã bị từ chối thì báo riêng mã đó, không giữ cả hàng lại. */
  const flush = useCallback(async () => {
    if (sending.current || !rows.current.length) return; sending.current = true;
    try {
      while (rows.current.length) {
        const part = rows.current.slice(0, 200), send = async (l: Scan[]) => { mark(await api(ScanResult, `/stocktakes/${t.id}/scan`, { scans: l })); const ids = new Set(l.map((x) => x.clientId)); put(rows.current.filter((x) => !ids.has(x.clientId))); };
        try { await send(part); setOffline(false); setFail(''); } catch (e) {
          if (!(e instanceof HttpError) || e.status === 0 || e.status >= 500) { setOffline(true); break; } if (e.status === 401) { setFail('Phiên đăng nhập đã hết. Các mã đã quét vẫn còn trên máy, hãy đăng nhập lại.'); break; }
          for (const one of part) try { await send([one]); } catch (x) { if (!(x instanceof HttpError) || x.status === 0 || x.status >= 500) { setOffline(true); return; } setSeen((l) => l.map((s) => s.clientId === one.clientId ? { ...s, outcome: 'FAILED', text: x.message } : s)); beep(false); put(rows.current.filter((y) => y.clientId !== one.clientId)); }
        }
      }
    } finally { sending.current = false; }
  }, [mark, put, t.id]);
  useEffect(() => { let live = true; void Promise.all([recall<Scan[]>(`${key}-cho`), recall<CountLine[]>(`${key}-ds`), recall<Here>(`${key}-noi`)]).catch(() => [undefined, undefined, undefined] as const).then(([q, p, h]) => { if (!live) return; rows.current = [...(q ?? []), ...rows.current]; setQueue(rows.current); if (h) setHere(h); if (p) setPack(index(p)); void flush(); return api(CountLine.array(), `/stocktakes/${t.id}/pack`).then((l) => { if (live) { setPack(index(l)); void keep(`${key}-ds`, l).catch(() => {}); } }).catch((e: unknown) => { if (live && e instanceof HttpError && e.status === 0) setOffline(true); }); }); return () => { live = false; }; }, [flush, key, t.id]);
  useEffect(() => { const go = () => void flush(), timer = setInterval(go, 6_000); addEventListener('online', go); return () => { clearInterval(timer); removeEventListener('online', go); }; }, [flush]);
  const ready = !!queue; useEffect(() => { if (!where && !line) input.current?.focus(); }, [where, line, ready]);
  useEffect(() => () => void refresh('asset'), []);
  const place = opt.data?.places.find((p) => p.id === here.placeId)?.name, unit = here.unitId ? units.data?.find((u) => u.id === here.unitId)?.name : 'Trong kho', waiting = queue?.length ?? 0, standing = here.mode === 'book' ? 'Theo nơi ghi trên sổ' : [unit, place].filter(Boolean).join(', ');
  const scan = (raw: string) => {
    const c = codeInTag(raw); if (!c) return; const at = new Date().toISOString(), clientId = newId(), got = pack.get(c.toLowerCase()) ?? null, spot = { ...(here.mode === 'unit' ? { unitId: here.unitId, ...(here.placeId ? { placeId: here.placeId } : {}) } : {}), ...(here.condition ? { condition: here.condition as Scan['condition'] } : {}) };
    const guess = got && { ...got, state: 'SEEN' as const, unitId: spot.unitId !== undefined ? spot.unitId : got.bookUnitId, placeId: spot.placeId ?? (spot.unitId !== undefined && spot.unitId !== got.bookUnitId ? null : got.bookPlaceId), condition: spot.condition ?? got.bookCondition };
    const result = guess ? countResult(guess) : '', shown = guess && { ...guess, result, unit: here.mode === 'unit' ? unit ?? '' : got!.bookUnit, place: place ?? '' };
    setSeen((l) => [{ clientId, code: c, at, line: shown, outcome: 'WAITING' as const }, ...l].slice(0, 200)); beep(!!got && result === 'MATCH' || (!got && !t.can.seeBook)); put([...rows.current, { clientId, code: c, at, ...spot }]); setCode(''); void flush();
  };
  const note = (s: Seen) => s.outcome === 'FAILED' ? s.text : s.outcome === 'UNKNOWN' ? 'Mã này chưa có trong sổ. Kiểm tra lại tem.' : !s.line ? s.outcome === 'WAITING' ? 'Chờ gửi, chưa có thông tin trên máy này' : '' : s.outcome === 'EXTRA' ? `Không có trong danh sách của đợt. Ghi nhận ở ${[s.line.unit, s.line.place].filter(Boolean).join(', ')}` : s.line.result === 'MOVED' ? `Sổ ghi ở ${[s.line.bookUnit, s.line.bookPlace].filter(Boolean).join(', ') || 'nơi khác'}` : s.line.result === 'WORN' ? `Sổ ghi ${condition(s.line.bookCondition).toLowerCase()}, thực tế ${condition(s.line.condition).toLowerCase()}` : [s.line.unit || s.line.bookUnit, s.line.place || s.line.bookPlace].filter(Boolean).join(', ');
  const last = seen[0], per = useMemo(() => here.mode === 'unit' && t.can.seeBook ? [...new Set(pack.values())].filter((l) => l.expected && l.bookUnitId === here.unitId) : [], [here.mode, here.unitId, pack, t.can.seeBook]), left = per.filter((l) => l.state === 'WAIT' && !seen.some((s) => s.line?.id === l.id));
  if (!queue) return <Loading label="Đang mở danh sách quét" />;
  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
    <div className="flex items-center gap-2"><Link to="/tai-san/kiem-ke/$id" params={{ id: String(t.id) }} aria-label="Về đợt kiểm kê" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9"><ArrowLeft size={19} aria-hidden /></Link><div className="min-w-0 flex-1"><h1 className="truncate text-lg font-semibold">{t.name}</h1><p className="text-mo">{t.can.seeBook ? `Đã kiểm ${count(tally.checked)} trên ${count(tally.expected)}` : `Đã quét ${count(tally.seen)}`}</p></div></div>
    <button type="button" onClick={() => setWhere(true)} className="flex min-h-13 items-center gap-3 rounded-[0.625rem] border border-vien bg-mat px-3.5 py-2 text-left hover:bg-mat2"><MapPin size={20} className="shrink-0 text-chinh" aria-hidden /><span className="min-w-0 flex-1"><span className="block text-sm text-mo">Đang đứng ở</span><span className="block font-semibold">{standing}{here.condition && <span className="font-normal text-mo">, tình trạng {condition(here.condition).toLowerCase()}</span>}</span></span><span className="text-chinh-chu">Đổi</span></button>
    <form onSubmit={(e) => { e.preventDefault(); scan(code); }}><label htmlFor="ma-quet" className="mb-1.5 block font-medium">Quét tem hoặc gõ mã</label><div className="flex gap-2"><input id="ma-quet" ref={input} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="done" placeholder="Mã tài sản hoặc số máy" className="h-14 min-w-0 flex-1 rounded-md border-2 border-chinh bg-mat px-4 text-lg font-semibold outline-none" /><Button type="submit" kind="primary" className="min-h-14 px-5" disabled={!code.trim()}>Ghi</Button></div></form>
    {(offline || waiting > 0) && <div role="status" className="flex items-center gap-2.5 rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh"><CloudOff size={18} className="shrink-0" aria-hidden /><p className="flex-1">{offline ? 'Đang mất mạng. ' : ''}{waiting ? `${count(waiting)} mã đã lưu trên máy, sẽ tự gửi khi có mạng.` : 'Cứ quét tiếp, có mạng sẽ tự gửi.'}</p>{waiting > 0 && <button type="button" aria-label="Gửi ngay" onClick={() => void flush()} className="grid size-11 place-items-center lg:size-9"><RotateCw size={17} aria-hidden /></button>}</div>}{fail && <Alert>{fail}</Alert>}
    <section aria-live="polite" className="khoi">{last ? <ul>{seen.map((s, i) => { const tone = s.outcome === 'FAILED' || s.outcome === 'UNKNOWN' || s.outcome === 'EXTRA' ? 'gap' : s.line && RESULT[s.line.result].tone; return <li key={s.clientId} className="border-b border-vien last:border-0"><button type="button" disabled={!s.line || s.outcome === 'WAITING'} onClick={() => setLine(s.line)} className={cx('flex w-full items-center gap-3 px-3.5 text-left', i ? 'min-h-13 py-2' : 'min-h-20 py-3', i === 0 && (tone === 'gap' ? 'bg-gap-nhat' : tone === 'canh' ? 'bg-canh-nhat' : tone === 'tot' ? 'bg-tot-nhat' : ''))}><span className="min-w-0 flex-1"><span className={cx('block font-semibold', i === 0 && 'text-lg')}>{s.line?.name ?? s.code}{s.line?.hostname && <span className="font-normal"> {s.line.hostname}</span>}</span><span className="block break-words">{note(s)}</span>{s.line && <span className="block font-hep text-sm text-mo">{s.line.code}</span>}</span>
      {s.outcome === 'WAITING' ? <Tag>Chờ gửi</Tag> : s.outcome === 'FAILED' ? <Tag tone="gap">Không ghi được</Tag> : s.outcome === 'AGAIN' ? <Tag>Đã quét rồi</Tag> : s.line && <Tag tone={RESULT[s.line.result].tone}>{RESULT[s.line.result].label}</Tag>}</button></li>; })}</ul> : <p className="p-5 text-mo">Đưa máy quét vào tem QR, mã tự ghi vào đây. Bấm vào một dòng để ghi tình trạng hoặc sửa chỗ quét nhầm.</p>}</section>
    {per.length > 0 && <details className="khoi"><summary className="min-h-11 content-center px-4 font-semibold">{left.length ? `Còn ${count(left.length)} máy của ${unit} chưa thấy` : `Đã thấy đủ ${count(per.length)} máy của ${unit}`}</summary>{left.length > 0 && <ul className="border-t border-vien">{left.map((l) => <li key={l.id} className="flex justify-between gap-3 border-b border-vien px-4 py-2 last:border-0"><span className="min-w-0"><span className="block">{l.name} <span className="text-mo">{l.hostname}</span></span><span className="block text-sm text-mo">{l.bookPlace}</span></span><span className="font-hep text-mo">{l.code}</span></li>)}</ul>}</details>}
    {where && <Where here={here} units={units.data} places={opt.data?.places} onClose={() => setWhere(false)} onDone={(h) => { setHere(h); setWhere(false); void keep(`${key}-noi`, h).catch(() => {}); }} />}
    {line && <LineSheet t={t} line={line} onClose={() => setLine(null)} onDone={async () => { const at = line.id; setLine(null); const r = await api(null, `/stocktakes/${t.id}/lines?q=${encodeURIComponent(line.code)}&pageSize=10`) as { items: CountLine[] }, one = r.items.find((x) => x.id === at); setSeen((l) => one && one.state === 'SEEN' ? l.map((s) => s.line?.id === at ? { ...s, line: one } : s) : l.filter((s) => s.line?.id !== at)); void refresh('asset'); }} />}
  </div>;
}
function Where({ here, units, places, onClose, onDone }: { here: Here; units: Parameters<typeof UnitOptions>[0]['units']; places: Parameters<typeof PlaceOptions>[0]['places']; onClose: () => void; onDone: (h: Here) => void }) {
  const [v, setV] = useState(here);
  return <Sheet title="Đang đứng ở đâu" open onClose={onClose} foot={<div className="flex justify-end gap-2 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"><Button onClick={onClose}>Đóng</Button><Button kind="primary" onClick={() => onDone(v)}>Quét ở đây</Button></div>}><div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
    <Segment label="Cách ghi nơi thấy" value={v.mode} onChange={(mode) => setV({ ...v, mode })} options={[{ id: 'unit', label: 'Chọn khoa, phòng' }, { id: 'book', label: 'Theo nơi ghi trên sổ' }]} />
    {v.mode === 'book' ? <p className="text-mo">Quét thấy thì coi như máy đang ở đúng khoa ghi trên sổ. Muốn phát hiện máy để sai chỗ, hãy chọn khoa đang đứng.</p> : <><Pick label="Khoa, phòng" value={v.unitId ?? ''} onChange={(e) => setV({ ...v, unitId: Number(e.target.value) || null, placeId: null })}><option value="">Trong kho</option><UnitOptions units={units} /></Pick><Pick label="Vị trí" value={v.placeId ?? ''} onChange={(e) => setV({ ...v, placeId: Number(e.target.value) || null })} hint="Chọn thì mới phát hiện được máy để sai phòng"><option value="">Không kiểm tới từng phòng</option><PlaceOptions places={places} unitId={v.unitId} /></Pick></>}
    <Pick label="Tình trạng ghi cho các máy sắp quét" value={v.condition} onChange={(e) => setV({ ...v, condition: e.target.value })}><option value="">Giữ như sổ</option>{Object.entries(CONDITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Pick>
  </div></Sheet>;
}
