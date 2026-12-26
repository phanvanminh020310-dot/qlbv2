// Chạy bên trong phần mềm cũ, chỉ đọc: docker exec -i qlbs-api node - < tools/doi-chieu/tai-san-cu.cjs > tai-san-cu.json
// Xuất bản in kiểm kê và bảng tính hao mòn: tệp chỉ để trên máy chủ và xoá sau khi so.
const { createRequire } = require('node:module'), req = createRequire('/app/dist/main.js');
req('reflect-metadata');
const { Pool } = req('pg'), { drizzle } = req('drizzle-orm/node-postgres'), m = (x) => req(`./modules/${x}.js`);
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, options: '-c default_transaction_read_only=on' });
  try {
    const db = { db: drizzle(pool), pool }, cau = new Map((await pool.query('select key, value from settings')).rows.map((r) => [r.key, r.value])), settings = { get: async (k, d) => cau.get(k) ?? d }, realtime = { publish() {} };
    const books = new (m('assets/asset-books.service').AssetBooksService)(db), assets = new (m('assets/assets.service').AssetsService)(db, realtime, books), tx = new (m('assets/asset-transactions.service').AssetTransactionsService)(db, assets, realtime);
    const inv = new (m('assets/asset-inventory.service').AssetInventoryService)(db, assets, tx, settings, realtime), wear = new (m('assets/asset-depreciation.service').AssetDepreciationService)(db, assets);
    const user = { id: 0, username: '', fullName: '', title: '', departmentId: null, departmentName: '', roles: [], permissions: [], dataScope: 'ALL', departmentIds: [], isSuperAdmin: true, sessionId: '' }, out = { in: {}, haoMon: {} };
    for (const { id } of (await pool.query("select id from asset_inventories where status <> 'NHAP' order by id")).rows) {
      const khoa = (await pool.query('select distinct book_department_id as k from asset_inventory_items where inventory_id = $1 and book_department_id is not null order by 1 limit 6', [id])).rows.map((r) => r.k), b64 = (r) => r.buffer.toString('base64');
      out.in[`${id}|what=minutes`] = b64(await inv.render(id, {}, user)); out.in[`${id}|what=minutes&diff=1`] = b64(await inv.render(id, { onlyDiff: true }, user)); out.in[`${id}|what=summary`] = b64(await inv.renderSummary(id, user, {}));
      for (const k of khoa) out.in[`${id}|what=summary&units=${k}`] = b64(await inv.renderSummary(id, user, { departmentIds: [k] })); out.in[`${id}|what=summary&units=0`] = b64(await inv.renderSummary(id, user, { departmentIds: [-1] }));
    }
    const nam = new Date().getFullYear(); for (const y of [nam - 2, nam - 1, nam]) out.haoMon[y] = (await wear.preview(String(y))).lines.map((l) => [l.assetId, l.amount, l.catchUp, l.accumulatedAfter, l.bookValueAfter, l.rate]);
    process.stdout.write(JSON.stringify(out));
  } finally { await pool.end(); }
})().catch((e) => { console.error(e.stack); process.exit(1); });
