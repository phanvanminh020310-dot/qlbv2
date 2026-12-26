#!/usr/bin/env bash
# Dùng khi phần mềm không mở được vì dữ liệu PostgreSQL đã hỏng. Phần mềm còn mở được thì phục hồi ở trang Sao lưu.
#   bash trien-khai/dung-lai.sh                                  về lúc mới nhất
#   bash trien-khai/dung-lai.sh "2026-12-26 14:05:00"            về đúng một thời điểm, giờ Việt Nam
source "$(dirname "$0")/chung.sh"
[ -f .env ] || loi "Cần đúng tệp .env của máy chủ cũ, trong đó có khoá kho sao lưu"
moc=${1:-}; [ -z "$moc" ] || { [[ "$moc" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}(:[0-9]{2})?$ ]] || loi 'Thời điểm phải có dạng "2026-12-26 14:05"'; [ ${#moc} = 19 ] || moc="$moc:00"; moc="$moc+07"; }
if [ -t 0 ]; then read -r -p "Dữ liệu đang dùng sẽ được thay bằng dữ liệu trong kho${moc:+ lúc $1}. Gõ DUNG LAI để làm: " x; [ "$x" = "DUNG LAI" ] || loi "Chưa làm gì"; fi
bat_dau=$(date +%s); bao "Tắt phần mềm"; docker compose stop app sao-luu csdl
bao "Dựng lại dữ liệu"; docker compose run --rm --no-deps -T --user root --entrypoint dung-lai csdl "$moc" < /dev/null || { docker compose up -d || true; loi "Chưa dựng lại được, xem lý do ở trên. Dữ liệu vẫn như trước khi chạy lệnh, phần mềm đã được bật lại."; }
bao "Bật phần mềm"; docker compose up -d; doi_khoe || loi "Dữ liệu đã dựng xong nhưng phần mềm chưa lên, xem: docker compose logs app"
bao "Xong sau $(($(date +%s) - bat_dau)) giây"
