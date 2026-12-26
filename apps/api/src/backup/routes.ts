import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { BackupInput, RestoreInput, type BackupStatus } from '@qlbs/contracts';
import { writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import { AppError, parse } from '../lib/errors.ts';
import type { Backups } from './service.ts';

export function registerBackup(app: FastifyInstance, db: Db, auth: AuthService, b: Backups) {
  const nameOf = (req: { params: unknown }) => (req.params as { name: string }).name;
  // Trong lúc phục hồi không nhận thao tác nào, để không ai nhập liệu vào phần sắp bị thay.
  app.addHook('onRequest', async (req) => {
    if (b.restoring && req.url.startsWith('/api/') && !/^\/api\/(health|backups\/status)$/.test(req.url.split('?')[0]!)) throw new AppError(503, 'Phần mềm đang phục hồi dữ liệu. Hãy đợi vài phút rồi thử lại.');
  });
  app.get('/api/backups/status', { preHandler: need('backup.view') }, async (): Promise<BackupStatus> => b.status());
  app.post('/api/backups', { preHandler: need('backup.create') }, async (req, reply) => {
    const { me } = sessionOf(req), { note } = parse(BackupInput, req.body ?? {});
    void b.start('backup', 'Đang chuẩn bị', async () => { const n = await b.create('thu-cong', me.fullName, note); await b.test(n); return 'Đã sao lưu xong và phục hồi thử thành công.'; });
    await writeAudit(db, req, { action: 'CREATE', module: 'SYSTEM', entity: 'backup', description: `Tạo bản sao lưu${note ? `: ${note}` : ''}` });
    return reply.status(202).send({ message: 'Đang sao lưu' });
  });
  app.post('/api/backups/:name/test', { preHandler: need('backup.create') }, async (req, reply) => { void b.start('test', 'Đang chuẩn bị', () => b.test(nameOf(req))); return reply.status(202).send({ message: 'Đang phục hồi thử' }); });
  app.post('/api/backups/:name/restore', { preHandler: need('backup.restore') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(RestoreInput, req.body), name = nameOf(req);
    // Phục hồi đổi cả bảng phân quyền, nên chỉ người có toàn quyền mới được làm.
    if (!me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được phục hồi dữ liệu');
    if (!(await auth.checkPassword(me.id, v.password))) { await writeAudit(db, req, { action: 'RESTORE_DENIED', module: 'SYSTEM', entity: 'backup', entityId: name, description: 'Nhập sai mật khẩu khi phục hồi dữ liệu' }); throw new AppError(400, 'Mật khẩu chưa đúng', { password: 'Mật khẩu chưa đúng' }); }
    if (!(await b.items()).some((i) => i.name === name)) throw new AppError(404, 'Không tìm thấy bản sao lưu');
    void b.start('restore', 'Đang chuẩn bị', () => b.restore(name, { id: me.id, username: me.username, fullName: me.fullName, ip: req.ip }));
    return reply.status(202).send({ message: 'Đang phục hồi' });
  });
  app.get('/api/backups/:name/download', { preHandler: need('backup.download') }, async (req, reply) => {
    const { stream, file } = await b.download(nameOf(req));
    await writeAudit(db, req, { action: 'EXPORT', module: 'SYSTEM', entity: 'backup', entityId: nameOf(req), description: `Tải về bản sao lưu ${nameOf(req)}` });
    return reply.type('application/x-tar').header('content-disposition', `attachment; filename="${file}"`).header('cache-control', 'no-store').send(stream);
  });
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));
  app.post('/api/backups/upload', { preHandler: need('backup.restore') }, async (req) => {
    const { me } = sessionOf(req); let name = '';
    if (!me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được đưa bản sao lưu từ ngoài vào');
    if (!req.body || typeof (req.body as Readable).pipe !== 'function') throw new AppError(400, 'Chọn tệp sao lưu');
    const ok = await b.start('upload', 'Đang nhận tệp', async () => { name = await b.upload(req.body as Readable, me.fullName); return 'Đã nhận bản sao lưu và phục hồi thử thành công.'; });
    if (!ok) throw new AppError(400, b.last?.message ?? 'Không nhận được tệp');
    await writeAudit(db, req, { action: 'IMPORT', module: 'SYSTEM', entity: 'backup', entityId: name, description: `Đưa bản sao lưu từ ngoài vào: ${name}` });
    return { message: b.last!.message };
  });
  app.delete('/api/backups/:name', { preHandler: need('backup.delete') }, async (req) => {
    await b.remove(nameOf(req));
    await writeAudit(db, req, { action: 'DELETE', module: 'SYSTEM', entity: 'backup', entityId: nameOf(req), description: `Xoá bản sao lưu ${nameOf(req)}` });
    return { message: 'Đã xoá bản sao lưu' };
  });
}
