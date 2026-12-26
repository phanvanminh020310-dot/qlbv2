/** Camera trước cho trang quét mặt và ô chụp khuôn mặt. Các bước dưới đây theo đúng thứ tự iPhone đòi hỏi, đổi chỗ là khung hình bị đen. */
export type CameraFault = 'DENIED' | 'INSECURE' | 'UNSUPPORTED' | 'MISSING' | 'BUSY' | 'OTHER';
const errName = (e: unknown) => (e && typeof e === 'object' && 'name' in e ? String(e.name) : '');
export function faultOf(e: unknown): CameraFault {
  const n = errName(e);
  if (n === 'NotAllowedError') return 'DENIED'; if (n === 'SecurityError' || !window.isSecureContext) return 'INSECURE'; if (n === 'TypeError' || n === 'NotSupportedError') return 'UNSUPPORTED';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'MISSING'; return n === 'NotReadableError' || n === 'AbortError' ? 'BUSY' : 'OTHER';
}
const ua = navigator.userAgent;
export const isIos = /iPhone|iPad|iPod/i.test(ua);
/** Trang mở bên trong Zalo, Facebook… trên iPhone: nhiều máy không cho dùng camera. */
export const inApp = isIos && /Zalo|FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|TikTok|MicroMessenger/i.test(ua);
export const FAULT: Record<CameraFault, string> = {
  DENIED: inApp ? 'Camera đang bị chặn. Vào Cài đặt của iPhone, chọn Zalo, bật Camera; hoặc mở trang này bằng Safari rồi chọn Cho phép.' : 'Camera đang bị chặn. Hãy cho phép trình duyệt dùng camera rồi thử lại.',
  INSECURE: 'Địa chỉ này chưa có HTTPS nên trình duyệt không cho dùng camera.', UNSUPPORTED: inApp ? 'Hãy mở trang này bằng Safari để dùng camera.' : 'Trình duyệt này không dùng được camera. Hãy mở bằng Chrome hoặc Safari.',
  MISSING: 'Không tìm thấy camera trước.', BUSY: 'Ứng dụng khác đang dùng camera. Đóng ứng dụng đó rồi thử lại.', OTHER: 'Chưa mở được camera. Hãy thử lại.',
};
export const stopCamera = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
export async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: window.isSecureContext ? 'NotSupportedError' : 'SecurityError' });
  let first: unknown;
  for (const video of [{ facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, { facingMode: 'user' }, { facingMode: { exact: 'user' } }]) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video }), t = s.getVideoTracks()[0], side = t?.getSettings().facingMode;
      if (side ? side !== 'environment' : !/back|rear|environment|sau/i.test(t?.label ?? '')) return s;
      stopCamera(s); first ??= Object.assign(new Error(), { name: 'OverconstrainedError' });
    } catch (e) { if (['NotAllowedError', 'SecurityError'].includes(errName(e))) throw e; first ??= e; }
  }
  throw first;
}
/** TAP: trình duyệt đòi người dùng chạm mới chịu phát hình. */
export async function playCamera(v: HTMLVideoElement, s: MediaStream): Promise<'LIVE' | 'TAP'> {
  v.muted = true; v.playsInline = true; v.autoplay = true; for (const k of ['muted', 'playsinline', 'webkit-playsinline', 'autoplay']) v.setAttribute(k, ''); if (v.srcObject !== s) v.srcObject = s;
  try { await v.play(); } catch (e) { if (errName(e) !== 'AbortError') return 'TAP'; }
  for (let i = 0; i < 40; i++) { if (v.readyState >= 2 && v.videoWidth > 0 && !v.paused && v.currentTime > 0) return 'LIVE'; await new Promise((r) => setTimeout(r, 100)); }
  return 'TAP';
}
/** Chụp một khung hình. `max` rất thấp nghĩa là khung đen do lỗi hiển thị, không phải do phòng tối. */
export function grab(v: HTMLVideoElement, c: HTMLCanvasElement, width = 480): { image: string; avg: number; max: number } | null {
  if (v.readyState < 2 || !v.videoWidth) return null; c.width = width; c.height = Math.round((width * v.videoHeight) / v.videoWidth);
  const x = c.getContext('2d', { willReadFrequently: true }); if (!x) return null; x.drawImage(v, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data; let sum = 0, max = 0, n = 0; for (let i = 0; i < d.length; i += 64) { const l = (d[i]! + d[i + 1]! + d[i + 2]!) / 3; sum += l; n++; if (l > max) max = l; }
  return { image: c.toDataURL('image/jpeg', 0.85), avg: sum / n, max };
}
/** Thu ảnh chọn từ máy về cỡ vừa đủ nhận diện, xoay đúng chiều. */
export async function shrink(file: Blob, side = 960): Promise<string> {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, side / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); b.close(); return c.toDataURL('image/jpeg', 0.9);
}
