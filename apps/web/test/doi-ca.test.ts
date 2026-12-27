import { describe, expect, it } from 'vitest';
import { fixedHint } from '../src/lib/duty.ts';

// 27/12/2026 07:30 giờ Việt Nam, ca hành chính bắt đầu 06:30.
const now = Date.parse('2026-12-27T07:30:00+07:00'), at = (day: string, startTime = '06:30', who = [1]) => ({ day, startTime, start: Date.parse(`${day}T${startTime}:00+07:00`), who });
const mine = (start: number, id: number) => start > now && id === 1, hint = (posts: ReturnType<typeof at>[], locked = true, keeper = true) => fixedHint(posts, locked, mine, keeper, now);

describe('Câu hướng dẫn ở ô lịch không sửa thẳng được', () => {
  it('ca hôm nay đã bắt đầu thì không bảo bấm Đổi, dù lịch đã chốt', () => { const s = hint([at('2026-12-27')])!; expect(s).toContain('đã bắt đầu lúc 06:30'); expect(s).not.toContain('Bấm nút Đổi'); });
  it('ca ngày trước', () => { expect(hint([at('2026-12-26')])).toBe('Ca đã qua nên không đổi được nữa.'); expect(hint([at('2026-12-26')], false)).toBe('Ca đã qua nên không đổi được nữa.'); });
  it('chỉ bảo bấm Đổi khi có nút Đổi', () => { expect(hint([at('2026-12-28')])).toContain('Bấm nút Đổi cạnh tên bác sĩ'); expect(hint([at('2026-12-27'), at('2026-12-27', '13:30')])).toContain('Bấm nút Đổi'); });
  it('sáng là người khoa mình đã khám, chiều là người khoa khác', () => { expect(hint([at('2026-12-27'), at('2026-12-27', '13:30', [2])])).toContain('chỉ đổi được bác sĩ khoa mình'); });
  it('bác sĩ xem ca của mình thì được chỉ tới nút Nhờ đổi', () => { const s = hint([at('2026-12-28')], true, false)!; expect(s).toContain('bấm Nhờ đổi'); expect(s).not.toContain('chọn người thay, người điều hành'); });
  it('ô còn trống trong lịch đã chốt', () => { expect(hint([at('2026-12-28', '06:30', [])])).toContain('không xếp thêm được'); });
  it('lịch chưa chốt, ca chưa tới thì không cần nhắc; phòng không mở thì thôi', () => { expect(hint([at('2026-12-28')], false)).toBeNull(); expect(hint([])).toBeNull(); });
});
