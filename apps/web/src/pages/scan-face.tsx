import { useSuspenseQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { Camera, CircleCheck, CircleX, QrCode } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceScanOpen, FaceScanResult } from '@qlbs/contracts';
import { Button, Loading, buttonClass } from '../components/ui.tsx';
import { HttpError, api, brandingQuery } from '../lib/api.ts';
import { FAULT, faultOf, grab, inApp, isIos, openCamera, playCamera, stopCamera, type CameraFault } from '../lib/camera.ts';

type View = { at: 'LOAD' } | { at: 'CAMERA' } | { at: 'DONE'; name: string; shift: string } | { at: 'STOP'; title: string; text: string; again?: boolean };
type Cam = 'STARTING' | 'LIVE' | 'TAP' | CameraFault;
const RENEW = 'Quét mã mới trên màn hình phòng khám.';
/** Bác sĩ quét mã trên màn hình phòng khám bằng điện thoại, trang này tự mở camera và tự gửi. Không cần đăng nhập, không phải bấm gì. */
export function ScanFacePage() {
  const { id } = useParams({ from: '/scan/$id' }), { data: b } = useSuspenseQuery(brandingQuery), [view, setView] = useState<View>({ at: 'LOAD' }), [info, setInfo] = useState<FaceScanOpen | null>(null), [cam, setCam] = useState<Cam>('STARTING'), [say, setSay] = useState('Đang mở camera trước'), [copied, setCopied] = useState(false);
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), gone = useRef(false), fault = !['STARTING', 'LIVE', 'TAP'].includes(cam);
  const stop = useCallback(() => { stopCamera(stream.current); stream.current = null; }, []);
  const load = useCallback(async () => {
    try { const x = await api(FaceScanOpen, `/kiosk/scan/${encodeURIComponent(id)}/open`, {}); setInfo(x); setView(x.done ? { at: 'DONE', ...x.done } : { at: 'CAMERA' }); }
    catch (e) { setView(e instanceof HttpError && e.status === 410 ? { at: 'STOP', title: 'Mã QR đã hết hạn', text: RENEW } : { at: 'STOP', title: 'Chưa kết nối được', text: (e as Error).message, again: true }); }
  }, [id]);
  useEffect(() => { document.title = `Nhận phòng khám | ${b.shortName}`; }, [b.shortName]);
  useEffect(() => { gone.current = false; void load(); return () => { gone.current = true; stop(); }; }, [load, stop]);

  const start = useCallback(async () => {
    setCam('STARTING'); setSay('Đang mở camera trước');
    try {
      const old = stream.current?.getVideoTracks().some((t) => t.readyState === 'live') ? stream.current : null; if (!old) stop();
      const s = old ?? await openCamera(); if (gone.current || !video.current) return stopCamera(s); stream.current = s;
      const r = await playCamera(video.current, s); if (gone.current) return; setCam(r); setSay(r === 'LIVE' ? 'Nhìn thẳng vào camera' : 'Chạm vào khung hình để bật camera');
    } catch (e) { if (!gone.current) { setCam(faultOf(e)); setSay('Chưa mở được camera'); } }
  }, [stop]);
  const on = view.at === 'CAMERA'; useEffect(() => { if (on) void start(); }, [on, start]);
  // iPhone dừng hình khi có hộp thoại che trang; quay lại thì phát tiếp.
  useEffect(() => { const f = () => { const v = video.current; if (document.visibilityState === 'visible' && v?.srcObject && v.paused) void v.play().catch(() => setCam('TAP')); }; document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); }; }, []);

  useEffect(() => {
    if (!on || cam !== 'LIVE' || !info) return;
    let live = true, busy = false, black = 0, frames: { image: string; at: number }[] = []; const canvas = document.createElement('canvas'), from = Date.now();
    const timer = setInterval(() => void (async () => {
      const v = video.current; if (!live || busy || !v || Date.now() - from < 600) return; const g = grab(v, canvas); if (!g) return;
      if (g.max < 20) { if (++black >= 15) { live = false; setCam('TAP'); setSay('Khung hình đang đen. Chạm để bật lại camera'); } return; } black = 0;
      if (g.avg < 18) return setSay('Hơi tối, hãy đứng nơi đủ sáng');
      frames = [...frames, { image: g.image, at: Date.now() }].slice(-3); if (frames.length < 3) return;
      busy = true; setSay('Đang kiểm tra, giữ yên một chút'); const f = frames; frames = [];
      const r = await api(FaceScanResult, `/kiosk/scan/${encodeURIComponent(id)}`, { nonce: info.nonce, frames: f.map((x) => x.image), times: f.map((x) => x.at), width: v.videoWidth, height: v.videoHeight }).catch((e: Error): FaceScanResult => ({ state: 'AGAIN', message: e.message, done: null }));
      busy = false; if (!live || gone.current) return; if (r.state === 'AGAIN') return setSay(r.message);
      live = false; stop(); if (r.done) { navigator.vibrate?.([100, 50, 100]); setView({ at: 'DONE', ...r.done }); } else setView(r.state === 'STOP' ? { at: 'STOP', title: 'Không mở được máy', text: r.message } : { at: 'STOP', title: r.message.split('. ')[0]!.replace(/\.$/, ''), text: RENEW });
    })(), 350);
    return () => { live = false; clearInterval(timer); };
  }, [on, cam, info, id, stop]);

  const copy = async () => { try { await navigator.clipboard.writeText(location.href); setCopied(true); } catch { setSay('Hãy sao chép địa chỉ trên thanh trình duyệt'); } };
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <header className="flex items-center gap-3 border-b border-vien bg-mat px-4 py-3"><img src={b.logoUrl} alt="" width={40} height={40} className="size-10" /><div className="min-w-0"><p className="truncate text-sm text-mo">{b.hospitalName}</p><h1 className="truncate text-lg font-semibold">{info ? `Nhận phòng ${info.room}` : 'Nhận phòng khám'}</h1></div></header>
      <main className="flex flex-1 flex-col justify-center gap-4 p-4">
        {view.at === 'LOAD' && <Loading label="Đang mở trang nhận phòng" />}
        {view.at === 'CAMERA' && <>
          {info && <p className="text-center text-mo">{info.roomName}</p>}
          <div className="relative aspect-[3/4] max-h-[62dvh] w-full overflow-hidden rounded-xl bg-black">
            {/* Lật gương ở lớp bọc; đặt thẳng lên video thì vài máy iPhone vẽ ra màu đen. */}
            <div className="absolute inset-0 -scale-x-100"><video ref={video} playsInline muted autoPlay disablePictureInPicture className="size-full object-cover" /></div>
            <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full" aria-hidden><path fillRule="evenodd" fill="rgb(0 0 0 / .45)" d="M0 0H300V400H0ZM55 192a95 133 0 1 0 190 0a95 133 0 1 0 -190 0Z" /><ellipse cx="150" cy="192" rx="95" ry="133" fill="none" stroke="white" strokeWidth="2.5" strokeDasharray={cam === 'LIVE' ? undefined : '8 8'} opacity=".9" /></svg>
            {cam === 'TAP' && <button type="button" onClick={() => void start()} className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 p-6 text-center text-lg font-semibold text-white"><Camera size={40} aria-hidden />Chạm để bật camera</button>}
            {fault && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-6 text-center text-white"><CircleX size={36} aria-hidden /><p className="text-lg font-semibold">Chưa mở được camera</p><p>{FAULT[cam as CameraFault]}</p></div>}
          </div>
          {!fault && <p role="status" className="min-h-12 text-center text-lg font-semibold text-balance">{say}</p>}
          {fault && cam !== 'INSECURE' && <Button kind="primary" className="min-h-12" onClick={() => void start()}>Thử lại</Button>}
          {isIos && (fault || cam === 'TAP') && <div className="flex flex-col gap-2 border-t border-vien pt-3"><p className="text-mo">{inApp ? 'Trang đang mở bên trong ứng dụng khác. Mở bằng Safari thường sẽ được ngay.' : 'Nếu vẫn chưa được, hãy mở trang này bằng Safari.'}</p><div className="flex gap-2">{location.protocol === 'https:' && <a className={buttonClass('plain', 'flex-1')} href={`x-safari-${location.href}`}>Mở bằng Safari</a>}<Button className="flex-1" onClick={() => void copy()}>{copied ? 'Đã sao chép' : 'Sao chép địa chỉ'}</Button></div></div>}
        </>}
        {view.at === 'DONE' && <div role="status" className="flex flex-col items-center gap-3 text-center"><CircleCheck size={72} strokeWidth={1.5} className="text-tot" aria-hidden /><h2 className="text-2xl font-semibold text-tot">Đã nhận phòng</h2><p className="text-xl font-semibold">{view.name}</p><p className="text-mo">{[info?.roomName, view.shift].filter(Boolean).join(', ')}. Máy phòng khám đã mở, bạn có thể đóng trang này.</p></div>}
        {view.at === 'STOP' && <div role="alert" className="flex flex-col items-center gap-3 text-center">{view.again || view.title === 'Không mở được máy' ? <CircleX size={64} strokeWidth={1.5} className="text-gap" aria-hidden /> : <QrCode size={64} strokeWidth={1.5} className="text-canh" aria-hidden />}<h2 className="text-2xl font-semibold text-balance">{view.title}</h2><p className="text-mo text-balance">{view.text}</p>{view.again && <Button kind="primary" className="min-h-12 px-6" onClick={() => { setView({ at: 'LOAD' }); void load(); }}>Thử lại</Button>}</div>}
      </main>
    </div>
  );
}
