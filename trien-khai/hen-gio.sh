#!/usr/bin/env bash
# Hẹn giờ dọn rác mỗi đêm lúc 3 giờ 30 sáng giờ Việt Nam bằng crontab của người đang đăng nhập. Chạy lại không tạo dòng trùng; `--go` để gỡ.
KHOA_RIENG=1 source "$(dirname "$0")/chung.sh"
dau="# don-rac $(lay QLBS_TEN qlbs-moi)"; mkdir -p nhat-ky
cu=$(crontab -l 2>/dev/null || true); con=$(printf '%s\n' "$cu" | grep -vF "$dau" || true)
if [ "${1:-}" = --go ]; then printf '%s\n' "$con" | crontab -; bao "Đã gỡ lịch dọn rác"; exit 0; fi
# cron của máy chạy theo giờ của máy, không theo CRON_TZ, nên đổi sang giờ máy trước.
gio=$(date -d 'TZ="Asia/Ho_Chi_Minh" 03:30' '+%-M %-H')
{ [ -z "$con" ] || printf '%s\n' "$con"; printf '%s * * * /usr/bin/env bash %s/trien-khai/don-rac.sh >> %s/nhat-ky/don-rac.log 2>&1 %s\n' "$gio" "$PWD" "$PWD" "$dau"; } | crontab -
bao "Đã hẹn dọn rác mỗi đêm lúc 03:30"
