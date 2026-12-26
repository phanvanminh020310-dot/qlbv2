#!/usr/bin/env bash
# Cập nhật: sao lưu và phục hồi thử trước, dựng bản mới, bật lên; bản mới không khoẻ thì tự quay về bản cũ.
source "$(dirname "$0")/chung.sh"
[ -f .env ] || loi "Chưa cài đặt. Chạy trien-khai/cai-dat.sh"
du_khoa_khuon_mat
cu=$(sed -n 's/^QLBS_BAN=//p' .env); moi=${1:-$(date +%Y%m%d-%H%M%S)}
[ "$cu" != "$moi" ] || loi "Bản $moi đang chạy rồi"
dat() { sed -i "s/^QLBS_BAN=.*/QLBS_BAN=$1/" .env; }
bao "Dựng bản $moi (phần mềm vẫn đang chạy bình thường)"; QLBS_BAN=$moi docker compose build app
bao "Sao lưu trước khi cập nhật"; docker compose exec -T app node apps/api/scripts/sao-luu.ts "Trước khi cập nhật lên $moi" || loi "Sao lưu không đạt nên dừng cập nhật. Phần mềm vẫn chạy bản $cu."
bao "Chuyển sang bản $moi"; dat "$moi"
if docker compose up -d app && doi_khoe; then
  bao "Xong, đang chạy bản $moi"
  # Giữ bản đang chạy và bản ngay trước để quay lại khi cần.
  docker images qlbs-moi --format '{{.Tag}}' | { grep -vxF -e "$moi" -e "$cu" || true; } | while read -r t; do docker rmi "qlbs-moi:$t" >/dev/null 2>&1 || true; done
else
  docker compose logs --tail 40 app || true
  bao "Bản mới không chạy được, quay về bản $cu"; dat "$cu"; docker compose up -d app
  doi_khoe || loi "Quay về bản $cu cũng chưa chạy được. Dữ liệu vẫn còn nguyên; xem: docker compose logs app"
  loi "Cập nhật không thành công, đã quay về bản $cu. Dữ liệu không bị ảnh hưởng."
fi
