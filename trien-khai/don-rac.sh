#!/usr/bin/env bash
# Dọn rác Docker của phần mềm: bản cũ, phần dở dang và bộ đệm dựng. Chạy sau mỗi lần cập nhật và mỗi đêm.
# `--nhanh`: bỏ qua bộ đệm dựng. Dọn bộ đệm làm đĩa bận nhiều phút và Docker chậm hẳn, nên để ban đêm, trừ khi đĩa sắp đầy.
# Không bao giờ đụng: dữ liệu (volume), bản sao lưu, bản đang chạy, bản ngay trước, hay ảnh và máy của phần mềm khác.
# Bộ đệm dựng là của chung cả máy; xoá phần cũ chỉ làm lần dựng sau của phần mềm nào đó lâu hơn, không mất gì.
KHOA_RIENG=1 source "$(dirname "$0")/chung.sh"
[ -f .env ] || loi "Chưa cài đặt"
cho_khoa 600
ten=$(lay QLBS_TEN qlbs-moi) dang=$(lay QLBS_BAN) truoc=$(lay QLBS_BAN_TRUOC) gioi_han=$(lay GIOI_HAN_DEM 10GB) hong=()
thu() { "$@" >/dev/null 2>&1 || hong+=("$*"); }
trong() { df -Pk . | awk 'NR==2{print $4*1024}'; }
dau=$(trong); bao "Dọn rác $(TZ=Asia/Ho_Chi_Minh date '+%F %T')"

# 1. Bản cũ của phần mềm: chỉ giữ bản đang chạy và bản ngay trước.
[ -n "$dang" ] && for a in "$ten" "$ten-nhan-dien"; do
  docker images "$a" --format '{{.Tag}}' | { grep -vxF -e "$dang" -e "${truoc:-$dang}" || true; } | while read -r t; do docker rmi "$a:$t" >/dev/null 2>&1 && echo "Bỏ bản $a:$t" || true; done
done
# Ảnh cơ sở dữ liệu đời cũ, khi không còn máy nào dùng.
csdl=$(docker compose config --images csdl 2>/dev/null | grep "^$ten-csdl:" || true)
[ -n "$csdl" ] && docker images "$ten-csdl" --format '{{.Repository}}:{{.Tag}}' | { grep -vxF "$csdl" || true; } | while read -r i; do docker rmi "$i" >/dev/null 2>&1 && echo "Bỏ $i" || true; done
# 2. Máy chạy một lần rồi thôi của riêng phần mềm này, và ảnh dở dang có nhãn của mình.
thu docker container prune -f --filter "label=com.docker.compose.project=$ten" --filter label=com.docker.compose.oneoff=True --filter until=24h
thu docker image prune -f --filter label=vn.qlbs=moi
# 3. Bộ đệm dựng: bỏ phần quá 7 ngày không dùng, còn lại không vượt giới hạn. Đĩa sắp đầy thì dọn mạnh hơn.
dung=$(df -P . | awk 'NR==2{gsub("%","",$5); print $5}'); [ "$dung" -lt 80 ] || gioi_han=2GB
if [ "${1:-}" != --nhanh ] || [ "$dung" -ge 80 ]; then
  thu docker builder prune -f --filter until=168h
  thu docker builder prune -f --max-used-space "$gioi_han"
fi
# 4. Nhật ký của chính các lệnh này.
for f in nhat-ky/*.log; do [ -f "$f" ] && [ "$(stat -c %s "$f")" -gt 1000000 ] && { tail -n 2000 "$f" > "$f.tam" && cat "$f.tam" > "$f"; rm -f "$f.tam"; }; done

# Báo lên trang Sao lưu.
so() { awk '{s=$1; u=1; if (s ~ /TB$/) u=1e12; else if (s ~ /GB$/) u=1e9; else if (s ~ /MB$/) u=1e6; else if (s ~ /kB$/) u=1e3; sub(/[A-Za-z]+$/,"",s); t+=s*u} END{printf "%.0f", t}'; }
sau=$(trong); duoc=$((sau > dau ? sau - dau : 0))
anh=$(docker images --filter label=vn.qlbs=moi --format '{{.Size}}' | so); dem=$(docker system df --format '{{.Type}} {{.Size}}' | sed -n 's/^Build Cache //p' | so)
read -r tong da < <(df -Pk . | awk 'NR==2{printf "%.0f %.0f\n", ($3+$4)*1024, $3*1024}')
printf '{"at":"%s","total":%s,"used":%s,"images":%s,"cache":%s,"freed":%s,"problem":"%s"}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$tong" "$da" "${anh:-0}" "${dem:-0}" "$duoc" "$(printf '%s; ' "${hong[@]+"${hong[@]}"}" | tr -d '"\\' | sed 's/^; $//' | cut -c1-500)" \
  | docker compose exec -T app node apps/api/scripts/may-chu.ts || echo "Chưa ghi được tình trạng lên phần mềm"
echo "Trả lại $((duoc / 1000000)) MB. Bộ đệm dựng còn $((${dem:-0} / 1000000)) MB. Đĩa đã dùng $dung%."
[ ${#hong[@]} -eq 0 ] || { printf 'Lệnh lỗi: %s\n' "${hong[@]}"; exit 1; }
