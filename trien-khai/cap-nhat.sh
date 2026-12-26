#!/usr/bin/env bash
# Cập nhật an toàn. Mọi bước dễ hỏng làm xong TRƯỚC khi đụng tới bản đang chạy:
#   dựng bản mới, sao lưu và phục hồi thử, rồi cho bản mới chạy diễn tập trên bản sao dữ liệu thật.
# Chuyển xong mà bản mới không khoẻ thì tự trả lại cả phần mềm lẫn dữ liệu đúng như lúc trước khi chuyển.
# Thêm --anh-san <bản> khi ảnh đã dựng ở máy khác rồi nạp vào đây, để máy đang có người dùng khỏi phải dựng nặng.
source "$(dirname "$0")/chung.sh"
san=''; [ "${1:-}" != --anh-san ] || { san=1; shift; [ -n "${1:-}" ] || loi "Cần tên bản, ví dụ: cap-nhat.sh --anh-san 20261227-1"; }
[ -f .env ] || loi "Chưa cài đặt. Chạy trien-khai/cai-dat.sh"
mkdir -p nhat-ky; du_khoa_khuon_mat; du_khoa_nhan_dien; du_khoa_sao_luu
cu=$(lay QLBS_BAN moi-nhat); moi=${1:-$(date +%Y%m%d-%H%M%S)} SAO=qlbs_truoc_cap_nhat CHAY=nhat-ky/compose-dang-chay.yml bat_dau=$(date +%s)
[ "$cu" != "$moi" ] || loi "Bản $moi đang chạy rồi"
if [ "$(con_trong)" -lt 6 ]; then bash trien-khai/don-rac.sh || true; [ "$(con_trong)" -ge 6 ] || loi "Đĩa còn dưới 6 GB nên chưa cập nhật. Phần mềm vẫn chạy bản $cu."; fi

anh=$(docker compose config --images csdl | grep -- '-csdl:' | sort -u)
if [ -n "$san" ]; then
  for a in $(QLBS_BAN=$moi docker compose config --images | sort -u); do docker image inspect "$a" >/dev/null 2>&1 || loi "Chưa nạp ảnh $a. Phần mềm vẫn chạy bản $cu."; done
else
  bao "Dựng bản $moi (phần mềm vẫn đang chạy bình thường)"; QLBS_BAN=$moi docker compose build app nhan-dien
  docker image inspect "$anh" >/dev/null 2>&1 || docker compose build csdl
fi
doi() { grep -oE '[0-9]+' | head -n 1; }
[ "$(docker run --rm --entrypoint postgres "$anh" -V | doi)" = "$(docker compose exec -T csdl postgres -V | doi)" ] || loi "Đời chính của PostgreSQL khác bản đang dùng, phải nâng cấp dữ liệu riêng. Phần mềm vẫn chạy bản $cu."
bao "Sao lưu và phục hồi thử"; docker compose exec -T app node apps/api/scripts/sao-luu.ts "Trước khi cập nhật lên $moi" || loi "Sao lưu không đạt nên dừng cập nhật. Phần mềm vẫn chạy bản $cu."
bao "Diễn tập bản $moi trên bản sao dữ liệu"
ra=$(QLBS_BAN=$moi docker compose run --rm --no-deps -T app node apps/api/scripts/dien-tap.ts 2>&1) || { printf '%s\n' "$ra" | tail -n 40; loi "Diễn tập không đạt nên không chuyển. Phần mềm vẫn chạy bản $cu, dữ liệu không đổi."; }
printf '%s\n' "$ra" | grep '^Diễn tập' || true; di_tru=$(printf '%s\n' "$ra" | sed -n 's/^DI_TRU=//p')

bao "Chuyển sang bản $moi"; tat=$(date +%s); docker compose stop app
ngat() { pg "select pg_terminate_backend(pid) from pg_stat_activity where datname='qlbs' and pid <> pg_backend_pid()" >/dev/null; }
giu=''
# Bản mới có đổi dữ liệu thì chụp nguyên trạng ngay lúc này, để nếu phải quay về cũng không mất một dòng nào.
if [ "${di_tru:-1}" != 0 ]; then
  ngat; if pg "drop database if exists $SAO with (force)" && pg "create database $SAO template qlbs strategy file_copy"; then giu=1; else docker compose start app; loi "Không chụp được dữ liệu trước khi chuyển. Đã bật lại bản $cu."; fi
fi
dat QLBS_BAN "$moi"
if docker compose up -d && doi_khoe; then
  dat QLBS_BAN_TRUOC "$cu"; cp docker-compose.yml $CHAY
  bao "Xong, đang chạy bản $moi. Phần mềm ngừng $(($(date +%s) - tat)) giây, cả lần cập nhật $(($(date +%s) - bat_dau)) giây."
  [ -z "$giu" ] || pg "drop database if exists $SAO with (force)" || true
  bash trien-khai/hen-gio.sh >/dev/null 2>&1 || echo "Chưa hẹn được giờ dọn rác, chạy: bash trien-khai/hen-gio.sh"
  bash trien-khai/don-rac.sh --nhanh || echo "Dọn rác chưa trọn, không ảnh hưởng bản đang chạy"
else
  docker compose logs --tail 40 app csdl || true
  bao "Bản mới không chạy được, quay về bản $cu"; docker compose stop app || true; dat QLBS_BAN "$cu"
  F=(); [ ! -f $CHAY ] || F=(-f "$CHAY" --project-directory .)
  docker compose "${F[@]}" up -d --wait csdl || true
  if [ -n "$giu" ]; then
    ngat || true; pg "drop database qlbs with (force)" && pg "alter database $SAO rename to qlbs" || loi "Chưa trả lại được dữ liệu. Bản chụp vẫn còn nguyên ở cơ sở dữ liệu $SAO, đừng xoá."
  fi
  docker compose "${F[@]}" up -d app; docker compose "${F[@]}" up -d nhan-dien 2>/dev/null || true
  doi_khoe || loi "Quay về bản $cu cũng chưa chạy được. Dữ liệu vẫn còn nguyên; xem: docker compose logs app"
  loi "Cập nhật không thành công, đã quay về bản $cu với dữ liệu đúng như trước khi chuyển."
fi
