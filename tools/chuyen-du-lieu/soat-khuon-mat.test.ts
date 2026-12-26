import { expect, it } from 'vitest';
import { LON, canhDai } from './soat-khuon-mat.ts';

it('đọc cạnh dài của ảnh từ phần đầu tệp, ảnh hỏng thì coi như không biết', () => {
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 8]), Buffer.alloc(6)]), sof = Buffer.from([0xff, 0xc0, 0, 17, 8, 0x0a, 0x00, 0x07, 0x80, 3, 0, 0, 0, 0]);
  expect(canhDai(Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof]))).toBe(2560);
  const png = Buffer.alloc(33); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(640, 16); png.writeUInt32BE(480, 20); expect(canhDai(png)).toBe(640);
  expect(canhDai(Buffer.from('khong phai anh'))).toBe(0); expect(LON).toBe(1280);
});
