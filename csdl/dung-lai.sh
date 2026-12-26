#!/usr/bin/env bash
# Dựng lại toàn bộ dữ liệu PostgreSQL từ kho khi dữ liệu đang dùng đã hỏng. Gọi qua trien-khai/dung-lai.sh, lúc cơ sở dữ liệu đã tắt.
# Dữ liệu hỏng được giữ lại ở thư mục bên cạnh. Trong lúc dựng không ép đĩa ghi từng tệp; xong hết mới ghi một lần rồi mới giao lại.
set -euo pipefail
# Thư mục cha thuộc root nên phải mở quyền một lần, phần còn lại chạy bằng quyền postgres
if [ "$(id -u)" = 0 ]; then chown postgres "${PGBACKREST_PG1_PATH%/*}"; exec gosu postgres "$0" "$@"; fi
D=$PGBACKREST_PG1_PATH HONG="$PGBACKREST_PG1_PATH-hong-$(date +%Y%m%d-%H%M%S)" N=(env LD_PRELOAD=/usr/lib/libeatmydata.so) moc=()
[ -z "${1:-}" ] || moc=(--type=time "--target=$1" --target-action=promote)
pgbackrest info; du=$(du -sk "$D" 2>/dev/null | cut -f1 || echo 0)
[ "$(df -Pk "${D%/*}" | awk 'NR==2{print $4}')" -gt $((du * 2 + 2097152)) ] || { echo "Đĩa không đủ chỗ để dựng lại mà vẫn giữ dữ liệu hỏng"; exit 1; }
tra_lai() { "${N[@]}" pg_ctl -D "$D" -m immediate -w stop >/dev/null 2>&1 || true; rm -rf "$D"; [ ! -d "$HONG" ] || mv "$HONG" "$D"; echo "Dựng lại không thành công, đã để nguyên dữ liệu như trước khi chạy."; exit 1; }
[ ! -d "$D" ] || mv "$D" "$HONG"
trap tra_lai ERR INT TERM
mkdir -m 700 "$D"; echo "Đang chép từ kho"; "${N[@]}" pgbackrest "${moc[@]}" restore
echo "Đang chạy nốt nhật ký thay đổi"
"${N[@]}" pg_ctl -D "$D" -l /tmp/nk -w -t 3600 -o "-c listen_addresses='' -c unix_socket_directories=/tmp -c max_connections=40 -c shared_buffers=160MB -c max_wal_size=2GB -c archive_mode=on -c archive_command='pgbackrest archive-push %p'" start >/dev/null || { tail -n 20 /tmp/nk; tra_lai; }
until [ "$(psql -h /tmp -U qlbs -d postgres -qAtXc 'select pg_is_in_recovery()' 2>/dev/null)" = f ]; do [ -f "$D/postmaster.pid" ] || { tail -n 20 /tmp/nk; tra_lai; }; sleep 1; done
psql -h /tmp -U qlbs -d qlbs -qAtXc "select 'Dựng lại được ' || count(*) || ' bảng' from pg_tables where schemaname='public'"
"${N[@]}" pg_ctl -D "$D" -m fast -w -t 600 stop >/dev/null; trap - ERR INT TERM
echo "Đang ghi hết xuống đĩa"; sync
[ ! -d "$HONG" ] || echo "Dữ liệu trước khi dựng lại còn ở $HONG, chắc chắn ổn rồi hãy xoá."
