#!/usr/bin/env bash
# Đổi tên miền từ phần mềm cũ sang phần mềm này, hoặc trả về. Chạy trên máy đang giữ Nginx.
#   bash trien-khai/doi-ten-mien.sh             chỉ xem, không đổi gì
#   sudo bash trien-khai/doi-ten-mien.sh doi    so số liệu lần cuối rồi đổi sang phần mềm này; số liệu lệch thì không đổi
#   sudo bash trien-khai/doi-ten-mien.sh doi --van-doi   đổi dù số liệu lệch, khi đã xem và chấp nhận
#   sudo bash trien-khai/doi-ten-mien.sh ve     trả về phần mềm cũ
# Chỉ sửa đúng một dòng đích chuyển tiếp. Chứng chỉ, lịch gia hạn và đường vào bằng địa chỉ IP của bản cũ giữ nguyên.
source "$(dirname "$0")/chung.sh"
CH=${NGINX_TEN_MIEN:-/etc/nginx/sites-available/qlbs-domain-https.conf}; LUU="$CH.ban-cu"; NGINX=${NGINX:-nginx}; NAP=${NAP_NGINX:-systemctl reload nginx}
[ -r "$CH" ] || loi "Không đọc được $CH. Tên miền trên máy này không do phần mềm cũ cấu hình, cần xem lại bằng tay."
dich() { grep -oE '^[[:space:]]*proxy_pass[[:space:]]+[^;]+' "$1" | awk '{print $2}'; }
cu=$(dich "$CH"); [ "$(printf '%s\n' "$cu" | grep -c .)" = 1 ] || loi "Tệp $CH có nhiều hơn một đích chuyển tiếp, không tự sửa."
ten=$(awk '$1=="server_name"{sub(";","",$2);print $2;exit}' "$CH"); nghe=$(awk '$1=="listen"{sub(";","",$2);print $2;exit}' "$CH"); chung_chi=$(awk '$1=="ssl_certificate"{sub(";","",$2);print $2;exit}' "$CH")
cong=$(lay QLBS_CONG 4200); moi="http://127.0.0.1:$cong"; may=${nghe%:*}; [ "$may" != "$nghe" ] || may=127.0.0.1
# Hỏi qua đúng tên miền. Vào đúng phần mềm này khi câu trả lời (có giờ khởi động) giống hệt lúc hỏi thẳng.
thang() { curl -fsS --max-time 10 "$moi/api/health" 2>/dev/null; }
hoi() { curl -fsS --max-time 10 --resolve "$ten:443:$may" "https://$ten$1" 2>/dev/null; }
la_moi() { local a b; a=$(thang) && b=$(hoi /api/health) && [ -n "$a" ] && [ "$a" = "$b" ]; }
printf 'Tên miền      %s (nghe ở %s)\nĐang chuyển   %s\nPhần mềm này  %s\n' "$ten" "$nghe" "$cu" "$moi"
han=$(openssl x509 -in "$chung_chi" -noout -enddate 2>/dev/null | cut -d= -f2) || true; echo "Chứng chỉ tới ${han:-chỉ quản trị máy đọc được}"
can_quyen() { [ -w "$CH" ] || loi "Cần quyền quản trị máy, chạy lại với sudo"; }
sua() { local t; t=$(mktemp "$CH.XXXXXX"); sed -E "s|^([[:space:]]*proxy_pass[[:space:]]+)[^;]+;|\1$1;|" "$CH" > "$t"; chmod --reference="$CH" "$t"; [ "$(dich "$t")" = "$1" ] || { rm -f "$t"; loi "Không sửa được đích chuyển tiếp"; }; cp -p "$CH" "$CH.truoc"; mv "$t" "$CH"; }
tra() { mv "$CH.truoc" "$CH"; $NGINX -t 2>/dev/null && $NAP; }
nap() { $NGINX -t 2>/dev/null || { mv "$CH.truoc" "$CH"; loi "Cấu hình không hợp lệ, đã trả lại như cũ, Nginx chưa nạp gì"; }; $NAP || { tra; loi "Nginx không nạp được, đã trả lại như cũ"; }; sleep "${CHO:-2}"; }
case "${1:-}" in
  '') echo; [ "$cu" = "$moi" ] && echo "Tên miền đang vào phần mềm này." || echo "Tên miền đang vào phần mềm cũ. Chưa đổi gì." ;;
  doi)
    can_quyen; [ "$cu" != "$moi" ] || { echo "Đã đổi từ trước."; exit 0; }
    thang | grep -q '"startedAt"' || loi "Phần mềm này chưa trả lời ở $moi. Chưa đổi gì."
    [ "$(lay COOKIE_SECURE false)" = true ] || loi "Đặt COOKIE_SECURE=true trong .env và bật lại phần mềm trước khi đổi. Chưa đổi gì."
    [ -n "$(lay TRUST_PROXY)" ] || loi "Chưa đặt TRUST_PROXY trong .env nên nhật ký sẽ ghi sai địa chỉ máy. Chưa đổi gì."
    bao "So số liệu với phần mềm cũ lần cuối"
    bash trien-khai/so-voi-ban-cu.sh || [ "${2:-}" = --van-doi ] || loi "Số liệu chưa khớp nên chưa đổi gì. Có thể vừa có người nhập ở phần mềm cũ. Chép lại dữ liệu rồi chạy lại lệnh này."
    cp -p "$CH" "$LUU"; sua "$moi"; nap
    la_moi || { tra; loi "Mở qua tên miền chưa thấy phần mềm này, đã trả về phần mềm cũ"; }
    rm -f "$CH.truoc"; bao "Xong. https://$ten nay vào phần mềm này. Trả về bằng: sudo bash trien-khai/doi-ten-mien.sh ve"
    echo "Đừng chạy deploy/update.sh của phần mềm cũ nữa: lệnh đó ghi lại cấu hình và đưa tên miền về bản cũ." ;;
  ve)
    can_quyen; [ -r "$LUU" ] || loi "Không có cấu hình cũ đã cất ở $LUU"
    sua "$(dich "$LUU")"; nap; hoi / >/dev/null || { tra; loi "Phần mềm cũ không trả lời, giữ nguyên phần mềm này"; }
    rm -f "$CH.truoc"; bao "Xong. https://$ten đã về phần mềm cũ. Những gì nhập ở phần mềm này sau lúc đổi không tự sang bản cũ." ;;
  *) loi "Chỉ nhận: doi hoặc ve" ;;
esac
