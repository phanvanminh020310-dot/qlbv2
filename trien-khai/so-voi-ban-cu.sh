#!/usr/bin/env bash
# So số liệu tài sản, kiểm kê, chứng từ, lịch khám, bảng công, nhân sự với phần mềm cũ cùng máy. Chỉ đọc cả hai bên, mất vài giây.
# Mã thoát 0 là khớp hoàn toàn, 3 là có chỗ khác. Thêm --chi-tiet để in từng dòng khác.
KHOA_RIENG=1; source "$(dirname "$0")/chung.sh"
CU=${QLBS_CU:-qlbs-postgres}; t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; export LC_ALL=C
docker exec -i "$CU" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atq -v ON_ERROR_STOP=1' < tools/doi-chieu/nhanh/cu.sql | sort > "$t/cu" || loi "Không đọc được số liệu của phần mềm cũ"
docker compose exec -T csdl psql -U qlbs -d qlbs -Atq -v ON_ERROR_STOP=1 < tools/doi-chieu/nhanh/moi.sql | sort > "$t/moi" || loi "Không đọc được số liệu của phần mềm này"
[ -s "$t/cu" ] && [ -s "$t/moi" ] || loi "Không có số liệu để so"
comm -23 "$t/cu" "$t/moi" > "$t/chi-cu"; comm -13 "$t/cu" "$t/moi" > "$t/chi-moi"
awk -F'|' 'FILENAME==ARGV[1]{a[$1]++} FILENAME==ARGV[2]{b[$1]++} FILENAME==ARGV[3]||FILENAME==ARGV[4]{k[$1]++} {m[$1]} END{for(x in m) if(x ~ /^(TS|KK|CT|LICH|CONG|NHAN|NGUOI)/) printf "%s|%d|%d|%d\n",x,a[x],b[x],k[x]}' "$t/cu" "$t/moi" "$t/chi-cu" "$t/chi-moi" | sort | awk -F'|' 'BEGIN{print "Mục so: dòng ở bản cũ, dòng ở bản này, dòng khác"}{printf "  %s: %d, %d, %d%s\n",$1,$2,$3,$4,$4?"  <-- KHÁC":""}'
n=$(cat "$t/chi-cu" "$t/chi-moi" | wc -l)
[ "${1:-}" != --chi-tiet ] || { sed 's/^/chỉ có ở bản cũ:  /' "$t/chi-cu"; sed 's/^/chỉ có ở bản này: /' "$t/chi-moi"; }
[ "$n" = 0 ] && { bao "Khớp hoàn toàn ($(wc -l < "$t/cu") dòng)"; exit 0; }
bao "Có $n dòng khác nhau"; exit 3
