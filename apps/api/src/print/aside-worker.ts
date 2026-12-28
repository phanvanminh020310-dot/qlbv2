/** Luồng dựng bản in dài. Chỉ nhận dữ liệu và trả tệp PDF, không nối cơ sở dữ liệu. */
import { parentPort, workerData } from 'node:worker_threads';
import { draw, type AsideJob } from './draw.ts';

parentPort!.postMessage(await draw(workerData as AsideJob));
