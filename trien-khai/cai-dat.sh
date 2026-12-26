#!/usr/bin/env bash
# Cài lần đầu: tạo mật khẩu ngẫu nhiên, dựng và bật phần mềm. Chạy lại không làm mất gì.
# Thêm --anh-san khi ảnh đã dựng ở máy khác rồi nạp vào đây, để máy đang có người dùng khỏi phải dựng nặng.
source "$(dirname "$0")/chung.sh"
if [ ! -f .env ]; then
  ( umask 077; cat > .env <<ENV
CSDL_MAT_KHAU=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
QLBS_TEN=${QLBS_TEN:-qlbs-moi}
QLBS_DIA_CHI=${QLBS_DIA_CHI:-127.0.0.1}
QLBS_CONG=${QLBS_CONG:-4200}
QLBS_BAN=${QLBS_BAN:-moi-nhat}
# Đổi thành true khi đã có HTTPS.
COOKIE_SECURE=false
ENV
  )
  bao "Đã tạo .env với mật khẩu cơ sở dữ liệu ngẫu nhiên"
fi
du_khoa_khuon_mat; du_khoa_nhan_dien; du_khoa_sao_luu
if [ "${1:-}" = --anh-san ]; then
  for a in $(docker compose config --images | sort -u); do docker image inspect "$a" >/dev/null 2>&1 || loi "Chưa nạp ảnh $a"; done
  bao "Bật phần mềm từ ảnh có sẵn"; docker compose up -d --no-build
else
  bao "Dựng phần mềm"; docker compose build
  bao "Bật phần mềm"; docker compose up -d
fi
doi_khoe || { docker compose logs --tail 40 app; loi "Phần mềm chưa chạy được, xem nhật ký ở trên"; }
mkdir -p nhat-ky; cp docker-compose.yml nhat-ky/compose-dang-chay.yml
bash trien-khai/hen-gio.sh || echo "Chưa hẹn được giờ dọn rác, chạy lại: bash trien-khai/hen-gio.sh"
bao "Xong. $(docker compose port app 4000)"
