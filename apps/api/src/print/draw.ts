/** Các mẫu in chạy được ở luồng riêng. Không nối cơ sở dữ liệu, để luồng phụ nạp nhanh. */
import type { buildStocktakeXlsx } from '../asset/print-stocktake-xlsx.ts';
import type { buildStocktakeDoc } from '../asset/print-stocktake.ts';
import type { FontSet } from './fonts.ts';
import { render } from './render.ts';
import type { printXlsx, tableDoc } from './table.ts';

/** Đầu vào phải là dữ liệu thuần, không kèm hàm. Mẫu PDF trả bản khai pdfmake, mẫu Excel trả luôn tệp. */
const LAYOUTS = {
  stocktake: async () => (await import('../asset/print-stocktake.ts')).buildStocktakeDoc,
  stocktakeXlsx: async () => (await import('../asset/print-stocktake-xlsx.ts')).buildStocktakeXlsx,
  table: async () => (await import('./table.ts')).tableDoc,
  tableXlsx: async () => (await import('./table.ts')).printXlsx,
};
export type Inputs = { stocktake: Parameters<typeof buildStocktakeDoc>; stocktakeXlsx: Parameters<typeof buildStocktakeXlsx>; table: Parameters<typeof tableDoc>; tableXlsx: Parameters<typeof printXlsx> };
export type AsideJob = { [K in keyof Inputs]: { layout: K; input: Inputs[K] } }[keyof Inputs] & { fonts: FontSet };
export async function draw(job: AsideJob): Promise<Buffer> {
  const out = await ((await LAYOUTS[job.layout]()) as (...x: unknown[]) => object | Promise<object>)(...job.input);
  return Buffer.isBuffer(out) ? out : render(out, Object.fromEntries(Object.entries(job.fonts).map(([k, v]) => [k, typeof v === 'string' ? v : Buffer.from(v)])) as FontSet);
}
