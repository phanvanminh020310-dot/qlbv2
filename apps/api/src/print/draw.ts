/** Các mẫu in chạy được ở luồng riêng. Không nối cơ sở dữ liệu, để luồng phụ nạp nhanh. */
import type { buildStocktakeDoc } from '../asset/print-stocktake.ts';
import type { FontSet } from './fonts.ts';
import { render } from './render.ts';
import type { tableDoc } from './table.ts';

/** Đầu vào phải là dữ liệu thuần, không kèm hàm. */
const LAYOUTS = {
  stocktake: async () => (await import('../asset/print-stocktake.ts')).buildStocktakeDoc,
  table: async () => (await import('./table.ts')).tableDoc,
};
export type Inputs = { stocktake: Parameters<typeof buildStocktakeDoc>; table: Parameters<typeof tableDoc> };
export type AsideJob = { [K in keyof Inputs]: { layout: K; input: Inputs[K] } }[keyof Inputs] & { fonts: FontSet };
export const draw = async (job: AsideJob) => render(((await LAYOUTS[job.layout]()) as (...x: unknown[]) => object)(...job.input), Object.fromEntries(Object.entries(job.fonts).map(([k, v]) => [k, typeof v === 'string' ? v : Buffer.from(v)])) as FontSet);
