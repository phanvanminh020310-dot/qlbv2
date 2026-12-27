import { NAV } from './nav.ts';

/** Địa chỉ của phần mềm cũ mà mọi người đã lưu dấu trang, gửi cho nhau. Tên miền giữ nguyên nên các địa chỉ này còn được mở.
 *  Dòng cụ thể đứng trước dòng chung. Mã số trong địa chỉ cũ không dùng lại vì danh sách ở đây đánh số khác. */
const MAP: [old: string, now: string][] = [
  ['/login', '/'], ['/dashboard', '/'], ['/thong-bao', '/'], ['/ca-nhan', '/tai-khoan'],
  ['/lich-truc/lich-hoc', '/lich-kham/lich-hoc'], ['/lich-truc/yeu-cau', '/lich-kham/doi-lich'], ['/lich-truc/danh-muc', '/lich-kham/phong-ca'], ['/lich-truc/theo-doi-xac-thuc', '/lich-kham/may-phong'], ['/lich-truc', '/lich-kham'],
  ['/cham-cong-truc/danh-muc', '/cham-cong/thiet-lap'], ['/cham-cong-truc', '/cham-cong'],
  ['/tai-san/khau-hao', '/tai-san/hao-mon'], ['/tai-san/bao-tri', '/tai-san/bao-duong'], ['/tai-san/nghiep-vu', '/tai-san/chung-tu'], ['/tai-san/danh-muc', '/tai-san/thiet-lap'], ['/tai-san/so-quan-ly', '/tai-san/thiet-lap'], ['/tai-san', '/tai-san'],
  ['/ho-so-benh-an/quy-trinh', '/benh-an/quy-trinh'], ['/ho-so-benh-an', '/benh-an'],
  ['/cong-viec', '/cong-viec'],
  ['/bao-cao/quan-so', '/bao-cao/quan-so'], ['/bao-cao/nhap-lieu', '/bao-cao'], ['/bao-cao/tuy-bien', '/bao-cao'],
  ['/quan-tri/nguoi-dung', '/quan-tri/nhan-su'], ['/quan-tri/khoa-phong', '/quan-tri/don-vi'], ['/quan-tri/chuc-danh', '/quan-tri/danh-muc'], ['/quan-tri/chuc-vu', '/quan-tri/danh-muc'], ['/quan-tri/loai-nhan-vien', '/quan-tri/danh-muc'], ['/quan-tri/ma-icd10', '/bhyt/icd'], ['/quan-tri/kiosk-khan-cap', '/lich-kham/may-phong'], ['/quan-tri/tac-vu', '/quan-tri/sao-luu'],
];
/** Nơi mới của một địa chỉ cũ; `null` khi không phải địa chỉ cũ. */
export function newPath(path: string): string | null {
  const p = path.replace(/\/+$/, '') || '/'; if (NAV.some((m) => m.items.some((i) => i.to === p))) return null;
  return MAP.find(([old]) => p === old || p.startsWith(`${old}/`))?.[1] ?? null;
}
