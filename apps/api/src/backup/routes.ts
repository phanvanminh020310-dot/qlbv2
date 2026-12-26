import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { BackupInput, MomentInput, RestoreInput, type BackupStatus } from '@qlbs/contracts';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import { AppError, parse } from '../lib/errors.ts';
import type { Cleaner } from './clean.ts';
import type { Backups } from './service.ts';

export function registerBackup(app: FastifyInstance, db: Db, auth: AuthService, b: Backups, cleaner: Cleaner) {
  const nameOf = (req: { params: unknown }) => (req.params as { name: string }).name;
  // Trong lúc phục hồi không nhận thao tác nào, để không ai nhập liệu vào phần sắp bị thay.
  app.addHook('onRequest', async (req) => {
    if (b.restoring && req.url.startsWith('/api/') && !/^\/api\/(health|backups\/status)$/.test(req.url.split('?')[0]!)) throw new AppError(503, 'Phần mềm đang phục hồi dữ liệu. Hãy đợi vài phút rồi thử lại.');
  });
  app.get('/api/backups/status', { preHandler: need('backup.run') }, async (): Promise<BackupStatus> => b.status());
  app.post('/api/backups', { preHandler: need('backup.run') }, async (req, reply) => {
    const { me } = sessionOf(req), { note } = parse(BackupInput, req.body ?? {});
    void b.start('backup', 'Đang chuẩn bị', async () => { const n = await b.create('thu-cong', me.fullName, note); await b.test(n); return 'Đã sao lưu xong và phục hồi thử thành công.'; });
    await record(db, req, { action: 'CREATE', area: 'system', entity: 'backup', summary: `Tạo bản sao lưu${note ? `: ${note}` : ''}` });
    return reply.status(202).send({ message: 'Đang sao lưu' });
  });
  // Không đụng dữ liệu đang dùng: chỉ tạo thêm một bản sao lưu mang dữ liệu của thời điểm đã chọn.
  app.post('/api/backups/moment', { preHandler: need('backup.run') }, async (req, reply) => {
    const { me } = sessionOf(req), at = new Date(parse(MomentInput, req.body).at), { live } = await b.live.read();
    if (!live?.from || !live.to) throw new AppError(400, 'Sao lưu liên tục chưa sẵn sàng');
    if (at.toISOString() < live.from || at.toISOString() > live.to) throw new AppError(400, 'Thời điểm nằm ngoài khoảng lấy lại được', { at: 'Thời điểm nằm ngoài khoảng lấy lại được' });
    void b.start('moment', 'Đang chuẩn bị', () => b.moment(at, me.fullName));
    await record(db, req, { action: 'CREATE', area: 'system', entity: 'backup', summary: `Lấy lại dữ liệu lúc ${new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')} thành một bản sao lưu` });
    return reply.status(202).send({ message: 'Đang lấy lại dữ liệu' });
  });
  app.post('/api/backups/clean', { preHandler: need('backup.run') }, async (req, reply) => {
    void b.start('clean', 'Đang dọn dữ liệu tạm', async () => { await cleaner.run(); return ''; });
    await record(db, req, { action: 'UPDATE', area: 'system', entity: 'backup', summary: 'Dọn dữ liệu tạm' });
    return reply.status(202).send({ message: 'Đang dọn' });
  });
  app.post('/api/backups/:name/test', { preHandler: need('backup.run') }, async (req, reply) => { void b.start('test', 'Đang chuẩn bị', () => b.test(nameOf(req))); return reply.status(202).send({ message: 'Đang phục hồi thử' }); });
  app.post('/api/backups/:name/restore', { preHandler: need('backup.restore') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(RestoreInput, req.body), name = nameOf(req);
    // Phục hồi đổi cả bảng phân quyền, nên chỉ người có toàn quyền mới được làm.
    if (!me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được phục hồi dữ liệu');
    if (!(await auth.checkPassword(me.id, v.password))) { await record(db, req, { action: 'RESTORE_DENIED', area: 'system', entity: 'backup', entityId: name, summary: 'Nhập sai mật khẩu khi phục hồi dữ liệu' }); throw new AppError(400, 'Mật khẩu chưa đúng', { password: 'Mật khẩu chưa đúng' }); }
    if (!(await b.items()).some((i) => i.name === name)) throw new AppError(404, 'Không tìm thấy bản sao lưu');
    void b.start('restore', 'Đang chuẩn bị', () => b.restore(name, { id: me.id, fullName: me.fullName, ip: req.ip }));
    return reply.status(202).send({ message: 'Đang phục hồi' });
  });
  app.get('/api/backups/:name/download', { preHandler: need('backup.run') }, async (req, reply) => {
    const { stream, file } = await b.download(nameOf(req));
    await record(db, req, { action: 'EXPORT', area: 'system', entity: 'backup', entityId: nameOf(req), summary: `Tải về bản sao lưu ${nameOf(req)}` });
    return reply.type('application/x-tar').header('content-disposition', `attachment; filename="${file}"`).header('cache-control', 'no-store').send(stream);
  });
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));
  app.post('/api/backups/upload', { preHandler: need('backup.restore') }, async (req) => {
    const { me } = sessionOf(req); let name = '';
    if (!me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được đưa bản sao lưu từ ngoài vào');
    if (!req.body || typeof (req.body as Readable).pipe !== 'function') throw new AppError(400, 'Chọn tệp sao lưu');
    const ok = await b.start('upload', 'Đang nhận tệp', async () => { name = await b.upload(req.body as Readable, me.fullName); return 'Đã nhận bản sao lưu và phục hồi thử thành công.'; });
    if (!ok) throw new AppError(400, b.last?.message ?? 'Không nhận được tệp');
    await record(db, req, { action: 'IMPORT', area: 'system', entity: 'backup', entityId: name, summary: `Đưa bản sao lưu từ ngoài vào: ${name}` });
    return { message: b.last!.message };
  });
  app.delete('/api/backups/:name', { preHandler: need('backup.run') }, async (req) => {
    await b.remove(nameOf(req));
    await record(db, req, { action: 'DELETE', area: 'system', entity: 'backup', entityId: nameOf(req), summary: `Xoá bản sao lưu ${nameOf(req)}` });
    return { message: 'Đã xoá bản sao lưu' };
  });
}
