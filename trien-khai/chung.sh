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
    sleep 2
  done
  return 1
}
# Mỗi lúc chỉ một lệnh triển khai được chạy.
exec 9>.dang-chay; flock -n 9 || loi "Đang có lệnh triển khai khác chạy"
