/**
 * Dựng bản in dài, PDF hoặc Excel, ở luồng riêng để phần mềm vẫn trả lời người khác trong lúc chờ: bản kiểm kê cả nghìn máy mất vài giây.
 * Mỗi lúc chỉ dựng một bản, có mức bộ nhớ riêng nên bản in quá dài không kéo sập phần mềm. Bản ngắn dựng tại chỗ cho nhanh.
 */
import { Worker } from 'node:worker_threads';
import { AppError } from '../lib/errors.ts';
import { draw, type AsideJob, type Inputs } from './draw.ts';
import { fontSet } from './fonts.ts';

const LONG = 120, LIMIT = 180_000, tooLong = (job: AsideJob) => new AppError(422, job.layout.endsWith('Xlsx') ? 'Tệp Excel quá lớn. Lọc bớt khoa, nhóm hoặc khoảng ngày rồi tải lại.' : 'Bản in quá dài. Lọc bớt khoa, nhóm hoặc khoảng ngày, hoặc tải Excel.');
let last: Promise<unknown> = Promise.resolve();
const run = (job: AsideJob) => new Promise<Buffer>((ok, fail) => {
  const w = new Worker(new URL('./aside-worker.ts', import.meta.url), { workerData: job, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } }), timer = setTimeout(() => { fail(tooLong(job)); void w.terminate(); }, LIMIT), done = (f: () => void) => { clearTimeout(timer); f(); };
  w.once('message', (x: Uint8Array) => done(() => ok(Buffer.from(x.buffer, x.byteOffset, x.byteLength))));
  w.once('error', (e: NodeJS.ErrnoException) => done(() => fail(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooLong(job) : e))); w.once('exit', () => done(() => fail(new Error('Luồng dựng bản in dừng giữa chừng'))));
});

/** `rows` là số dòng của bản in, dùng để chọn dựng tại chỗ hay ở luồng riêng. */
export async function drawAside<K extends keyof Inputs>(layout: K, rows: number, ...input: Inputs[K]): Promise<Buffer> {
  const job = { layout, input, fonts: await fontSet() } as AsideJob; if (rows < LONG) return draw(job);
  const mine = last.then(() => run(job)); last = mine.catch(() => undefined); return mine;
}
