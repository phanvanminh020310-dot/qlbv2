#!/usr/bin/env bash
# Lấy phông Times New Roman gốc mà bệnh viện đã tải lên phần mềm cũ (chỉ đọc) đưa vào phần mềm này. Chạy lại không sao.
source "$(dirname "$0")/chung.sh"
CU_APP=${1:-qlbs-api}; tam=$(mktemp -d); trap 'rm -rf "$tam"' EXIT
docker exec "$CU_APP" sh -c 'cd "${STORAGE_DIR:-/app/uploads}" && { [ -d fonts ] && tar -cf - fonts || tar -cf - -T /dev/null; }' | tar -xf - -C "$tam"; chmod -R a+rX "$tam"
docker compose run --rm --no-deps -T -v "$tam:/phong:ro" app node apps/api/scripts/phong-chu.ts /phong/fonts
