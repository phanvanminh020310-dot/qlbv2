# Dùng chung cho các lệnh triển khai.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
bao() { printf '\n== %s\n' "$*"; }
loi() { printf '\nLỖI: %s\n' "$*" >&2; exit 1; }
# Đợi phần mềm báo khoẻ; tối đa 3 phút.
doi_khoe() {
  local id tt
  for _ in $(seq 1 90); do
    id=$(docker compose ps -aq app); tt=$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || true)
    [ "$tt" = healthy ] && return 0
    # Cứ bật lên lại sập thì khỏi đợi hết giờ.
    [ "$(docker inspect -f '{{.RestartCount}}' "$id" 2>/dev/null || echo 0)" -ge 4 ] && return 1
    sleep 2
  done
  return 1
}
# Mỗi lúc chỉ một lệnh triển khai được chạy.
exec 9>.dang-chay; flock -n 9 || loi "Đang có lệnh triển khai khác chạy"
# Khoá để phần mềm gọi dịch vụ nhận diện; mất thì tạo lại, không ảnh hưởng dữ liệu.
du_khoa_nhan_dien() { grep -q '^NHAN_DIEN_KHOA=.' .env || printf 'NHAN_DIEN_KHOA=%s\n' "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" >> .env; }
# Khoá mã hoá khuôn mặt: chỉ tạo khi chưa có, không bao giờ đổi. Mất khoá này là phải chụp lại toàn bộ khuôn mặt.
du_khoa_khuon_mat() {
  grep -q '^KHOA_KHUON_MAT=.' .env && return 0
  printf 'KHOA_KHUON_MAT=%s\n' "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" >> .env
  bao "Đã tạo khoá mã hoá khuôn mặt trong .env. Hãy cất một bản tệp .env ở nơi khác: mất khoá là phải chụp lại khuôn mặt."
}
