/** Sao lưu từ dòng lệnh rồi phục hồi thử. Thoát mã khác 0 nếu bản sao lưu không dùng được. */
import { Backups } from '../src/backup/service.ts';
import { loadConfig } from '../src/config.ts';
import { Settings } from '../src/settings/service.ts';

const b = new Backups(loadConfig(), new Settings(null as never), { info: console.log, error: (e, m) => console.error(m, e) }, async () => undefined);
let name = '';
const ok = await b.start('backup', 'Đang chuẩn bị', async () => { name = await b.create('thu-cong', 'Máy chủ', (process.argv[2] ?? 'Chạy từ dòng lệnh').slice(0, 200)); return `Bản ${name}. ${await b.test(name)}`; });
process.exit(ok ? 0 : 1);
