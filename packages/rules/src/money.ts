/** Đọc số tiền bằng chữ như trên chứng từ kế toán: linh, mốt, tư, lăm, không trăm. */
const DIGIT = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
function triple(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10, out: string[] = [];
  if (h || full) out.push(DIGIT[h]!, 'trăm');
  if (t === 0) { if (u && (h || full)) out.push('linh'); } else if (t === 1) out.push('mười'); else out.push(DIGIT[t]!, 'mươi');
  if (u) out.push(u === 1 && t > 1 ? 'mốt' : u === 4 && t > 1 ? 'tư' : u === 5 && t > 0 ? 'lăm' : DIGIT[u]!);
  return out.join(' ');
}
function million(n: number, full: boolean): string {
  const out: string[] = []; for (const [g, unit] of [[Math.floor(n / 1e6), ' triệu'], [Math.floor((n % 1e6) / 1000), ' nghìn'], [n % 1000, '']] as const) if (g) out.push(triple(g, full || out.length > 0) + unit);
  return out.join(' ');
}
function read(n: number, full: boolean): string { if (n < 1e9) return million(n, full); const low = n % 1e9, head = `${read(Math.floor(n / 1e9), full)} tỷ`; return low ? `${head} ${million(low, true)}` : head; }
export const numberWords = (v: number) => { const n = Math.floor(Math.abs(v || 0)); return n === 0 ? 'không' : read(n, false); };
export const moneyWords = (v: number) => { const s = `${numberWords(Math.round(v || 0))} đồng`; return v < 0 ? `Âm ${s}` : s.charAt(0).toUpperCase() + s.slice(1); };
export const money = (v: number) => Math.round(v || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
