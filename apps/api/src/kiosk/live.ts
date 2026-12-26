/** Phần chỉ sống trong bộ nhớ: mã QR đang hiện và đường báo tin tới máy phòng khám. Máy chủ khởi động lại thì máy phòng khám tự xin mã mới. */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type { FaceScanInput } from '@qlbs/contracts';

export interface Target { id: number; code: string; roomId: number; roomCode: string; roomName: string }
export interface Scan { id: string; target: Target; seconds: number; expires: number; scannedAt: number | null; nonce: string; busy: boolean; fails: number; used: boolean; done: { name: string; shift: string } | null }

/** Mã vừa đổi vẫn mở được trong khoảng này: điện thoại quét xong còn mất vài giây để tải trang. */
const GRACE = 8_000;
export class Scans {
  private readonly byId = new Map<string, Scan>(); private readonly current = new Map<number, string>();
  /** Mã đang hiện của một máy; hết hạn hoặc đã dùng thì cấp mã mới. */
  show(target: Target, seconds: number, now = Date.now()): Scan {
    const old = this.byId.get(this.current.get(target.id) ?? '');
    if (old && !old.used && now < old.expires) return old;
    for (const [id, s] of this.byId) if (s.expires + 60_000 < now) this.byId.delete(id);
    const s: Scan = { id: randomUUID(), target, seconds, expires: now + seconds * 1000, scannedAt: null, nonce: randomBytes(24).toString('base64url'), busy: false, fails: 0, used: false, done: null };
    this.byId.set(s.id, s); this.current.set(target.id, s.id); return s;
  }
  find(id: string) { return this.byId.get(id); }
  /** Mở trang quét. Hạn tính từ lần mở đầu tiên, tải lại trang không được thêm giờ. */
  open(id: string, seconds: number, now = Date.now()): Scan | null {
    const s = this.byId.get(id); if (!s) return null;
    if (s.done) return now < s.expires + 60_000 ? s : null;
    if (s.used || now >= s.expires + (s.scannedAt ? 0 : GRACE)) return null;
    if (!s.scannedAt) { s.scannedAt = now; s.expires = now + seconds * 1000; this.current.set(s.target.id, s.id); }
    return s;
  }
  /** Bỏ mọi mã đang chờ của một phòng, ví dụ khi mở khẩn cấp. */
  drop(roomId: number, terminalId?: number) { for (const s of this.byId.values()) if (s.target.roomId === roomId && (terminalId === undefined || s.target.id === terminalId) && !s.done) s.used = true; }
}

/** Ba khung hình khác nhau, chụp liên tiếp từ camera. Ảnh tĩnh gửi lặp lại cho ra các khung giống hệt nhau. */
export function liveFrames(v: FaceScanInput, nonce: string): string | null {
  const a = Buffer.from(v.nonce), b = Buffer.from(nonce); if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (v.times.length !== v.frames.length || v.times.some((t, i) => i > 0 && t <= v.times[i - 1]!)) return null;
  const span = v.times.at(-1)! - v.times[0]!; if (span < 250 || span > 15_000) return null;
  const seen = new Set<string>();
  for (const f of v.frames) {
    const d = Buffer.from(f.slice(f.indexOf(',') + 1), 'base64');
    if (d.length < 1_024 || d.length > 600 * 1_024 || d[0] !== 0xff || d[1] !== 0xd8 || d.at(-2) !== 0xff || d.at(-1) !== 0xd9) return null;
    seen.add(createHash('sha256').update(d).digest('hex'));
  }
  return seen.size === v.frames.length ? v.frames.at(-1)! : null;
}

/** Đếm trước rồi mới kiểm tra mã, nên bấm dồn dập cũng không vượt được số lần. */
export class Attempts {
  private readonly map = new Map<string, { n: number; until: number }>(); private readonly max: number; private readonly ms: number;
  constructor(max = 5, ms = 600_000) { this.max = max; this.ms = ms; }
  take(...keys: string[]): boolean {
    const now = Date.now(); for (const [k, v] of this.map) if (v.until <= now) this.map.delete(k);
    return keys.map((k) => { const v = this.map.get(k) ?? { n: 0, until: now + this.ms }; v.n++; this.map.set(k, v); return v.n <= this.max; }).every(Boolean);
  }
  clear(...keys: string[]) { for (const k of keys) this.map.delete(k); }
}

/** Đường báo tin một chiều. Máy phòng khám vẫn hỏi lại máy chủ mỗi vài giây, tin này chỉ giúp mở nhanh hơn. */
export class Wire {
  private readonly lines = new Map<number, { target: Target; replies: Set<FastifyReply> }>();
  private readonly beat = setInterval(() => { for (const { replies } of this.lines.values()) for (const r of replies) r.raw.write(':\n\n'); }, 25_000).unref();
  add(target: Target, reply: FastifyReply) {
    const line = this.lines.get(target.id) ?? { target, replies: new Set<FastifyReply>() }; line.target = target; this.lines.set(target.id, line);
    if (line.replies.size >= 3) { const first = line.replies.values().next().value!; line.replies.delete(first); first.raw.end(); }
    reply.hijack(); reply.raw.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    line.replies.add(reply); reply.raw.on('close', () => { line.replies.delete(reply); if (!line.replies.size && this.lines.get(target.id) === line) this.lines.delete(target.id); });
    this.write(reply, target, 'CONNECTED', {});
  }
  private write(r: FastifyReply, t: Target, event: string, data: object) { r.raw.write(`event: ${event}\ndata: ${JSON.stringify({ roomCode: t.roomCode, terminalId: t.code, ...data })}\n\n`); }
  send(terminalId: number, event: string, data: object = {}) { const l = this.lines.get(terminalId); if (l) for (const r of l.replies) this.write(r, l.target, event, data); }
  sendRoom(roomId: number, event: string, data: object = {}) { for (const [id, l] of this.lines) if (l.target.roomId === roomId) this.send(id, event, data); }
  close() { clearInterval(this.beat); for (const l of this.lines.values()) for (const r of l.replies) r.raw.end(); this.lines.clear(); }
}
