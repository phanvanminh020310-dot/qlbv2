/** Cửa vào của máy phòng khám và trang quét trên điện thoại. Các đường này không qua đăng nhập, nên chỉ trả về đúng thứ cần hiện.
 *  Hình dạng của /status, /events và /override-pin theo giao thức 2 của chương trình đang cài trên máy phòng khám: đổi là phải cài lại từng máy. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, count, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { FaceScanInput, type FaceScanOpen, type FaceScanResult } from '@qlbs/contracts';
import bcrypt from 'bcryptjs';
import { record } from '../activity/log.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { similarity, unpackVector, type FaceVault } from '../people/vault.ts';
import type { Settings } from '../settings/service.ts';
import { EngineDown, type FaceEngine } from './engine.ts';
import { Attempts, liveFrames, type Scans, type Target, type Wire } from './live.ts';
import { freeDay, onDuty, openFor, signOf, unlocksOf, type OnDuty } from './roster.ts';

const { clinicRooms: r, kioskTerminals: k, kioskUnlocks: u, roomVisits, faces, people, settings } = t;
export const PIN_KEY = 'kiosk.pin', MATCH = 0.5;
const MAX_TERMINALS = 20, MAX_FAKE = 5, MAX_MISS = 8;
const who = (l: OnDuty[]) => [...new Map(l.map((x) => [x.personId, x])).values()];
/** Câu trả lời cho điện thoại: ngắn, không nói lý do kỹ thuật, không nêu tên người khác. Lý do thật nằm trong nhật ký máy chủ. */
const SAY = { expired: 'Mã QR đã hết hạn. Hãy quét mã mới trên màn hình.', look: 'Nhìn thẳng vào camera, giữ mặt trong khung.', wait: 'Đang kiểm tra, giữ yên một chút.', busy: 'Máy chủ đang bận, đang thử lại.', fail: 'Chưa nhận ra bạn. Đứng nơi đủ sáng, bỏ khẩu trang rồi thử lại.', none: 'Bạn không có ca khám tại phòng này vào lúc này.' };
const Where = z.object({ roomCode: z.string().trim().min(1).max(100), terminalId: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,128}$/) });

export function registerGate(app: FastifyInstance, db: Db, conf: Settings, vault: FaceVault, engine: FaceEngine, scans: Scans, wire: Wire) {
  const pins = new Attempts(5), news = new Attempts(30), quiet = { config: { public: true }, logLevel: 'warn' as const };
  app.addHook('preClose', async () => wire.close());

  const roomOf = async (name: string) => { const [x] = await db.select().from(r).where(and(eq(r.active, true), or(sql`lower(${r.code}) = lower(${name})`, sql`lower(${r.name}) = lower(${name})`))).limit(1); return x; };
  /** Máy lạ hỏi lần đầu thì được ghi tên, có giới hạn để không ai đổ rác vào danh sách. */
  const terminalOf = async (req: FastifyRequest, room: typeof r.$inferSelect, code: string) => {
    const nets = (await conf.get<string>('kiosk.networks')).split(/[,;\s]+/).filter(Boolean), ip = req.ip.replace(/^::ffff:/, '');
    if (nets.length && !nets.some((n) => ip.startsWith(n))) throw new AppError(403, 'Máy này không nằm trong mạng phòng khám');
    const agent = (req.headers['user-agent'] ?? '').slice(0, 200), at = and(eq(k.roomId, room.id), eq(k.code, code)), [old] = await db.select().from(k).where(at).limit(1);
    if (old) { if (old.ip !== ip || Date.now() - old.lastSeenAt.getTime() > 60_000) await db.update(k).set({ ip, agent, lastSeenAt: new Date() }).where(eq(k.id, old.id)); return old; }
    if (!news.take(ip)) throw new AppError(429, 'Có quá nhiều máy mới từ địa chỉ này');
    const [{ n }] = await db.select({ n: count() }).from(k).where(eq(k.roomId, room.id)) as [{ n: number }]; if (n >= MAX_TERMINALS) throw new AppError(429, 'Phòng này đã có quá nhiều máy. Hãy xoá máy cũ ở trang Máy phòng khám.');
    await db.insert(k).values({ roomId: room.id, code, ip, agent }).onConflictDoNothing(); return (await db.select().from(k).where(at).limit(1))[0]!;
  };
  const targetOf = (room: typeof r.$inferSelect, x: typeof k.$inferSelect): Target => ({ id: x.id, code: x.code, roomId: room.id, roomCode: room.code, roomName: room.name });
  /** Địa chỉ in trên mã QR phải là chính máy chủ mà máy phòng khám đang gọi, không nhận địa chỉ nơi khác. */
  const baseOf = (req: FastifyRequest, origin?: string) => { const o = origin ? URL.parse(origin) : null; return o && /^https?:$/.test(o.protocol) && o.host === URL.parse(`${o.protocol}//${req.host}`)?.host ? o.origin : `${req.protocol}://${req.host}`; };

  app.get('/api/kiosk/status', quiet, async (req, reply) => {
    const q = parse(z.object({ room: Where.shape.roomCode, terminalId: Where.shape.terminalId, clientOrigin: z.string().max(300).optional() }), req.query), now = Date.now(), room = await roomOf(q.room); reply.header('cache-control', 'no-store');
    const head = { protocolVersion: 2, terminalId: q.terminalId, roomExists: !!room, room: { code: room?.code ?? q.room, name: room?.name ?? q.room }, serverTime: now };
    const open = { ...head, kioskRequired: false, isUnlocked: true, unlocked: true, activeDoctor: null, shiftEndMs: null, currentScheduled: null, currentScheduledStaff: [], qrSession: null };
    if (!room) return open;
    const x = await terminalOf(req, room, q.terminalId), target = targetOf(room, x), duty = await onDuty(db, now, room.id), { open: live, stale } = await unlocksOf(db, duty, now, room.id);
    if (stale.length) await db.update(u).set({ endedAt: new Date(now), endReason: 'Hết ca hoặc đổi người trực' }).where(and(inArray(u.id, stale.map((s) => s.id)), isNull(u.endedAt)));
    if (x.free || !duty.length || freeDay(await conf.get<string>('kiosk.freeDays'), duty)) { scans.drop(room.id, x.id); return open; }
    const staff = who(duty).map((d) => ({ dutyDate: d.day, roomCode: room.code, roomName: room.name, shiftCode: d.shiftCode, shiftName: d.shift, startTime: d.startTime, endTime: d.endTime, fullName: d.name, title: '' })), first = { ...staff[0]!, fullName: staff.map((s) => s.fullName).join(' · ') };
    const mine = openFor(live, room.id, x.id), full = { ...head, kioskRequired: true, currentScheduled: first, currentScheduledStaff: staff };
    if (mine) return { ...full, isUnlocked: true, unlocked: true, activeDoctor: { fullName: mine.openedName, title: '', shiftName: first.shiftName }, shiftEndMs: mine.until.getTime(), qrSession: null };
    const seconds = await conf.get<number>('kiosk.qrSeconds'), buffer = await conf.get<number>('kiosk.scanSeconds'), s = scans.show(target, seconds, now);
    return { ...full, isUnlocked: false, unlocked: false, activeDoctor: null, shiftEndMs: null, qrSession: { sessionId: s.id, qrUrl: `${baseOf(req, q.clientOrigin)}/scan/${s.id}`, scannedAt: s.scannedAt, expiresAt: s.expires, status: s.scannedAt ? 'SCANNED' : 'WAITING', expiresInSeconds: Math.max(0, Math.ceil((s.expires - now) / 1000)), totalExpiresSeconds: s.scannedAt ? buffer : s.seconds, faceVerifyBufferSeconds: buffer } };
  });

  app.get('/api/kiosk/events/:roomCode', quiet, async (req, reply) => {
    const q = parse(Where, { ...(req.params as object), ...(req.query as object) }), room = await roomOf(q.roomCode); if (!room) throw new AppError(404, 'Không tìm thấy phòng');
    wire.add(targetOf(room, await terminalOf(req, room, q.terminalId)), reply);
  });

  /** Ghi việc mở máy. Mỗi máy mỗi lúc chỉ có một lần mở còn hiệu lực. */
  const openTerminal = async (tx: Tx, terminalId: number, v: Omit<typeof u.$inferInsert, 'terminalId'>) => {
    await tx.select({ id: k.id }).from(k).where(eq(k.id, terminalId)).for('update');
    await tx.update(u).set({ endedAt: new Date(), endReason: 'Có lần mở mới' }).where(and(eq(u.terminalId, terminalId), isNull(u.endedAt)));
    await tx.insert(u).values({ ...v, terminalId });
  };
  app.post('/api/kiosk/override-pin', quiet, async (req) => {
    const q = parse(Where.extend({ pin: z.string().trim().min(1).max(128), reason: z.string().trim().max(300).default('') }), req.body), room = await roomOf(q.roomCode); if (!room) throw new AppError(404, 'Không tìm thấy phòng');
    const x = await terminalOf(req, room, q.terminalId), keys = [`ip:${req.ip}`, `may:${x.id}`], label = x.label || x.code;
    if (!pins.take(...keys)) throw new AppError(429, 'Đã nhập sai quá số lần. Hãy chờ 10 phút.');
    const [saved] = await db.select({ v: settings.value }).from(settings).where(eq(settings.key, PIN_KEY)).limit(1);
    if (typeof saved?.v !== 'string' || !(await bcrypt.compare(q.pin, saved.v))) { await record(db, req, { area: 'kiosk', action: 'PIN_WRONG', entity: 'kiosk_terminal', entityId: x.id, unitId: room.unitId, summary: `Nhập sai mã mở máy tại ${room.code}, máy ${label}` }); throw new AppError(401, 'Mã không đúng hoặc chưa được đặt'); }
    const now = Date.now(), duty = await onDuty(db, now, room.id); if (!duty.length) throw new AppError(403, 'Phòng này không có ca đang diễn ra');
    const until = Math.min(...duty.map((d) => d.end));
    await db.transaction(async (tx) => {
      await tx.insert(roomVisits).values(duty.map((d) => ({ personId: d.personId, postId: d.postId, roomId: room.id, roomCode: room.code, shiftCode: d.shiftCode, personName: d.name, arrivedAt: new Date(now), method: 'PIN' as const, device: label.slice(0, 200) })));
      await openTerminal(tx, x.id, { roomId: room.id, method: 'PIN', roster: signOf(duty), openedName: 'Phòng Công nghệ thông tin', reason: q.reason, until: new Date(until) });
      await record(tx, req, { area: 'kiosk', action: 'PIN_OPEN', entity: 'kiosk_terminal', entityId: x.id, unitId: room.unitId, summary: `Mở máy ${label} tại ${room.code} bằng mã của phòng Công nghệ thông tin` });
    });
    pins.clear(...keys); scans.drop(room.id, x.id); wire.send(x.id, 'UNLOCK_EVENT', { type: 'UNLOCK_SUCCESS', shiftEndMs: until });
    return { success: true, message: 'Đã mở máy', shiftEndMs: until, serverTime: now };
  });

  const scanId = (req: FastifyRequest) => { const v = z.uuid().safeParse((req.params as { id?: string }).id); return v.success ? v.data : ''; };
  app.post('/api/kiosk/scan/:id/open', { config: { public: true } }, async (req): Promise<FaceScanOpen> => {
    const seconds = await conf.get<number>('kiosk.scanSeconds'), first = !scans.find(scanId(req))?.scannedAt, s = scans.open(scanId(req), seconds); if (!s) throw new AppError(410, SAY.expired);
    if (first) wire.send(s.target.id, 'SESSION_SCANNED', { sessionId: s.id, scannedAt: s.scannedAt, expiresAt: s.expires, faceVerifyBufferSeconds: seconds });
    return { room: s.target.roomCode, roomName: s.target.roomName, nonce: s.nonce, seconds: Math.max(0, Math.round((s.expires - Date.now()) / 1000)), done: s.done };
  });

  app.post('/api/kiosk/scan/:id', { config: { public: true }, bodyLimit: 5 * 1_048_576 }, async (req): Promise<FaceScanResult> => {
    const s = scans.find(scanId(req)), say = (state: FaceScanResult['state'], message: string): FaceScanResult => ({ state, message, done: null }), note = (m: string) => req.log.warn(`Quét mặt tại ${s?.target.roomCode}: ${m}`);
    if (s?.done) return { state: 'DONE', message: 'Đã nhận phòng', done: s.done };
    if (!s || !s.scannedAt || s.used || Date.now() >= s.expires) return say('RENEW', SAY.expired);
    const v = FaceScanInput.safeParse(req.body), image = v.success ? liveFrames(v.data, s.nonce) : null; if (!image) return say('AGAIN', SAY.look);
    if (s.busy) return say('AGAIN', SAY.wait);
    s.busy = true;
    try {
      const c = await engine.check(image);
      if (!c.ok && c.why === 'NO_FACE') return say('AGAIN', SAY.look);
      const miss = (max: number) => { s.fails++; if (s.fails >= max) { s.used = true; return say('RENEW', 'Chưa nhận ra bạn. Hãy quét mã mới để thử lại.'); } return say('AGAIN', SAY.fail); };
      if (!c.ok) { note(`không phải người thật (${c.detail})`); return miss(MAX_FAKE); }
      let best = { id: 0, name: '', score: -1 };
      for (const f of await db.select({ id: faces.personId, vector: faces.vector, name: people.fullName }).from(faces).innerJoin(people, eq(people.id, faces.personId)).where(and(eq(people.active, true), isNull(people.deletedAt)))) {
        let score = -1; try { score = similarity(c.vector, unpackVector(vault.open(f.vector, f.id, 'vector'))); } catch { note(`không mở được khuôn mặt của người ${f.id}, có thể khoá mã hoá đã đổi`); }
        if (score > best.score) best = { id: f.id, name: f.name, score };
      }
      if (best.score < MATCH) { note(`không khớp ai (${best.score.toFixed(3)})`); return miss(MAX_MISS); }
      const now = Date.now(), duty = (await onDuty(db, now, s.target.roomId)).find((d) => d.personId === best.id);
      if (!duty) { note(`người ${best.id} không có ca lúc này`); return say('STOP', SAY.none); }
      if (s.used) return say('RENEW', SAY.expired);
      const [x] = await db.select().from(k).where(eq(k.id, s.target.id)).limit(1), [room] = await db.select({ unitId: r.unitId }).from(r).where(eq(r.id, s.target.roomId)).limit(1); if (!x || !room) return say('RENEW', SAY.expired);
      await db.transaction(async (tx) => {
        const [visit] = await tx.insert(roomVisits).values({ personId: best.id, postId: duty.postId, roomId: s.target.roomId, roomCode: s.target.roomCode, shiftCode: duty.shiftCode, personName: best.name, arrivedAt: new Date(now), method: 'FACE', score: best.score, device: (x.label || x.code).slice(0, 200) }).returning({ id: roomVisits.id });
        await openTerminal(tx, x.id, { roomId: s.target.roomId, method: 'FACE', postId: duty.postId, personId: best.id, visitId: visit!.id, openedBy: best.id, openedName: best.name, until: new Date(duty.end) });
        await record(tx, req, { area: 'kiosk', action: 'FACE_OPEN', entity: 'room_visit', entityId: visit!.id, unitId: room.unitId, by: { id: best.id, name: best.name }, summary: `${best.name} nhận phòng ${s.target.roomCode}, ${duty.shift.toLowerCase()}` });
      });
      s.done = { name: best.name, shift: duty.shift }; s.used = true; wire.send(x.id, 'UNLOCK_EVENT', { type: 'UNLOCK_SUCCESS', shiftEndMs: duty.end });
      return { state: 'DONE', message: 'Đã nhận phòng', done: s.done };
    } catch (e) { if (!(e instanceof EngineDown)) throw e; req.log.error(e.message); return say('AGAIN', SAY.busy); }
    finally { s.busy = false; }
  });
}
