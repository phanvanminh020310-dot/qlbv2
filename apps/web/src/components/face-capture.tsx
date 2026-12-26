import { useMutation } from '@tanstack/react-query';
import { Camera, ImageUp, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { FAULT, faultOf, grab, openCamera, playCamera, shrink, stopCamera } from '../lib/camera.ts';
import { Sheet } from './sheet.tsx';
import { Alert, Button, buttonClass } from './ui.tsx';

/** Chụp khuôn mặt bằng camera của máy, hoặc chọn ảnh có sẵn khi máy không có camera. */
export function FaceCapture({ id, name, again, onClose, onSaved }: { id: number; name: string; again: boolean; onClose: () => void; onSaved: (r: { message: string }) => void }) {
  const [image, setImage] = useState(''), [note, setNote] = useState(''), [ready, setReady] = useState(false), [turn, setTurn] = useState(0), video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null);
  const save = useMutation({ mutationFn: () => api(null, `/people/${id}/face`, { image }, 'PUT') as Promise<{ message: string }>, onSuccess: onSaved });
  useEffect(() => {
    if (image) return; let off = false, s: MediaStream | null = null; setReady(false); setNote('');
    void (async () => { try { s = await openCamera(); if (off || !video.current) return stopCamera(s); const r = await playCamera(video.current, s); if (!off) { setReady(r === 'LIVE'); if (r === 'TAP') setNote('Camera chưa lên hình. Bấm Bật lại camera.'); } } catch (e) { if (!off) setNote(`${FAULT[faultOf(e)]} Bạn vẫn có thể chọn ảnh có sẵn.`); } })();
    return () => { off = true; stopCamera(s); };
  }, [image, turn]);
  const shoot = () => { const g = video.current && grab(video.current, document.createElement('canvas'), 720); if (!g) return; if (g.avg < 25) return setNote('Hơi tối, hãy đứng nơi đủ sáng.'); save.reset(); setImage(g.image); };
  const choose = async (f?: File) => { if (!f) return; try { save.reset(); setImage(await shrink(f)); } catch { setNote('Không đọc được ảnh này. Hãy chọn ảnh JPEG hoặc PNG.'); } };
  return (
    <Sheet open title={again ? 'Chụp lại khuôn mặt' : 'Chụp khuôn mặt'} note={name} onClose={onClose} foot={<div className="flex justify-end gap-2 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{image
      ? <><Button onClick={() => setImage('')} disabled={save.isPending}><RotateCcw size={16} aria-hidden />Chụp lại</Button><Button kind="primary" busy={save.isPending} onClick={() => save.mutate()}>Lưu khuôn mặt</Button></>
      : <><input ref={file} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} /><Button onClick={() => file.current?.click()}><ImageUp size={16} aria-hidden />Chọn ảnh</Button><Button kind="primary" disabled={!ready} onClick={shoot}><Camera size={16} aria-hidden />Chụp</Button></>}</div>}>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 *:shrink-0 sm:p-5">
      {save.error && <Alert>{save.error.message}</Alert>}
      <div className="relative mx-auto aspect-[3/4] w-full max-w-72 overflow-hidden rounded-md bg-chim">
        {image ? <img src={image} alt={`Ảnh vừa chụp của ${name}`} className="size-full object-cover" /> : <div className="size-full -scale-x-100"><video ref={video} playsInline muted autoPlay className="size-full object-cover" /></div>}
      </div>
      {note && !image && <p role="status" className="text-canh">{note}</p>}{note && !image && !ready && <button type="button" className={buttonClass('plain', 'self-start')} onClick={() => setTurn(turn + 1)}>Bật lại camera</button>}
      <p className="text-mo">Nhìn thẳng, đủ sáng, bỏ khẩu trang và kính râm. Ảnh chỉ có một người. Ảnh được mã hoá trước khi lưu và chỉ dùng để nhận phòng khám.</p>
      </div>
    </Sheet>
  );
}
