/**
 * Nói chuyện với dịch vụ sao lưu liên tục (csdl/sao-luu.sh) và nơi ghi tình trạng máy chủ.
 * Bảng `van_hanh` nằm ở cơ sở dữ liệu `postgres`, ngoài dữ liệu bệnh viện, nên phục hồi dữ liệu không làm sai trạng thái.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { LiveBackup } from '@qlbs/contracts';
import { CleanRun, HostSpace } from '@qlbs/contracts';
import { AppError } from '../lib/errors.ts';
import { withClient, withDb } from './pg.ts';

type Row = { khoa: string; gia_tri: Record<string, unknown>; luc: Date };
type Result = { ok: boolean; giay: number; loi: string };
type Info = { backup?: { label: string; type: string; timestamp: { stop: number } }[] }[];
const DAY = 86_400_000;
const vn = (t: Date) => `${new Date(t.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ')}+07`;

export class Live {
  private readonly url: string; private readonly host: string;
  constructor(databaseUrl: string, host: string) { this.url = withDb(databaseUrl, 'postgres'); this.host = host; }
  get on() { return this.host !== ''; }
  private table = (c: pg.Client) => c.query('create unlogged table if not exists van_hanh(khoa text primary key, gia_tri jsonb not null, luc timestamptz not null default now())');
  async put(key: string, value: object) {
    await withClient(this.url, async (c) => { await this.table(c); await c.query('insert into van_hanh(khoa, gia_tri) values ($1, $2) on conflict (khoa) do update set gia_tri = excluded.gia_tri, luc = now()', [key, JSON.stringify(value)]); });
  }
  private async rows(c: pg.Client): Promise<Map<string, Row>> {
    if (!(await c.query<{ t: string | null }>(`select to_regclass('van_hanh')::text t`)).rows[0]!.t) return new Map();
    return new Map((await c.query<Row>('select khoa, gia_tri, luc from van_hanh')).rows.map((r) => [r.khoa, r]));
  }
  async read(now = Date.now()): Promise<{ live: LiveBackup | null; host: HostSpace | null; clean: CleanRun | null }> {
    return withClient(this.url, async (c) => {
      const rows = await this.rows(c), space = HostSpace.safeParse(rows.get('may-chu')?.gia_tri), host = space.success ? space.data : null, swept = CleanRun.safeParse(rows.get('don-dep')?.gia_tri), clean = swept.success ? swept.data : null;
      if (!this.on) return { live: null, host, clean };
      const { rows: [a] } = await c.query<{ mode: string; ok: Date | null; bad: Date | null }>(`select current_setting('archive_mode') mode, last_archived_time ok, last_failed_time bad from pg_stat_archiver`);
      const store = rows.get('kho'), last = rows.get('sao-luu')?.gia_tri as Result | undefined, drill = rows.get('dien-tap'), d = drill?.gia_tri as Result | undefined;
      const copies = ((store?.gia_tri.info ?? []) as Info).flatMap((s) => s.backup ?? []).sort((x, y) => x.timestamp.stop - y.timestamp.stop), newest = copies.at(-1)?.timestamp.stop ?? 0;
      const stuck = !!a!.bad && (!a!.ok || a!.bad > a!.ok) && now - a!.bad.getTime() < DAY;
      const problem = a!.mode !== 'on' ? 'Cơ sở dữ liệu chưa bật ghi nhật ký thay đổi.' : stuck ? 'Nhật ký thay đổi không sang được kho sao lưu.' : !store || now - store.luc.getTime() > 75 * 60_000 ? 'Dịch vụ sao lưu liên tục không trả lời.'
        : last && !last.ok ? `Lần sao lưu liên tục gần nhất bị lỗi. ${last.loi}` : !copies.length ? 'Đang tạo bản đầu tiên.' : now / 1000 - newest > 26 * 3600 ? 'Hơn một ngày chưa có bản mới.' : d && !d.ok ? `Diễn tập phục hồi gần nhất không đạt. ${d.loi}` : '';
      return { host, clean, live: {
        from: copies[0] ? new Date(copies[0].timestamp.stop * 1000).toISOString() : null, to: !copies.length ? null : stuck ? a!.ok?.toISOString() ?? null : new Date(now).toISOString(),
        copies: copies.length, bytes: Number(store?.gia_tri.byte ?? 0), lastAt: newest ? new Date(newest * 1000).toISOString() : null, problem, waiting: !copies.length && !stuck && !(last && !last.ok),
        drill: drill && d ? { at: drill.luc.toISOString(), ok: d.ok } : null,
      } };
    });
  }
  /** Dựng dữ liệu đúng thời điểm ở dịch vụ kia, giao địa chỉ cho `use` chép ra, xong thì dọn. */
  async at<T>(moment: Date, use: (url: string) => Promise<T>): Promise<T> {
    const { live } = await this.read();
    if (!live?.from || !live.to) throw new AppError(400, 'Sao lưu liên tục chưa sẵn sàng');
    if (moment.toISOString() < live.from || moment.toISOString() > live.to) throw new AppError(400, 'Chỉ lấy lại được dữ liệu trong khoảng đang giữ');
    const id = randomUUID(); await this.put('yeu-cau', { id, moc: vn(moment), tt: 'cho' });
    try {
      for (let i = 0; ; i++) {
        await new Promise((r) => setTimeout(r, 2_000));
        const r = await withClient(this.url, (c) => this.rows(c)).then((m) => m.get('yeu-cau')?.gia_tri as { id: string; tt: string; loi?: string } | undefined);
        if (!r || r.id !== id) throw new Error('Yêu cầu bị thay bằng một yêu cầu khác');
        if (r.tt === 'san-sang') break;
        if (r.tt === 'loi') throw new Error(`Không dựng lại được dữ liệu. ${r.loi ?? ''}`);
        if (r.tt === 'cho' && i > 300) throw new Error('Dịch vụ sao lưu liên tục không trả lời');
        if (i > 900) throw new Error('Dựng lại dữ liệu quá lâu');
      }
      return await use(this.host);
    } finally { await this.put('yeu-cau', { id, moc: '', tt: 'xong' }).catch(() => undefined); }
  }
}
