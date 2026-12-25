import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chuyen, type Khach } from './chuyen.ts';

const moBang = async () => {
  const p = await PGlite.create({ parsers: { 1184: (v: string) => v } });
  await migrate(drizzle(p), { migrationsFolder: resolve(import.meta.dirname, '../../apps/api/drizzle') });
  return p;
};
let cu: PGlite, moi: PGlite;
beforeAll(async () => {
  [cu, moi] = await Promise.all([moBang(), moBang()]);
  await cu.exec(`alter table users add column cot_cu text default 'x';
    insert into departments(id,code,name) values (7,'NOI','Khoa Nội');
    insert into users(id,username,password_hash,full_name,department_id,created_at) values (41,'a','$2b$x','Trần Quốc Bảo',7,'2026-01-02 03:04:05.123456+07'),(42,'b','$2b$y','Đỗ ''Lan'' Anh',null,now());
    insert into roles(id,code,name,data_scope) values (3,'TK','Trưởng khoa','DEPT'); insert into user_roles(user_id,role_id) values (41,3);
    insert into user_scope_overrides(user_id,scope,department_ids) values (41,'DEPT','[7]');
    insert into settings(key,value) values ('hospital.name','"BỆNH VIỆN THỬ"'),('smtp.password','"bi-mat"');`);
});
afterAll(() => Promise.all([cu.close(), moi.close()]));

it('chép đủ, giữ mã số, micro giây và nội dung; chạy lại không nhân đôi', async () => {
  for (let i = 0; i < 2; i++) {
    const kq = await chuyen(cu as Khach, moi as Khach);
    expect(kq.every((k) => k.khop)).toBe(true); expect(kq.find((k) => k.bang === 'users')).toMatchObject({ cu: 2, moi: 2, cotBoLai: ['cot_cu'] });
  }
  expect((await moi.query(`select id, password_hash, to_char(created_at at time zone 'UTC','US') us from users order by id`)).rows[0]).toEqual({ id: 41, password_hash: '$2b$x', us: '123456' });
  expect((await moi.query(`insert into users(username,password_hash,full_name) values ('c','h','C') returning id`)).rows).toEqual([{ id: 43 }]);
});
it('không mang cấu hình bí mật sang', async () =>
  expect((await moi.query('select key from settings')).rows).toEqual([{ key: 'hospital.name' }]));
it('lỗi giữa chừng thì bản mới giữ nguyên, bản cũ không bị ghi', async () => {
  await moi.exec(`alter table user_roles add constraint chan check (user_id < 0) not valid`);
  await expect(chuyen(cu as Khach, moi as Khach)).rejects.toThrow();
  expect((await moi.query('select count(*)::int n from users')).rows).toEqual([{ n: 3 }]);
  await moi.exec('alter table user_roles drop constraint chan');
  await expect(cu.query('select count(*)::int n from users')).resolves.toMatchObject({ rows: [{ n: 2 }] });
});
it('bản mới đã dùng thật thì từ chối ghi đè', async () => {
  await moi.exec(`insert into settings(key,value) values ('he_thong.da_van_hanh','true')`);
  await expect(chuyen(cu as Khach, moi as Khach)).rejects.toThrow(/đã dùng thật/);
});
