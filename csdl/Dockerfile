# PostgreSQL kèm pgBackRest: chép từng thay đổi ra kho sao lưu ngay khi phát sinh.
# Đổi phiên bản ở đây thì đổi cả thẻ ảnh `csdl` trong docker-compose.yml: máy chủ chỉ dựng lại khi thẻ đổi.
FROM postgres:18.7-alpine
LABEL vn.qlbs=moi
RUN apk add --no-cache pgbackrest libeatmydata && test -f /usr/lib/libeatmydata.so && mkdir -p /kho /tam && chown postgres:postgres /kho /tam && chmod 700 /kho /tam \
 && postgres --version | grep -q ' 18\.' && pgbackrest version
COPY --chmod=755 sao-luu.sh /usr/local/bin/sao-luu
COPY --chmod=755 dung-lai.sh /usr/local/bin/dung-lai
