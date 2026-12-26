// Chạy bên trong phần mềm cũ, chỉ đọc: docker exec -i qlbs-api node - 2026-11 2026-12 < tools/doi-chieu/cham-cong-cu.cjs > cu.json
// Dùng chính mã tính công của bản cũ. Chỉ xuất mã số và con số, không xuất tên người.
const { createRequire } = require('node:module'), req = createRequire('/app/dist/main.js');
req('reflect-metadata');
const { Pool } = req('pg'), { drizzle } = req('drizzle-orm/node-postgres'), { DutyAttendanceService } = req('./modules/duty-attendance/duty-attendance.service.js');
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, options: '-c default_transaction_read_only=on' });
  try {
    const settings = { get: async (k, d) => { const r = await pool.query('select value from settings where key = $1', [k]); return r.rows.length ? r.rows[0].value : d; } };
    const service = new DutyAttendanceService({ db: drizzle(pool), pool }, settings), units = (await pool.query('select id from departments where deleted_at is null order by id')).rows, out = []; let ms = 0;
    for (const month of process.argv.slice(2)) for (const u of units) {
      const t = performance.now(), b = await service.buildSingleBoard(u.id, month); ms += performance.now() - t;
      out.push({ unit: u.id, month, days: b.dates.map((d) => (d.holidayName ? 'HOLIDAY' : d.isRest ? 'WEEKEND' : 'WORK')), codes: b.codes.map((c) => c.code), columns: b.columns.map((c) => c.key), people: b.staff.map((s) => ({ id: s.id, values: b.rowValues[s.id], warnings: (b.calculationWarnings[s.id] || []).length, member: b.memberDays[s.id] || null,
        rest: Object.fromEntries(Object.entries(b.restCredits[s.id] || {}).map(([d, x]) => [d, x.dutyDate])), marks: Object.fromEntries(b.dates.map((d) => [d.date, b.entries[`${s.id}:${d.date}`]]).filter(([, e]) => e && e.codes.length).map(([d, e]) => [d, e.codes])), notes: b.dates.filter((d) => b.entries[`${s.id}:${d.date}`]?.note).map((d) => d.date) })) });
    }
    process.stdout.write(JSON.stringify({ ms, sheets: out }));
  } finally { await pool.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
