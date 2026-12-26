/** Nhận tình trạng đĩa máy chủ từ trien-khai/don-rac.sh (JSON ở đầu vào) để hiện trên trang Sao lưu. */
import { text } from 'node:stream/consumers';
import { HostSpace } from '@qlbs/contracts';
import { Live } from '../src/backup/live.ts';
import { loadConfig } from '../src/config.ts';

const cfg = loadConfig(); await new Live(cfg.databaseUrl, cfg.liveHost).put('may-chu', HostSpace.parse(JSON.parse(await text(process.stdin))));
