import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { monday, today } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { Attempts } from '../src/kiosk/live.ts';
import { freeDay, type OnDuty } from '../src/kiosk/roster.ts';
import { setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, dv: Server, admin: Jar, head: Jar, down = false;
/** Khuôn mặt giả: ký tự ngay sau đầu tệp nói người nào; F là ảnh giả mạo, N là không thấy mặt. */
const frame = (who: string) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(who), randomBytes(2_000), Buffer.from([0xff, 0xd9])]).toString('base64')}`;
const vec = (n: number) => Array.from({ length: 512 }, (_, i) => (i === n ? 1 : 0.001));
beforeAll(async () => {
  dv = createServer((req, res) => {
    let b = ''; req.on('data', (d: Buffer) => { b += d.toString(); }).on('end', () => {
      const out = (code: number, v: object) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
      if (req.url === '/health') return out(200, {}); if (down || req.headers['x-ai-service-key'] !== 'khoa-thu') return out(401, {});
      const who = Buffer.from((JSON.parse(b) as { image_base64: string }).image_base64.split(',')[1]!, 'base64').toString('latin1', 2, 3);
      if (who === 'N') return req.url!.includes('extract-embedding') ? out(400, { detail: 'x' }) : out(200, { success: false, is_live: false, spoof_type: 'NO_FACE' });
      if (who === 'F') return out(200, { success: false, is_live: false, spoof_type: 'SCREEN_REPLAY', reason: 'màn hình' });
      return out(200, { success: true, is_live: true, embedding: vec(Number(who)) });
    });
  });
  await new Promise<void>((ok) => dv.listen(0, '127.0.0.1', ok));
  s = await setup({}, { engineUrl: `http://127.0.0.1:${(dv.address() as AddressInfo).port}`, engineKey: 'khoa-thu' });
  admin = (await s.login('quantri')).cookie; head = (await s.login('truongkhoa')).cookie;
  await s.call(admin, 'PUT', '/settings', { values: { 'kiosk.freeDays': 'NONE' } });
  await s.db.insert(t.clinicRooms).values([{ id: 1, code: 'P1', name: 'Phòng khám 1', unitId: 1 }, { id: 2, code: 'P2', name: 'Phòng khám 2' }, { id: 3, code: 'P3', name: 'Phòng khám 3' }]);
  await s.db.insert(t.dutyShifts).values({ id: 1, code: 'CN', name: 'Cả ngày', startTime: '00:00', endTime: '00:00', span: 'WHOLE' });
  await s.db.insert(t.dutyWeeks).values({ id: 1, startDay: monday(today()), state: 'OPEN', lockAt: new Date() });
  await s.db.insert(t.dutyPosts).values([{ id: 1, weekId: 1, day: today(), roomId: 1, shiftId: 1 }, { id: 2, weekId: 1, day: today(), roomId: 2, shiftId: 1 }]);
  await s.db.insert(t.dutyAssignments).values([{ postId: 1, personId: 2 }, { postId: 2, personId: 3 }]);
});
afterAll(async () => { await s.close(); dv.close(); });

const status = async (room: string, terminalId = 'may-1', more = '') => (await s.call({}, 'GET', `/kiosk/status?room=${room}&terminalId=${terminalId}${more}`)).body;
const open = (id: string) => s.call({}, 'POST', `/kiosk/scan/${id}/open`, {});
const send = async (id: string, nonce: string, who: string, over: object = {}) => (await s.call({}, 'POST', `/kiosk/scan/${id}`, { nonce, frames: [frame(who), frame(who), frame(who)], times: [0, 400, 800], width: 640, height: 480, ...over })).body;
const start = async (room: string, terminalId = 'may-1') => { const id = (await status(room, terminalId)).qrSession.sessionId as string, o = await open(id); expect(o.code).toBe(200); return { id, nonce: o.body.nonce as string }; };

test('chụp khuôn mặt: có quyền mới chụp được, ảnh không rõ thì báo, trùng người khác thì không nhận', async () => {
  for (const n of [2, 3]) expect((await s.call(admin, 'PUT', `/people/${n}/face`, { image: frame(String(n)) })).code).toBe(200);
  expect((await s.call(head, 'PUT', '/people/3/face', { image: frame('3') })).code).toBe(403);
  expect((await s.call(admin, 'PUT', '/people/5/face', { image: frame('N') })).code).toBe(400);
  const same = await s.call(admin, 'PUT', '/people/5/face', { image: frame('2') }); expect(same.code).toBe(409); expect(same.body.message).toContain('Đỗ Lan Anh');
  const [f] = await s.db.select().from(t.faces).where(eq(t.faces.personId, 2)); expect(f!.photo.toString('latin1')).not.toContain('\xff\xd8'); expect((await s.call(admin, 'GET', '/people/2/face')).raw.subarray(0, 2).toString('hex')).toBe('ffd8');
  down = true; expect((await s.call(admin, 'PUT', '/people/5/face', { image: frame('5') })).code).toBe(503); down = false;
});
test('màn hình phòng khám nhận đúng dạng chương trình cũ đang đọc', async () => {
  const x = await status('p1', 'may-1', '&clientOrigin=http://localhost:80');
  expect(x).toMatchObject({ protocolVersion: 2, terminalId: 'may-1', roomExists: true, room: { code: 'P1' }, kioskRequired: true, isUnlocked: false, currentScheduled: { fullName: 'Đỗ Lan Anh', shiftName: 'Cả ngày', startTime: '00:00', title: '' } });
  expect(x.qrSession).toMatchObject({ status: 'WAITING', totalExpiresSeconds: 30, faceVerifyBufferSeconds: 30, scannedAt: null }); expect(x.qrSession.expiresAt).toBeGreaterThan(x.serverTime);
  expect(x.qrSession.qrUrl).toBe(`http://localhost/scan/${x.qrSession.sessionId}`); expect((await status('P1')).qrSession.sessionId).toBe(x.qrSession.sessionId);
  expect((await status('P1', 'may-1', '&clientOrigin=https://noi-khac.example')).qrSession.qrUrl).not.toContain('noi-khac');
  expect(JSON.stringify(x)).not.toContain('truongkhoa');
  expect(await status('P3')).toMatchObject({ kioskRequired: false, isUnlocked: true, qrSession: null }); expect(await status('khong-co')).toMatchObject({ roomExists: false, kioskRequired: false });
  expect((await s.call({}, 'GET', '/kiosk/status?room=P1&terminalId=a/b')).code).toBe(400);
});
test('nhận phòng bằng khuôn mặt: đúng người, đúng phòng thì mở đúng một máy tới hết ca', async () => {
  const a = await start('P1');
  expect((await status('P1')).qrSession).toMatchObject({ sessionId: a.id, status: 'SCANNED' });
  expect((await send(a.id, 'sai-ma', '2')).state).toBe('AGAIN');
  const one = frame('2'); expect((await send(a.id, a.nonce, '2', { frames: [one, one, one] })).state).toBe('AGAIN');
  expect((await send(a.id, a.nonce, '2', { times: [0, 10, 20] })).state).toBe('AGAIN'); expect((await send(a.id, a.nonce, 'N')).state).toBe('AGAIN');
  down = true; expect((await send(a.id, a.nonce, '2')).message).toContain('bận'); down = false;
  expect(await s.count('room_visits')).toBe(0);
  expect(await send(a.id, a.nonce, '2')).toEqual({ state: 'DONE', message: 'Đã nhận phòng', done: { name: 'Đỗ Lan Anh', shift: 'Cả ngày' } });
  expect((await send(a.id, a.nonce, '2')).state).toBe('DONE'); expect(await s.count('room_visits')).toBe(1);
  const x = await status('P1'); expect(x).toMatchObject({ isUnlocked: true, kioskRequired: true, qrSession: null, activeDoctor: { fullName: 'Đỗ Lan Anh' } }); expect(x.shiftEndMs).toBeGreaterThan(Date.now());
  expect((await status('P1', 'may-2')).isUnlocked).toBe(false);
  const [log] = await s.db.select().from(t.activities).where(eq(t.activities.action, 'FACE_OPEN')); expect(log).toMatchObject({ actorId: 2, actorName: 'Đỗ Lan Anh', area: 'kiosk' });
  expect((await s.call(admin, 'GET', '/duty/live')).body[0].people[0]).toMatchObject({ name: 'Đỗ Lan Anh', byPin: false, arrivedAt: expect.any(String) });
});
test('không phải ca của mình, ảnh giả, mã đã hỏng thì không mở', async () => {
  const a = await start('P1', 'may-2'); expect(await send(a.id, a.nonce, '3')).toMatchObject({ state: 'STOP', done: null });
  for (let i = 0; i < 4; i++) expect((await send(a.id, a.nonce, 'F')).state).toBe('AGAIN'); expect((await send(a.id, a.nonce, 'F')).state).toBe('RENEW');
  expect((await send(a.id, a.nonce, '2')).state).toBe('RENEW'); expect((await open(a.id)).code).toBe(410); expect((await open('khong-phai-ma')).code).toBe(410);
  const b = await start('P1', 'may-2'); expect(b.id).not.toBe(a.id); expect((await send(b.id, b.nonce, '7')).state).toBe('AGAIN');
  expect((await status('P1', 'may-2')).isUnlocked).toBe(false);
});
test('đổi người trực hoặc lịch chưa công bố thì máy đổi theo ngay', async () => {
  await s.db.update(t.dutyAssignments).set({ personId: 5 }).where(eq(t.dutyAssignments.postId, 1));
  expect(await status('P1')).toMatchObject({ isUnlocked: false, currentScheduled: { fullName: 'Hồ Văn Sơn' } });
  await s.db.update(t.dutyAssignments).set({ personId: 2 }).where(eq(t.dutyAssignments.postId, 1)); expect((await status('P1')).isUnlocked).toBe(false);
  // Máy theo đúng lịch khám: bảng công chấm ốm chỉ nhắc người xếp lịch, bác sĩ có tên vẫn quét được.
  const [o] = await s.db.insert(t.timeCodes).values({ code: 'O', name: 'Ốm', away: 'SICK' }).returning(); await s.db.insert(t.timeMarks).values({ personId: 2, day: today(), codeId: o!.id, unitId: 1 }); expect(await status('P1')).toMatchObject({ kioskRequired: true, isUnlocked: false }); await s.db.delete(t.timeMarks);
  await s.db.update(t.dutyWeeks).set({ state: 'DRAFT' }); expect((await status('P1')).kioskRequired).toBe(false); await s.db.update(t.dutyWeeks).set({ state: 'OPEN' }); expect((await status('P1')).kioskRequired).toBe(true);
});
test('mã mở máy: lưu dạng băm, sai quá 5 lần thì khoá, đúng thì mở và ghi lại', async () => {
  const pin = (terminalId: string, v: string) => s.call({}, 'POST', '/kiosk/override-pin', { roomCode: 'P2', terminalId, pin: v });
  expect((await pin('may-9', '739154')).code).toBe(401);
  expect((await s.call(head, 'PUT', '/kiosk/pin', { pin: '739154' })).code).toBe(403); for (const bad of ['123456', '111111', '12a']) expect((await s.call(admin, 'PUT', '/kiosk/pin', { pin: bad })).code).toBe(400);
  expect((await s.call(admin, 'PUT', '/kiosk/pin', { pin: '739154' })).code).toBe(200); expect(JSON.stringify(await s.db.select().from(t.settings))).not.toContain('739154'); expect(JSON.stringify((await s.call(admin, 'GET', '/settings')).body)).not.toContain('kiosk.pin"');
  expect((await pin('may-9', '739154')).body).toMatchObject({ success: true }); expect(await status('P2', 'may-9')).toMatchObject({ isUnlocked: true }); expect((await status('P2', 'may-8')).isUnlocked).toBe(false);
  for (let i = 0; i < 5; i++) expect((await pin('may-8', '000000')).code).toBe(401); expect((await pin('may-8', '739154')).code).toBe(429);
  const a = new Attempts(2, 1_000); expect([a.take('x'), a.take('x'), a.take('x'), a.take('y')]).toEqual([true, true, false, true]);
});
test('mở khẩn cấp cả viện rồi dừng; bác sĩ đã nhận phòng không phải quét lại', async () => {
  const a = await start('P1'); expect((await send(a.id, a.nonce, '2')).state).toBe('DONE');
  expect((await s.call(head, 'POST', '/kiosk/release', { reason: 'x' })).code).toBe(403); expect((await s.call(admin, 'POST', '/kiosk/release', { reason: ' ' })).code).toBe(400);
  expect((await s.call(admin, 'POST', '/kiosk/release', { roomIds: [3], reason: 'Mất mạng' })).code).toBe(409);
  expect((await s.call(admin, 'POST', '/kiosk/release', { reason: 'Mất mạng' })).body.message).toContain('2 phòng'); expect((await status('P1', 'may-moi')).isUnlocked).toBe(true); expect((await status('P2', 'may-8')).isUnlocked).toBe(true);
  const b = (await s.call(admin, 'GET', '/kiosk/board')).body; expect(b).toMatchObject({ engine: true, pinSet: true, canPin: true }); expect(b.rooms[0]).toMatchObject({ code: 'P1', release: { reason: 'Mất mạng' }, people: [{ name: 'Đỗ Lan Anh', hasFace: true, byPin: false }] }); expect(b.rooms[0].terminals.length).toBe(3); expect(b.rooms[2].shift).toBeNull();
  expect((await s.call(admin, 'POST', '/kiosk/release/stop', {})).body.message).toContain('2 phòng'); expect((await status('P1')).isUnlocked).toBe(true); expect((await status('P1', 'may-moi')).isUnlocked).toBe(false);
});
test('quản lý máy: đặt tên, miễn quét, xoá; người khác vừa sửa thì báo', async () => {
  const y = async () => (await s.call(admin, 'GET', '/kiosk/board')).body.rooms[0].terminals.find((x: { code: string }) => x.code === 'may-2'), x = await y();
  expect((await s.call(admin, 'PUT', `/kiosk/terminals/${x.id}`, { label: 'Bàn khám 1', free: true, updatedAt: x.updatedAt })).code).toBe(200); expect((await status('P1', 'may-2'))).toMatchObject({ kioskRequired: false, qrSession: null });
  expect((await s.call(admin, 'PUT', `/kiosk/terminals/${x.id}`, { label: 'Khác', free: false, updatedAt: x.updatedAt })).code).toBe(409); expect((await y()).label).toBe('Bàn khám 1');
  expect((await s.call(admin, 'DELETE', `/kiosk/terminals/${x.id}`)).code).toBe(200); expect(await y()).toBeUndefined();
});
test('chỉ mạng phòng khám mới xin được mã khi đã khai mạng', async () => {
  await s.call(admin, 'PUT', '/settings', { values: { 'kiosk.networks': '172.16., 10.' } }); expect((await s.call({}, 'GET', '/kiosk/status?room=P1&terminalId=may-1')).code).toBe(403);
  await s.call(admin, 'PUT', '/settings', { values: { 'kiosk.networks': '172.16., 127.0.' } }); expect((await s.call({}, 'GET', '/kiosk/status?room=P1&terminalId=may-1')).code).toBe(200);
});
test('lượt nhận phòng: lọc, đếm, tải Excel', async () => {
  const p = (await s.call(admin, 'GET', '/kiosk/visits')).body; expect(p).toMatchObject({ total: 3, byFace: 2, people: 2 }); expect(p.rows[0]).toMatchObject({ room: 'P1', shift: 'Cả ngày', method: 'FACE' });
  expect((await s.call(admin, 'GET', '/kiosk/visits?q=lan anh')).body.total).toBe(2); expect((await s.call(admin, 'GET', '/kiosk/visits?roomId=2')).body.rows[0].method).toBe('PIN'); expect((await s.call(head, 'GET', '/kiosk/visits')).code).toBe(403);
  const x = await s.call(admin, 'GET', '/kiosk/visits?as=xlsx'); expect(x.code).toBe(200); expect(x.raw.subarray(0, 2).toString()).toBe('PK');
});
test('báo tin tới đúng máy, đóng máy chủ không bị treo', async () => {
  const url = await s.app.listen({ port: 0, host: '127.0.0.1' }), r = await fetch(`${url}/api/kiosk/events/P2?terminalId=may-8`), rd = r.body!.getReader(), next = async () => new TextDecoder().decode((await rd.read()).value);
  expect(r.headers.get('content-type')).toContain('text/event-stream'); expect(await next()).toContain('event: CONNECTED\ndata: {"roomCode":"P2","terminalId":"may-8"'); const a = await start('P2', 'may-8'); expect(await next()).toContain('event: SESSION_SCANNED');
  expect((await send(a.id, a.nonce, '3')).state).toBe('DONE'); expect(await next()).toContain('event: UNLOCK_EVENT');
});
test('ngày miễn quét chỉ áp dụng khi mọi ca đang diễn ra đều thuộc ngày đó', () => {
  const d = (...days: string[]) => days.map((day) => ({ day }) as OnDuty);
  expect([freeDay('SAT_SUN', d('2026-12-26')), freeDay('SUN', d('2026-12-26')), freeDay('SUN', d('2026-12-27')), freeDay('NONE', d('2026-12-27')), freeDay('SAT_SUN', d('2026-12-27', '2026-12-28')), freeDay('SUN', [])]).toEqual([true, false, true, false, false, false]);
});
