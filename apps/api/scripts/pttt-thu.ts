/** Thêm dữ liệu giả cho phân hệ PT/TT, chạy sau `du-lieu-thu.ts`. Từ chối chạy với cơ sở dữ liệu thật.
 *  Tài khoản thử: nv1003 (khoa Ngoại chấn thương, lập phiếu), nv1009 (khoa Hồi sức, lập phiếu), nv1007 (Kế hoạch tổng hợp, danh mục và tỷ lệ); mật khẩu như các tài khoản thử khác. */
import { eq } from 'drizzle-orm';
import { addDays, parseGroup, today } from '@qlbs/rules';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';

const cfg = loadConfig(); if (!cfg.databaseUrl.startsWith('pglite:')) throw new Error('Chỉ tạo dữ liệu thử trên cơ sở dữ liệu của máy lập trình');
const { db, close } = await openDb(cfg.databaseUrl), nguoi = new Map((await db.select().from(t.people)).map((p) => [p.staffCode, p])); if (!nguoi.has('1003')) { console.log('Chưa có dữ liệu thử. Chạy du-lieu-thu.ts trước.'); await close(); process.exit(1); }
if ((await db.select().from(t.ptttServices).limit(1)).length) { console.log('Đã có dữ liệu PT/TT, không tạo thêm.'); await close(); process.exit(0); }
const app = await buildApp(db, cfg), role = new Map((await db.select().from(t.roles)).map((r) => [r.code, r.id])), hom = today();
await db.insert(t.grants).values([['1003', 'PTTT_KHOA', 'HOME'], ['1009', 'PTTT_KHOA', 'HOME'], ['1007', 'PTTT_KHTH', 'ALL']].map(([ma, r, scope]) => ({ personId: nguoi.get(ma!)!.id, roleId: role.get(r!)!, scope: scope as 'HOME' | 'ALL' })));
const kt = await db.insert(t.ptttServices).values([['T001', 'KT.001', 'Phẫu thuật nội soi khớp gối (dữ liệu thử)', 'DVKT 2 khoa', 'P1', ''], ['T002', 'KT.002', 'Phẫu thuật kết hợp xương đòn (dữ liệu thử)', 'DVKT 2 khoa', 'P2', ''], ['T003', 'KT.003', 'Thủ thuật tiêm nội khớp (dữ liệu thử)', 'DVKT 1 khoa', 'T2', ''], ['T004', 'KT.004', 'Thủ thuật nắn chỉnh, bó bột (dữ liệu thử)', 'DVKT 1 khoa', 'T3', ''], ['T005', 'KT.005', 'Phẫu thuật thay khớp háng (dữ liệu thử)', 'Gói', 'PDB', ''], ['T006', 'KT.006', 'Thủ thuật chưa rõ loại (dữ liệu thử)', 'DVKT 1 khoa', '', 'Loại 1 hay loại 2'], ['T007', 'KT.007', 'Kỹ thuật không chia (dữ liệu thử)', 'Ko chia kích cầu', 'T1', ''], ['T008', 'KT.008', 'Tiền giường khoa Ngoại (dữ liệu thử)', 'Mục I', '', ''], ['T009', 'KT.009', 'Công truyền dịch theo yêu cầu (dữ liệu thử)', 'Mục 3.5, DVKT 1 khoa', '', '']].map(([hh, code, name, groupName, klass, pending]) => ({ hh: hh!, code: code!, name: name!, groupName: groupName!, ...parseGroup(groupName!), klass: klass!, pending: pending! }))).returning();
await db.insert(t.ptttPrices).values(kt.flatMap((k, i) => [{ serviceId: k.id, fromDay: '2026-01-01', request: (i + 2) * 1_250_000, hospital: (i + 1) * 640_000 }, ...(i < 2 ? [{ serviceId: k.id, fromDay: '2026-10-01', request: (i + 2) * 1_400_000, hospital: (i + 1) * 640_000 }] : [])]));
/** Phiếu đi qua đúng đường của người dùng để số tiền do máy chủ tính. */
const ngoai = nguoi.get('1003')!, hs = nguoi.get('1009')!, cookies = { qlbs_phien: (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'nv1003', password: 'Thu-nghiem-2026' } })).cookies[0]!.value };
const doi = async (unitId: number) => (await db.select().from(t.people).where(eq(t.people.unitId, unitId))).filter((p) => p.active).slice(0, 3), a = await doi(ngoai.unitId!), b = await doi(hs.unitId!), ekip = [...a, ...b].map((p, position) => ({ position, personId: p.id }));
const phieu = [{ mode: 'YEU_CAU', serviceId: kt[2]!.id, cost: 450_000, paid: 'TU_TRA', deptCount: 1, xong: true }, { mode: 'YEU_CAU', serviceId: kt[0]!.id, cost: 800_000, paid: 'TU_TRA', deptCount: 2, partnerUnitId: hs.unitId, xong: true }, { mode: 'YEU_CAU', serviceId: kt[3]!.id, cost: null, paid: 'CHO', deptCount: 1 }, { mode: 'GOI', serviceId: kt[4]!.id, base: 18_500_000, deptCount: 2, partnerUnitId: hs.unitId }, { mode: 'PHU_CAP', serviceId: kt[1]!.id, deptCount: 1, members: ekip.slice(0, 3), xong: true }, { mode: 'KHOAN', serviceId: kt[7]!.id, item: 'Tiền giường khối ngoại', qty: 4, cost: 9_000_000, deptCount: 1, members: [], xong: true }, { mode: 'KHOAN', serviceId: kt[8]!.id, qty: 2, deptCount: 1, members: [], xong: true }];
for (const [i, { xong, ...p }] of phieu.entries()) {
  const r = await app.inject({ method: 'POST', url: '/api/pttt/cases', cookies, payload: { kcb: `THU-${String(i + 1).padStart(3, '0')}`, patient: `Người bệnh thử ${i + 1}`, unitId: ngoai.unitId, startAt: `${addDays(hom, -i * 2 - 1)}T08:30`, members: ekip, ...p } }); if (r.statusCode !== 201) throw new Error(`Phiếu ${i + 1}: ${r.body}`);
  const id = r.json().id as number; if (!xong) continue; const { updatedAt } = (await app.inject({ method: 'GET', url: `/api/pttt/cases/${id}`, cookies })).json(), d = await app.inject({ method: 'POST', url: `/api/pttt/cases/${id}/done`, cookies, payload: { updatedAt } }); if (d.statusCode !== 200) throw new Error(`Hoàn tất phiếu ${i + 1}: ${d.body}`);
}
await app.close(); await close(); console.log('Đã tạo dữ liệu thử PT/TT.'); process.exit(0);
