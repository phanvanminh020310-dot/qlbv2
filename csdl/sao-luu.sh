#!/usr/bin/env bash
# Sao lưu liên tục. Chạy cạnh cơ sở dữ liệu, chỉ đọc dữ liệu đang dùng.
#  - Mỗi ngày một bản: Chủ nhật bản đủ, ngày khác chỉ phần đổi. Ở giữa là nhật ký thay đổi do PostgreSQL tự đẩy sang kho.
#  - Khi phần mềm yêu cầu: dựng lại dữ liệu ở đúng một thời điểm vào chỗ riêng (cổng 5433) để phần mềm chép ra. Dữ liệu đang dùng không bị đụng.
#  - Mỗi tuần tự diễn tập một lần: soát kho, dựng lại, đọc hết mọi bảng.
# Trao đổi với phần mềm qua bảng van_hanh trong cơ sở dữ liệu `postgres`.
set -uo pipefail
export PGHOST=/var/run/postgresql PGUSER=qlbs PGDATABASE=postgres PGAPPNAME=sao-luu PGOPTIONS='-c client_min_messages=warning'
# Chỗ dựng tạm dùng xong là bỏ nên không cần ép đĩa ghi xong từng tệp: nhanh hơn nhiều lần. Tuyệt đối không dùng cho kho hay dữ liệu thật.
TAM_GHI=(env LD_PRELOAD=/usr/lib/libeatmydata.so)
TAM=/tam DB=qlbs GIO=${SAO_LUU_GIO:-01:00}
trap 'dung_tam; exit 0' TERM INT
bao() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
nghi() { sleep "$1" & wait $!; }
q() { psql -qAtX -v ON_ERROR_STOP=1 "$@"; }
ghi() { q -v k="$1" -v v="$2" <<<"insert into van_hanh(khoa,gia_tri) values(:'k',:'v'::jsonb) on conflict(khoa) do update set gia_tri=excluded.gia_tri, luc=now()"; }
# ghi_ket_qua <khoá> <true|false> <giây> <lời>
ghi_ket_qua() { local v; v=$(q -v ok="$2" -v g="$3" -v l="${4:0:600}" <<<"select jsonb_build_object('ok',:'ok'::boolean,'giay',:'g'::int,'loi',:'l')") && ghi "$1" "$v"; }
thong_tin() { pgbackrest --output=json info; }
ghi_kho() { local i b; i=$(thong_tin) || return 1; b=$(du -sk /kho | cut -f1); ghi kho "$(q -v i="$i" -v b="$b" <<<"select jsonb_build_object('byte',:'b'::bigint*1024,'info',:'i'::jsonb)")"; }
lan_cuoi() { q -v i="$(thong_tin)" -v kieu="$1" <<<"select coalesce(max((b->'timestamp'->>'stop')::bigint),0) from jsonb_array_elements(:'i'::jsonb) s, jsonb_array_elements(s->'backup') b where :'kieu' = '' or b->>'type' = :'kieu'"; }

sao_luu() { # <full|diff>
  local bd ra; bd=$(date +%s); bao "Sao lưu $1"
  if ra=$(pgbackrest --type="$1" --delta backup 2>&1); then ghi_ket_qua sao-luu true $(($(date +%s) - bd)) ""; bao "Xong"; else ghi_ket_qua sao-luu false $(($(date +%s) - bd)) "$ra"; bao "LỖI: $ra"; return 1; fi
  ghi_kho
}
dung_tam() { [ -f $TAM/dl/postmaster.pid ] && pg_ctl -D $TAM/dl -m immediate -w stop >/dev/null 2>&1; rm -rf $TAM/dl $TAM/nk; }
# Dựng dữ liệu tại một mốc giờ vào /tam/dl, bật ở cổng 5433.
dung_ban() {
  local seg n can; dung_tam
  can=$(($(q -c "select (sum(pg_database_size(oid))/1024)::bigint from pg_database") * 2 + 1048576))
  [ "$(df -Pk $TAM | awk 'NR==2{print $4}')" -gt "$can" ] || { echo "Đĩa không đủ chỗ để dựng lại dữ liệu"; return 1; }
  # Có một dấu mốc sau thời điểm cần lấy, rồi đẩy hết nhật ký sang kho.
  q -c "select pg_logical_emit_message(true,'moc','')" >/dev/null; seg=$(q -c "select pg_walfile_name(pg_switch_wal())") || return 1
  for ((n = 0; n < 60; n++)); do [ "$(q -v s="$seg" <<<"select coalesce(left(last_archived_wal,24) >= :'s',false) from pg_stat_archiver")" = t ] && break; nghi 2; done
  [ $n -lt 60 ] || { echo "Nhật ký thay đổi chưa sang được kho sao lưu"; return 1; }
  mkdir -m 700 -p $TAM/dl
  "${TAM_GHI[@]}" pgbackrest --pg1-path=$TAM/dl --type=time --target="$1" --target-action=promote --archive-mode=off restore 2>&1 || return 1
  "${TAM_GHI[@]}" pg_ctl -D $TAM/dl -l $TAM/nk -w -t 900 -o "-c listen_addresses='*' -c port=5433 -c unix_socket_directories=$TAM -c archive_mode=off -c shared_buffers=48MB -c max_connections=40 -c wal_level=replica" start >/dev/null 2>&1 || { tail -n 5 $TAM/nk; return 1; }
  for ((n = 0; n < 450; n++)); do case "$(psql -h $TAM -p 5433 -d postgres -qAtXc 'select pg_is_in_recovery()' 2>/dev/null)" in f) return 0 ;; esac; [ -f $TAM/dl/postmaster.pid ] || { tail -n 5 $TAM/nk; return 1; }; nghi 2; done
  echo "Dựng lại dữ liệu quá lâu"; return 1
}
so_bang() { psql "$@" -d $DB -qAtXc "select count(*) from pg_tables where schemaname='public'"; }
dien_tap() {
  local bd ra a b n moc
  # Phần mềm mới cài hay đang nâng cấp còn tạo bảng: đợi số bảng đứng yên rồi mới chốt mốc, và so với đúng lúc chốt chứ không so với hiện tại.
  for ((n = 0; n < 40; n++)); do a=$(so_bang) || a=0; nghi 2; moc=$(date "+%F %T"); nghi 2; b=$(so_bang) || b=0; [ "$a" = "$b" ] && break; done
  [ "$a" = "$b" ] && [ "$a" -gt 0 ] || { bao "Phần mềm chưa có dữ liệu, lát nữa mới diễn tập"; return 0; }
  bd=$(date +%s); bao "Diễn tập phục hồi"
  if ra=$(pgbackrest verify 2>&1) && ra=$(dung_ban "$moc+07" 2>&1) \
    && ra=$(pg_dump -h $TAM -p 5433 -Fc -Z0 --no-sync -f /dev/null $DB 2>&1); then
    b=$(so_bang -h $TAM -p 5433); [ "$a" = "$b" ] && ra="" || ra="Số bảng dựng lại (${b:-0}) khác số bảng lúc chốt ($a)"
  else ra=${ra:-Không rõ lý do}; fi
  dung_tam; [ -z "$ra" ] && ghi_ket_qua dien-tap true $(($(date +%s) - bd)) "" || ghi_ket_qua dien-tap false $(($(date +%s) - bd)) "$ra"
  bao "Diễn tập: ${ra:-đạt}"
}
trang_thai() { q -v id="$1" -v t="$2" -v l="${3:-}" <<<"update van_hanh set gia_tri = gia_tri || jsonb_build_object('tt',:'t','loi',left(:'l',600)), luc=now() where khoa='yeu-cau' and gia_tri->>'id' = :'id'"; }
yeu_cau() {
  local dong id moc ra n; dong=$(q -c "select gia_tri->>'id', gia_tri->>'moc' from van_hanh where khoa='yeu-cau' and gia_tri->>'tt'='cho' and luc > now() - interval '15 minutes'") || return 0
  [ -n "$dong" ] || return 0; id=${dong%%|*} moc=${dong#*|}
  bao "Dựng dữ liệu lúc $moc"; trang_thai "$id" dang
  if ra=$(dung_ban "$moc" 2>&1); then
    trang_thai "$id" san-sang; bao "Sẵn sàng"
    for ((n = 0; n < 900; n++)); do [ "$(q -v id="$id" <<<"select 1 from van_hanh where khoa='yeu-cau' and gia_tri->>'id'=:'id' and gia_tri->>'tt'='san-sang'")" = 1 ] || break; nghi 2; done
  else trang_thai "$id" loi "$ra"; bao "LỖI: $ra"; fi
  dung_tam; bao "Đã dọn chỗ dựng tạm"
}

rm -rf ${TAM:?}/*
until pg_isready -q -d postgres; do nghi 2; done
# Bảng không ghi nhật ký: chỉ là trạng thái tạm, không làm phình kho.
until q -c "create unlogged table if not exists van_hanh(khoa text primary key, gia_tri jsonb not null, luc timestamptz not null default now())"; do nghi 5; done
until ra=$(pgbackrest stanza-create 2>&1); do bao "LỖI: $ra"; ghi_ket_qua sao-luu false 0 "$ra"; nghi 60; done
# Lần diễn tập trước không đạt thì làm lại ngay khi dịch vụ bật lên, không đợi tới hôm sau.
q -c "delete from van_hanh where khoa='dien-tap' and not (gia_tri->>'ok')::boolean" || true
bao "Kho sao lưu sẵn sàng"; ghi_kho; lan_soat=0 lan_loi=0 lan_ghi=$(date +%s)
while :; do
  nghi 3; pg_isready -q -d postgres || continue
  yeu_cau; gio=$(date +%s); [ $((gio - lan_soat)) -ge 60 ] || continue; lan_soat=$gio
  [ $((gio - lan_ghi)) -lt 1800 ] || { ghi_kho; lan_ghi=$gio; }
  [ $((gio - lan_loi)) -ge 1800 ] || continue
  cuoi=$(lan_cuoi "") || continue; [ -n "$cuoi" ] || continue
  moc=$(date -d "$(date +%F) $GIO" +%s); [ "$gio" -ge "$moc" ] || moc=$((moc - 86400))
  if [ "$cuoi" -lt "$moc" ]; then
    # Bản đủ mỗi tuần một lần, hoặc ngay lần đầu.
    if [ $((gio - $(lan_cuoi full))) -ge $((6 * 86400 + 43200)) ]; then kieu=full; else kieu=diff; fi
    sao_luu $kieu || { lan_loi=$gio; continue; }
    [ $kieu = diff ] || { dien_tap; continue; }
  fi
  # Chưa diễn tập lần nào, hoặc lần trước không đạt thì hôm sau thử lại.
  [ "$(q -c "select count(*) from van_hanh where khoa='dien-tap' and ((gia_tri->>'ok')::boolean or luc > now() - interval '20 hours')")" != 0 ] || dien_tap
done
