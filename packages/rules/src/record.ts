/** Phiếu đề nghị sửa hồ sơ bệnh án: các bước ký theo quy trình bệnh viện tự đặt. */
export type RecordState = 'WAIT' | 'RETURNED' | 'DONE' | 'CANCELLED';
export const RECORD_STATES: Record<RecordState, string> = { WAIT: 'Đang ký', RETURNED: 'Bị trả lại', DONE: 'Đã xong', CANCELLED: 'Đã huỷ' };
/** REQUESTER là chính người đề nghị; SIGNERS là người giữ vai trò được chọn (theo phạm vi khoa của vai trò) hoặc người chỉ định. */
export interface SignStep { key: string; name: string; title: string; ask: string; who: 'REQUESTER' | 'SIGNERS'; roles: string[]; people: number[]; canReturn: boolean; needNote: boolean }
export const isOpen = (s: RecordState) => s === 'WAIT' || s === 'RETURNED';
/** Sửa được khi chưa ai ký, tức là phiếu mới hoặc vừa bị trả lại. */
export const canEditRecord = (r: { state: RecordState; step: number }) => isOpen(r.state) && r.step === 0;
/** Người đề nghị tự rút về để sửa khi bước sau chưa ai ký. */
export const canRecall = (r: { state: RecordState; step: number }, steps: SignStep[]) => r.state === 'WAIT' && r.step === 1 && steps[0]?.who === 'REQUESTER';
export function stepProblem(steps: SignStep[]): string | null {
  if (!steps.length) return 'Quy trình cần ít nhất một bước'; if (new Set(steps.map((s) => s.key)).size !== steps.length) return 'Hai bước trùng mã';
  if (steps.slice(1).some((s) => s.who === 'REQUESTER')) return 'Người đề nghị chỉ ký ở bước đầu'; const x = steps.find((s) => s.who === 'SIGNERS' && !s.roles.length && !s.people.length); return x ? `Bước "${x.name}" chưa có ai ký` : null;
}
/** Số ngày đã chờ, tính tròn xuống. */
export const waited = (since: string | Date, now = Date.now()) => Math.max(0, Math.floor((now - new Date(since).getTime()) / 86_400_000));
/** Quy trình dùng khi bệnh viện chưa đặt quy trình nào. */
const step = (key: string, name: string, title: string, ask: string, roles: string[]): SignStep => ({ key, name, title, ask, who: roles.length ? 'SIGNERS' : 'REQUESTER', roles, people: [], canReturn: roles.length > 0, needNote: false });
export const DEFAULT_FLOW: SignStep[] = [
  step('DE_NGHI', 'Người đề nghị ký', 'Người đề nghị', 'Tôi xác nhận nội dung đề nghị trên là đúng.', []),
  step('KE_HOACH', 'Kế hoạch tổng hợp duyệt', 'Phòng Kế hoạch tổng hợp', 'Đồng ý cho sửa hồ sơ theo nội dung trên.', ['KE_HOACH', 'DIEU_HANH']),
  step('BAO_HIEM', 'Bảo hiểm y tế xác nhận', 'Bộ phận Bảo hiểm y tế', 'Đã kiểm tra hồ sơ bảo hiểm liên quan và đồng ý cho sửa.', ['BAO_HIEM', 'DIEU_HANH']),
  step('TAI_CHINH', 'Tài chính xác nhận', 'Tài chính', 'Đã huỷ thanh toán liên quan đến hồ sơ này.', ['TAI_CHINH', 'DIEU_HANH']),
];
