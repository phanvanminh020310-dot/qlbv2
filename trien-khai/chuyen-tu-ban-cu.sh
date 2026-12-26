#!/usr/bin/env bash
# Chuyển dữ liệu từ phần mềm cũ chạy trên cùng máy. Chỉ đọc bản cũ; bản mới đã dùng thật thì từ chối ghi đè.
# Thêm --ghi-de khi bản mới đã có người thử và chấp nhận bỏ các thao tác thử đó.
source "$(dirname "$0")/chung.sh"
# Thêm --bo-sung <phân hệ> để chỉ thêm dữ liệu của phân hệ mới viết xong, giữ nguyên mọi thứ đang có.
CACH=(); case "${1:-}" in --ghi-de) CACH=(--ghi-de); shift ;; --bo-sung) CACH=(--bo-sung "${2:?Cần tên phân hệ, ví dụ tai-san}"); shift 2 ;; esac
CU=${1:-qlbs-postgres}; CU_APP=${2:-qlbs-api}
bang=$(docker compose run --rm --no-deps -T -v "$PWD/tools:/app/tools:ro" app node -e "import('/app/tools/chuyen-du-lieu/nguon.ts').then(m=>console.log(m.BANG_CU.join(' ')))")
[ -n "$bang" ] || loi "Không đọc được danh sách bảng"
don() { pg 'drop database if exists qlbs_cu with (force)' || true; }
tep=$(mktemp -d); trap 'don; rm -rf "$tep"' EXIT
don; pg 'create database qlbs_cu template template0'
bao "Chép các bảng cần dùng từ $CU (chỉ đọc)"
t=(); for b in $bang; do t+=(-t "public.$b"); done
docker exec "$CU" sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges --section=pre-data --section=data "$@"' sh "${t[@]}" \
  | docker compose exec -T csdl pg_restore -U qlbs -d qlbs_cu --no-owner --no-privileges --exit-on-error
# Bản cũ chưa có phần quy định hao mòn thì thêm quy định mặc định vào bản sao tạm; bản cũ giữ nguyên.
sao() { docker compose exec -T csdl psql -U qlbs -d qlbs_cu -v ON_ERROR_STOP=1 -qAt "$@"; }
if [ "$(sao -c "select to_regclass('public.asset_depreciation_policies') is null" </dev/null)" = t ]; then
  bao "Bản cũ chưa có quy định hao mòn, dùng quy định mặc định"; sao < tools/chuyen-du-lieu/quy-dinh-hao-mon.sql
fi
bao "Chép tệp đính kèm của công việc (chỉ đọc)"
docker exec "$CU_APP" sh -c 'cd "${STORAGE_DIR:-/app/uploads}" && { [ -d tasks ] && tar -cf - tasks || tar -cf - -T /dev/null; }' | tar -xf - -C "$tep"; chmod -R a+rX "$tep"
bao "Chuyển và đối chiếu từng bảng"
KHOA_KHUON_MAT_CU=$(docker exec "$CU_APP" sh -c 'printenv BIOMETRIC_SECRET || grep -rhoE "qlbs_biometric_salt[A-Za-z0-9_]+" dist | head -n 1'); export KHOA_KHUON_MAT_CU
[ -n "$KHOA_KHUON_MAT_CU" ] || loi "Không đọc được khoá khuôn mặt của bản cũ"
docker compose run --rm -T -v "$PWD/tools:/app/tools:ro" -v "$tep:/tep-cu:ro" -e TEP_CU=/tep-cu -e KHOA_KHUON_MAT_CU app sh -c 'OLD_DATABASE_URL="${DATABASE_URL%/*}/qlbs_cu" exec node tools/chuyen-du-lieu/chay.ts "$@"' sh "${CACH[@]}" --bao-cao /du-lieu/so-quyen.json
bao "Lấy phông chữ bản in của bản cũ"; bash trien-khai/phong-chu.sh "$CU_APP" || echo "Chưa lấy được phông chữ; bản in tạm dùng phông thay thế, chạy lại: bash trien-khai/phong-chu.sh"
docker compose restart app; doi_khoe || loi "Phần mềm chưa chạy lại được"
bao "Soát khuôn mặt với ảnh đã lưu"; docker compose exec -T app node tools/chuyen-du-lieu/soat-khuon-mat.ts --sua || echo "Chưa soát được khuôn mặt; dữ liệu đã chép vẫn đủ, chạy lại lệnh soát sau"
bao "Sao lưu dữ liệu vừa chép"; docker compose exec -T app node apps/api/scripts/sao-luu.ts "Sau khi chép từ phần mềm cũ" || loi "Dữ liệu đã chép xong nhưng sao lưu chưa đạt"
bao "Xong"
