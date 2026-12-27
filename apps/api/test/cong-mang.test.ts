import { expect, it } from 'vitest';
import { gatewayOf, loadConfig } from '../src/config.ts';

const HEAD = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n';
it('đọc đúng cổng mạng để tin địa chỉ do máy đứng trước gửi', () => {
  expect(gatewayOf(() => `${HEAD}eth0\t000014AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\neth1\t00000000\t010015AC\t0003\t0\t0\t0\t00000000\t0\t0\t0\n`)).toBe('172.21.0.1');
});
it('không có cổng mạng thì báo ngay, không âm thầm ghi sai địa chỉ', () => {
  expect(() => gatewayOf(() => HEAD)).toThrow(/không tìm thấy cổng mạng/);
  expect(() => gatewayOf(() => { throw new Error('ENOENT'); })).toThrow(/không tìm thấy cổng mạng/);
});
it('địa chỉ ghi thẳng thì giữ nguyên, không đặt thì không tin ai', () => {
  expect(loadConfig({ TRUST_PROXY: '10.0.0.5' }).trustProxy).toBe('10.0.0.5'); expect(loadConfig({}).trustProxy).toBe(false);
});
