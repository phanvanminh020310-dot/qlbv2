/** Lịch và cách giữ bản sao lưu, mang nguyên từ phần mềm cũ. Giờ Việt Nam, không có giờ mùa hè. */
const VN = 7 * 3_600_000, DAY = 86_400_000;
export type BackupKind = 'tu-dong' | 'thu-cong' | 'truoc-phuc-hoi' | 'tai-len' | 'thoi-diem';
export interface Kept { name: string; kind: BackupKind; at: number }
export interface Retention { last: number; daily: number; weekly: number; monthly: number }

/** Mốc sao lưu gần nhất đã qua. Máy tắt đúng giờ thì lúc bật lại vẫn biết là còn thiếu. */
export function lastSlot(now: number, time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const slot = Math.floor((now + VN) / DAY) * DAY + (h * 60 + m) * 60_000 - VN;
  return slot <= now ? slot : slot - DAY;
}
/** Tên các bản được giữ. Bản tải lên và bản trước phục hồi không chiếm chỗ của bản tự động. */
export function keepBackups(all: Kept[], p: Retention): Set<string> {
  const sorted = [...all].sort((a, b) => b.at - a.at), regular = sorted.filter((b) => b.kind === 'tu-dong' || b.kind === 'thu-cong');
  const last = Math.max(1, p.last), keep = new Set([...sorted.slice(0, last), ...regular.slice(0, last)].map((b) => b.name));
  const day = (t: number) => Math.floor((t + VN) / DAY);
  const tiers: [number, (t: number) => string][] = [
    [p.daily, (t) => String(day(t))],
    [p.weekly, (t) => String(Math.floor((day(t) + 3) / 7))], // 1/1/1970 là thứ Năm, tuần bắt đầu thứ Hai
    [p.monthly, (t) => new Date(t + VN).toISOString().slice(0, 7)],
  ];
  for (const [limit, key] of tiers) {
    const seen = new Set<string>();
    for (const b of regular) { const k = key(b.at); if (seen.has(k)) continue; if (seen.size >= limit) break; seen.add(k); keep.add(b.name); }
  }
  return keep;
}
