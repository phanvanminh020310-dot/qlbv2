import { expect, it } from 'vitest';
import { locate } from '../src/lib/nav.ts';

it('trang con sáng đúng mục của trang cha', () => {
  for (const [path, to] of [['/pttt', '/pttt'], ['/pttt/lap-phieu', '/pttt'], ['/pttt/12/sua', '/pttt'], ['/pttt/tong-hop', '/pttt/tong-hop'], ['/tai-san/kiem-ke/12/quet', '/tai-san/kiem-ke']] as const) expect([path, locate(path)?.item.to]).toEqual([path, to]);
  expect(locate('/khong-co')).toBeNull();
});
