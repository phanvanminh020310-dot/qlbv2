import { createCipheriv } from 'node:crypto';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEFAULT_ROLES } from '../../packages/rules/src/index.ts';
import { FaceVault, unpackVector } from '../../apps/api/src/people/vault.ts';
import { chuyen, type Khach } from './chuyen.ts';
import { khoaCu } from './khuon-mat.ts';
import { DOI_VAI_TRO } from './quyen.ts';

const ketCu = khoaCu('khoa-cu'), ket = new FaceVault('khoa-moi-du-dai-de-thu-nghiem-1234567890'), vec = Array.from({ length: 512 }, (_, i) => Math.cos(i) / 9), anh = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('anh thu')]);
const maHoaCu = (v: number[]) => { const iv = Buffer.alloc(12, 7), c = createCipheriv('aes-256-gcm', ketCu, iv), d = Buffer.concat([c.update(JSON.stringify(v), 'utf8'), c.final()]); return [iv, c.getAuthTag(), d].map((x) => x.toString('hex')).join(':'); };
const at = 'created_at timestamptz not null default now()', up = `${at}, updated_at timestamptz not null default now()`, dm = `(id serial primary key, code text, name text, sort_order int default 0, active boolean default true, note text default '', ${up})`;
const parsers = { 1082: (v: string) => v, 1184: (v: string) => v };
let cu: PGlite, moi: PGlite; const chay = (ghiDe = false) => chuyen(cu as Khach, moi as Khach, { ketCu, ket, ghiDe });
beforeAll(async () => {
  [cu, moi] = await Promise.all([PGlite.create({ parsers }), PGlite.create({ parsers, extensions: { pg_trgm } })]);
  await Promise.all([migrate(drizzle(moi), { migrationsFolder: resolve(import.meta.dirname, '../../apps/api/drizzle') }), cu.exec(`
    create table departments (id serial primary key, code text, name text, short_name text default '', kind text default 'KHOA', parent_id int, head_name text default '', phone text default '', email text default '', note text default '', sort_order int default 0, active boolean default true, ${up}, deleted_at timestamptz);
    create table job_titles ${dm}; create table management_positions ${dm}; create table employee_types ${dm};
    create table users (id serial primary key, username text, password_hash text, full_name text, title text default '', email text default '', phone text default '', department_id int, must_change_password boolean default false, last_login_at timestamptz, active boolean default true, note text default '', ${up}, deleted_at timestamptz, telegram_chat_id text, manv text default '', task_digest_enabled boolean default true, employee_type_id int);
    create table duty_attendance_department_assignments (id serial, user_id int, department_id int, effective_from date, created_by int, ${at}); create table user_management_positions (user_id int, management_position_id int);
    create table login_logs (id serial, user_id int, username text, success boolean, reason text default '', ip text default '', user_agent text default '', ${at});
    create table audit_logs (id serial, user_id int, username text default '', full_name text default '', action text, module text, entity text default '', entity_id text default '', description text default '', before_data jsonb, after_data jsonb, department_id int, ip text default '', user_agent text default '', ${at});
    create table settings (key text primary key, value jsonb, updated_by int, updated_at timestamptz not null default now());
    create table roles (id serial primary key, code text, data_scope text, active boolean default true); create table permissions (id serial primary key, code text); create table role_permissions (role_id int, permission_id int); create table user_roles (user_id int, role_id int);
    create table user_department_scopes (user_id int, department_id int); create table user_permission_overrides (id serial); create table user_scope_overrides (id serial);
    create table user_biometrics (user_id int, face_descriptor text, avatar_data text, sample_count int default 3, enrolled_at timestamptz default now(), updated_at timestamptz default now());
    create table duty_rooms (id serial, code text, name text, department_id int, location text default '', sort_order int default 0, active boolean default true, note text default '', ${up}); create table duty_roles (id serial, code text, name text, required_title text);
    create table duty_shift_types (id serial, code text, name text, start_time text, end_time text, crosses_midnight boolean default false, is_night boolean default false, color text default '', sort_order int default 0, active boolean default true, note text default '', ${up}, schedule_mode text default 'THEO_BUOI');
    create table duty_periods (id serial, name text, start_date date, end_date date, status text, registration_opens_at timestamptz, lock_at timestamptz default now(), locked_at timestamptz, published_at timestamptz, rules jsonb, note text default '', created_by int, updated_by int, ${up});
    create table duty_slots (id serial, period_id int, duty_date date, room_id int, shift_id int, role_id int, required_count int default 1, note text default '', ${up}); create table duty_assignments (id serial, slot_id int, user_id int, source text, note text default '', created_by int, ${at});
    create table duty_requests (id serial, period_id int, type text, status text, requester_id int, slot_id int, target_user_id int, target_slot_id int, replacement_user_id int, urgent boolean default false, reason text default '', response_note text default '', target_responded_at timestamptz, resolved_by int, resolved_at timestamptz, ${up});
    create table duty_logs (id serial, period_id int, slot_id int, request_id int, action text, actor_id int, user_id int, reason text default '', detail jsonb, ${at}); create table duty_closed_days (id serial, date date, name text, note text default '', ${at});
    create table duty_attendance (id text, slot_id int, room_id int, room_code text, room_name text, user_id int, username text, full_name text, title text, shift_code text, shift_name text, checkin_time timestamptz default now(), checkout_time timestamptz, status text, confidence_score real, method text, device_info text);
    create table duty_absences (id serial, user_id int, start_date date, end_date date, reason text default '', note text default '', created_by int, ${at}); create table duty_absence_requests (id serial, user_id int, start_date date, end_date date, reason text default '', note text default '', status text, created_by int, resolved_by int, resolved_at timestamptz, response_note text default '', approved_absence_id int, ${at});
    create table staff_learning_registrations (id serial, department_id int, user_id int, study_date date, note text default '', ${up});
    insert into departments(id, code, name, parent_id) values (7, 'NOI', 'Khoa Nội', 9), (9, 'BV', 'Bệnh viện', null), (8, 'NGOAI', 'Khoa Ngoại', 9);
    insert into job_titles(id, code, name) values (8, 'BS', 'Bác Sỹ'), (6, 'KTV', 'KTV GMHS'); insert into management_positions(id, code, name) values (1, 'GD', 'Giám đốc'); insert into employee_types(id, code, name) values (1, 'SQ', 'Sỹ quan');
    insert into users(id, username, password_hash, full_name, title, department_id, created_at, must_change_password, employee_type_id) values (41, 'a', '$2b$x', 'Trần Quốc Bảo', 'bác sỹ', 7, '2026-01-02 03:04:05.123456+07', true, 1), (42, 'b', '$2b$y', 'Đỗ ''Lan'' Anh', 'KTV', 7, now(), false, null), (43, 'c', 'h', 'Lý Diệp', 'Chức lạ', 8, now(), false, null), (45, 'd', 'h', 'Hồ Sơn', '', 8, now(), false, null);
    insert into users(id, username, password_hash, full_name, title, deleted_at, active) values (44, 'a', 'h', 'Đã Xoá', '', now(), false);
    insert into duty_attendance_department_assignments(user_id, department_id, effective_from) values (41, 7, '1900-01-01'); insert into user_management_positions values (41, 1);
    insert into audit_logs(user_id, username, action, module, entity, entity_id, description, before_data) values (41, 'a', 'UPDATE', 'ADMIN', 'user', '42', 'Sửa hồ sơ Đỗ Lan Anh', '{"x": 1}'); insert into login_logs(user_id, username, success) values (41, 'a', true);
    insert into settings(key, value) values ('hospital.name', '"BỆNH VIỆN THỬ"'), ('smtp.password', '"bi-mat"');
    insert into roles(id, code, data_scope) values (1, 'NGUOI_XEP_LICH_TRUC_KHOA', 'DEPT'), (2, 'BHYT_BS', 'OWN'), (3, 'DIEU_PHOI_CHAM_CONG', 'ALL'), (4, 'QUAN_LY_CONG_VIEC', 'DEPT'); insert into permissions(id, code) values (1, 'duty.manage'), (2, 'bhyt.doctor'), (3, 'duty-attendance.update'), (4, 'task.manage');
    insert into role_permissions values (1, 1), (2, 2), (3, 3), (4, 4); insert into user_roles values (41, 1), (41, 2), (41, 3), (42, 2), (43, 1), (45, 4); insert into user_department_scopes values (43, 7);
    insert into duty_rooms(id, code, name) values (3, 'P1', 'Phòng 1'); insert into duty_roles values (1, 'BS', 'Bác sĩ trực', 'Bác Sỹ'), (2, 'DD', 'Điều dưỡng', 'Điều dưỡng'); insert into duty_shift_types(id, code, name, start_time, end_time, schedule_mode) values (1, 'S', 'Sáng', '06:30', '11:30', 'THEO_BUOI'), (52, 'HC', 'Hành chính', '06:30', '16:30', 'CA_NGAY');
    insert into duty_periods(id, name, start_date, end_date, status) values (31, 'Khám T43', '2026-10-19', '2026-10-25', 'DA_CHOT'); insert into duty_slots(id, period_id, duty_date, room_id, shift_id, role_id) values (5, 31, '2026-10-20', 3, 52, 1); insert into duty_assignments(id, slot_id, user_id, source, note) values (9, 5, 41, 'DIEU_CHINH', 'thay');
    insert into duty_requests(period_id, type, status, requester_id, slot_id, target_user_id, replacement_user_id) values (31, 'NGOAI_LE', 'DA_DUYET', 45, 5, 42, 41); insert into duty_logs(period_id, action, actor_id, user_id, detail, reason) values (31, 'ASSIGN', 45, 41, '{"date": "2026-10-20", "room": "P1", "shift": "HC"}', 'thiếu người');
    insert into duty_attendance(id, slot_id, room_id, room_code, user_id, full_name, shift_code, status, confidence_score, method) values ('kiosk-1', 5, 3, 'P1', 41, 'Trần Quốc Bảo', 'HC', 'ON_TIME', 0.87, 'AI_FACIAL_BIOMETRICS'), ('kiosk-2', 999, 3, 'P1', 41, 'Trần Quốc Bảo', 'HC', 'EMERGENCY_OVERRIDE', null, 'IT_EMERGENCY_PIN');
    insert into duty_absences(user_id, start_date, end_date, reason) values (41, '2026-10-16', '2026-10-17', 'Phép'); insert into duty_absence_requests(user_id, start_date, end_date, status, approved_absence_id) values (41, '2026-10-16', '2026-10-17', 'DA_DUYET', 1); insert into staff_learning_registrations(user_id, department_id, study_date, note) values (42, 8, '2026-11-02', 'Học buổi sáng'), (42, 8, '2026-11-03', '');`)]);
  await cu.query('insert into user_biometrics(user_id, face_descriptor, avatar_data) values ($1, $2, $3), (44, $2, $3)', [42, maHoaCu(vec), `data:image/jpeg;base64,${anh.toString('base64')}`]);
});
afterAll(() => Promise.all([cu?.close(), moi?.close()]));

it('chuyển đủ, giữ mã số, micro giây và nội dung; chạy lại không nhân đôi', async () => {
  for (let i = 0; i < 2; i++) { const kq = await chay(); expect(kq.bang.every((k) => k.khop)).toBe(true); expect(kq.bang.find((k) => k.bang === 'people')).toMatchObject({ cu: 5, moi: 5 }); }
  expect((await moi.query(`select p.id, a.password_hash, a.password_change, to_char(p.created_at at time zone 'UTC', 'US') us, c.name, c.flags, e.name loai from people p join accounts a on a.person_id = p.id left join catalog_items c on c.id = p.profession_id left join catalog_items e on e.id = p.employee_type_id where p.id = 41`)).rows).toEqual([{ id: 41, password_hash: '$2b$x', password_change: 'ADVISED', us: '123456', name: 'Bác Sỹ', flags: { doctor: true }, loai: 'Sỹ quan' }]);
  expect((await moi.query('select p.id, c.name, c.active from people p left join catalog_items c on c.id = p.profession_id where p.id > 41 order by p.id')).rows).toEqual([{ id: 42, name: 'KTV GMHS', active: true }, { id: 43, name: 'Chức lạ', active: false }, { id: 44, name: null, active: null }, { id: 45, name: null, active: null }]);
  expect((await moi.query('select person_id from accounts order by 1')).rows.map((r) => (r as { person_id: number }).person_id)).toEqual([41, 42, 43, 45]);
  expect((await moi.query(`select area, entity, entity_id, actor_name, before from activities where search like '%do lan anh%'`)).rows).toEqual([{ area: 'people', entity: 'person', entity_id: '42', actor_name: 'a', before: { x: 1 } }]);
  expect((await moi.query(`insert into people(full_name) values ('C') returning id`)).rows).toEqual([{ id: 46 }]); await moi.query('delete from people where id = 46');
});
it('lịch khám, vắng mặt và lịch học: đủ, đúng nghĩa, không đoán khi gặp thứ lạ', async () => {
  await chay(); const lay = async (q: string) => (await moi.query(q)).rows;
  expect(await lay(`select w.state, p.day::text, s.span, a.person_id, a.source, a.note from duty_assignments a join duty_posts p on p.id = a.post_id join duty_weeks w on w.id = p.week_id join duty_shifts s on s.id = p.shift_id`)).toEqual([{ state: 'LOCKED', day: '2026-10-20', span: 'WHOLE', person_id: 41, source: 'ADJUSTED', note: 'thay' }]);
  expect(await lay('select kind, state, asker_id, out_id, in_id from duty_changes')).toEqual([{ kind: 'REPLACE', state: 'DONE', asker_id: 45, out_id: 42, in_id: 41 }]); expect(await lay('select post_id, method, origin from room_visits order by id')).toEqual([{ post_id: 5, method: 'FACE', origin: 'kiosk-1' }, { post_id: null, method: 'PIN', origin: 'kiosk-2' }]);
  expect(await lay('select person_id, unit_id, kind, part, note, state from absences order by from_day')).toEqual([{ person_id: 41, unit_id: 7, kind: 'LEAVE', part: 'DAY', note: 'Phép', state: 'OK' }, { person_id: 42, unit_id: 8, kind: 'STUDY', part: 'MORNING', note: 'Học buổi sáng', state: 'OK' }, { person_id: 42, unit_id: 8, kind: 'STUDY', part: 'DAY', note: '', state: 'OK' }]);
  expect(await lay(`select summary, entity_id from activities where entity = 'duty_week'`)).toEqual([{ summary: 'Xếp Trần Quốc Bảo (P1 HC ngày 20/10). Lý do: thiếu người', entity_id: '31' }]);
  await cu.exec('update duty_slots set role_id = 2'); await expect(chay()).rejects.toThrow(/không phải bác sĩ/); await cu.exec('update duty_slots set role_id = 1');
});
it('đổi vai trò: không ai thiếu việc, phạm vi theo từng việc, thêm khoa phụ trách thì theo', async () => {
  const { soQuyen, giao } = await chay(); expect(giao).toBe(7); expect(soQuyen.filter((s) => s.thieu.length)).toEqual([]); expect(soQuyen.find((s) => s.nguoi === 41)!.rong).toEqual(['Xếp người vào lịch khám']);
  const g = (await moi.query(`select g.person_id p, coalesce(r.code, g.permission) x, g.scope s, g.unit_ids u from grants g left join roles r on r.id = g.role_id order by 1, 2`)).rows;
  expect(g).toEqual([{ p: 41, x: 'XEP_LICH', s: 'HOME', u: [] }, { p: 41, x: 'duty.arrange', s: 'ALL', u: [] }, { p: 41, x: 'time.edit', s: 'ALL', u: [] }, { p: 41, x: 'time.view', s: 'ALL', u: [] }, { p: 42, x: 'claim.fix', s: 'SELF', u: [] }, { p: 43, x: 'XEP_LICH', s: 'UNITS', u: [7, 8] }, { p: 45, x: 'task.assign', s: 'HOME', u: [] }]);
  const co = new Set(DEFAULT_ROLES.map((r) => r.code)); for (const x of Object.values(DOI_VAI_TRO).flat()) if (x.vaiTro) expect(co.has(x.vaiTro)).toBe(true);
});
it('khuôn mặt mở được bằng khoá mới, đúng người, bỏ người đã xoá; sai khoá cũ thì dừng và giữ nguyên', async () => {
  const { khuonMat } = await chay(); expect(khuonMat).toMatchObject({ cu: 1, moi: 1 });
  const [f] = (await moi.query('select * from faces')).rows as { person_id: number; photo: Uint8Array; vector: Uint8Array; samples: number }[]; expect(f).toMatchObject({ person_id: 42, samples: 3 });
  expect(ket.open(Buffer.from(f!.photo), 42, 'photo').equals(anh)).toBe(true); expect(unpackVector(ket.open(Buffer.from(f!.vector), 42, 'vector'))[5]).toBeCloseTo(vec[5]!, 6);
  await expect(chuyen(cu as Khach, moi as Khach, { ketCu: khoaCu('sai'), ket })).rejects.toThrow(/Không mang được 1\/1/); expect((await moi.query('select count(*)::int n from faces')).rows).toEqual([{ n: 1 }]);
});
it('không mang cấu hình bí mật sang; vai trò cũ lạ thì dừng, không đoán', async () => {
  expect((await moi.query('select key from settings')).rows).toEqual([{ key: 'hospital.name' }]);
  await cu.exec(`insert into roles(id, code, data_scope) values (9, 'LA', 'ALL'); insert into user_roles values (45, 9)`); await expect(chay()).rejects.toThrow(/LA/); await cu.exec('delete from user_roles where role_id = 9');
});
it('bản mới đã có người thao tác thì phải xác nhận; đã dùng thật thì từ chối hẳn', async () => {
  await moi.exec(`insert into activities(actor_id, area, action) values (41, 'people', 'UPDATE')`); await expect(chay()).rejects.toThrow(/1 thao tác/); expect((await chay(true)).bang.every((b) => b.khop)).toBe(true);
  await moi.exec(`insert into settings(key, value) values ('he_thong.da_van_hanh', 'true')`); await expect(chay(true)).rejects.toThrow(/đã dùng thật/);
});
