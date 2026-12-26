#!/usr/bin/env bash
# Chép dữ liệu từ phần mềm cũ chạy trên cùng máy. Chỉ đọc bản cũ; bản mới đã dùng thật thì từ chối ghi đè.
source "$(dirname "$0")/chung.sh"
CU=${1:-qlbs-postgres}
bang=$(docker compose run --rm --no-deps -T app node -e "import('/app/tools/chuyen-du-lieu/nguon.ts').then(m=>console.log(m.BANG.map(b=>b.ten).join(' ')))")
[ -n "$bang" ] || loi "Không đọc được danh sách bảng"
pg() { docker compose exec -T csdl psql -U qlbs -d postgres -v ON_ERROR_STOP=1 -qAt -c "$1"; }
don() { pg 'drop database if exists qlbs_cu with (force)' || true; }
trap don EXIT
don; pg 'create database qlbs_cu template template0'
bao "Chép các bảng cần dùng từ $CU (chỉ đọc)"
t=(); for b in $bang; do t+=(-t "public.$b"); done
docker exec "$CU" sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges --section=pre-data --section=data "$@"' sh "${t[@]}" \
  | docker compose exec -T csdl pg_restore -U qlbs -d qlbs_cu --no-owner --no-privileges --exit-on-error
bao "Chuyển và đối chiếu từng bảng"
docker compose run --rm -T app sh -c 'OLD_DATABASE_URL="${DATABASE_URL%/*}/qlbs_cu" exec node tools/chuyen-du-lieu/chay.ts'
docker compose restart app; doi_khoe || loi "Phần mềm chưa chạy lại được"
bao "Sao lưu dữ liệu vừa chép"; docker compose exec -T app node apps/api/scripts/sao-luu.ts "Sau khi chép từ phần mềm cũ" || loi "Dữ liệu đã chép xong nhưng sao lưu chưa đạt"
bao "Xong"
