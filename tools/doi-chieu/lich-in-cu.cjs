// Chạy bên trong phần mềm cũ, chỉ đọc: docker exec -i qlbs-api node - < tools/doi-chieu/lich-in-cu.cjs > lich-cu.json
// Xuất bản dựng trang in lịch khám của mọi tuần, có tên người: tệp chỉ để trên máy chủ và xoá sau khi so.
const { createRequire } = require('node:module'), req = createRequire('/app/dist/main.js');
req('reflect-metadata');
const { Pool } = req('pg'), { drizzle } = req('drizzle-orm/node-postgres'), m = (x) => req(`./modules/${x}.js`);
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, options: '-c default_transaction_read_only=on' });
  try {
    const db = { db: drizzle(pool), pool }, core = new (m('duty/duty-core.service').DutyCoreService)(db), duty = new (m('duty/duty.service').DutyService)(db, core), print = new (m('duty/duty-schedule-print.service').DutySchedulePrintService)(db, duty, new (m('staff-learning/staff-learning.service').StaffLearningService)(db));
    const user = { id: 0, username: '', fullName: '', title: '', departmentId: null, departmentName: '', roles: [], permissions: [], dataScope: 'ALL', departmentIds: [], isSuperAdmin: true, sessionId: '' }, out = {};
    for (const p of (await pool.query('select id from duty_periods order by id')).rows) out[p.id] = m('duty/duty-schedule-print').buildSchedulePrintDoc(await print.input(user, p.id));
    process.stdout.write(JSON.stringify(out));
  } finally { await pool.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
