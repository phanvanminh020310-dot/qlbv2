/** Công việc được giao: trạng thái, ai làm được gì, việc lặp lại. */
export type TaskState = 'DRAFT' | 'NEW' | 'DOING' | 'PAUSED' | 'SENT' | 'DECLINED' | 'DONE' | 'CANCELLED';
export const TASK_STATES: Record<TaskState, string> = { DRAFT: 'Nháp', NEW: 'Mới giao', DOING: 'Đang làm', PAUSED: 'Tạm hoãn', SENT: 'Chờ duyệt', DECLINED: 'Bị từ chối', DONE: 'Đã xong', CANCELLED: 'Đã huỷ' };
export type TaskLevel = 'NORMAL' | 'HIGH' | 'URGENT';
export const TASK_LEVELS: Record<TaskLevel, string> = { NORMAL: 'Bình thường', HIGH: 'Quan trọng', URGENT: 'Gấp' };
/** Việc chưa kết thúc và đã giao đi. */
export const TASK_OPEN: TaskState[] = ['NEW', 'DOING', 'PAUSED', 'SENT', 'DECLINED'];
export const taskOpen = (s: TaskState) => TASK_OPEN.includes(s);

export type TaskAct = 'give' | 'start' | 'decline' | 'pause' | 'send' | 'finish' | 'approve' | 'back' | 'cancel' | 'reopen';
/** `why`: phải ghi lý do. `by`: người làm hoặc người giao (gồm người duyệt, người quản lý đơn vị). */
export const TASK_ACTS: Record<TaskAct, { from: TaskState[]; to: TaskState; by: 'doer' | 'boss' | 'both'; why?: boolean; label: string }> = {
  give: { from: ['DRAFT', 'DECLINED'], to: 'NEW', by: 'boss', label: 'Giao việc' },
  start: { from: ['NEW', 'PAUSED'], to: 'DOING', by: 'doer', label: 'Bắt đầu làm' },
  send: { from: ['NEW', 'DOING'], to: 'SENT', by: 'doer', label: 'Gửi kết quả' },
  finish: { from: ['NEW', 'DOING', 'PAUSED'], to: 'DONE', by: 'doer', label: 'Đã làm xong' },
  approve: { from: ['SENT'], to: 'DONE', by: 'boss', label: 'Duyệt xong' },
  back: { from: ['SENT'], to: 'DOING', by: 'boss', why: true, label: 'Yêu cầu làm lại' },
  decline: { from: ['NEW'], to: 'DECLINED', by: 'doer', why: true, label: 'Từ chối nhận' },
  pause: { from: ['NEW', 'DOING'], to: 'PAUSED', by: 'both', why: true, label: 'Tạm hoãn' },
  reopen: { from: ['DONE', 'CANCELLED'], to: 'DOING', by: 'boss', why: true, label: 'Mở lại' },
  cancel: { from: ['DRAFT', 'NEW', 'DOING', 'PAUSED', 'SENT', 'DECLINED'], to: 'CANCELLED', by: 'boss', why: true, label: 'Huỷ việc' },
};
export interface TaskPeople { assigneeId: number | null; assignerId: number | null; reviewerId: number | null }
/** Việc tự đặt cho mình thì tự báo xong. Việc người khác giao thì luôn phải có người khác duyệt. */
export const selfRun = (t: TaskPeople) => t.assigneeId !== null && t.assigneeId === (t.reviewerId ?? t.assignerId) && (t.assignerId === null || t.assignerId === t.assigneeId);
/** Những việc người này làm được lúc này. `runs`: có quyền giao việc ở đơn vị của việc đó. */
export function taskActs(t: TaskPeople & { state: TaskState }, me: number, runs: boolean): TaskAct[] {
  const doer = t.assigneeId === me, boss = runs || t.assignerId === me || t.reviewerId === me, self = selfRun(t);
  return (Object.keys(TASK_ACTS) as TaskAct[]).filter((a) => {
    const r = TASK_ACTS[a]; if (!r.from.includes(t.state)) return false; if (r.by === 'doer' ? !doer : r.by === 'boss' ? !boss : !doer && !boss) return false;
    if (a === 'give') return t.assigneeId !== null; if (a === 'send') return !self; if (a === 'finish') return self; if (a === 'decline') return !self;
    return (a !== 'approve' && a !== 'back') || !doer || self;
  });
}
/** Quá hạn: chưa gửi kết quả khi tới hạn, hoặc gửi sau hạn. Chờ người khác duyệt lâu không tính vào người làm. */
export const taskLate = (t: { state: TaskState; dueAt: string | Date | null; sentAt?: string | Date | null }, now = Date.now()) => { if (!t.dueAt || !taskOpen(t.state)) return false; return new Date(t.dueAt).getTime() < (t.state === 'SENT' && t.sentAt ? new Date(t.sentAt).getTime() : now); };

export interface TaskRepeat { every: 'DAY' | 'WEEK' | 'MONTH'; step: number; until: string | null; /** Ngày gốc trong tháng, để việc ngày 31 không trôi dần về ngày 28. */ dom?: number }
export const repeatText = (r: TaskRepeat) => { const u = { DAY: 'ngày', WEEK: 'tuần', MONTH: 'tháng' }[r.every]; return `${r.step === 1 ? (r.every === 'DAY' ? 'Hằng ngày' : `Hằng ${u}`) : `${r.step} ${u} một lần`}`; };
const VN = 7 * 3_600_000;
/** Hạn của lần sau, tính theo giờ Việt Nam. Xong trễ nhiều kỳ thì nhảy tới kỳ còn ở phía trước. */
export function nextDue(base: Date, r: TaskRepeat, now = Date.now()): Date | null {
  const b = new Date(base.getTime() + VN), step = Math.max(1, Math.floor(r.step) || 1), dom = r.dom ?? b.getUTCDate(); let d = b;
  for (let k = 1; k <= 4000; k++) {
    d = new Date(b); if (r.every === 'MONTH') { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k * step); d.setUTCDate(Math.min(dom, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); } else d.setUTCDate(d.getUTCDate() + k * step * (r.every === 'WEEK' ? 7 : 1));
    if (r.until && d.toISOString().slice(0, 10) > r.until) return null; if (d.getTime() - VN > now) return new Date(d.getTime() - VN);
  }
  return null;
}
const share = (a: number, b: number) => (b > 0 ? a / b : null);
export interface TaskCount { given: number; cancelled: number; done: number; onTime: number; dueDone: number; sent: number; returned: number }
/** Điểm = 50% đúng hạn + 30% hoàn thành + 20% không phải làm lại, như phần mềm cũ. */
export function taskScore(x: TaskCount) {
  const finish = share(x.done, x.given - x.cancelled), onTime = share(x.onTime, x.dueDone), back = share(x.returned, x.sent);
  return { finish, onTime, back, score: finish === null ? null : Math.round((50 * (onTime ?? finish) + 30 * finish + 20 * (1 - (back ?? 0))) * 10) / 10 };
}
