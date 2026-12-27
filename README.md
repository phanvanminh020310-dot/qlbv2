# Phần mềm quản lý bệnh viện (bản viết mới)

Đọc [THIET-KE.md](THIET-KE.md) trước: dữ liệu, vai trò, thao tác từng phân hệ. [PHUONG-AN.md](PHUONG-AN.md): công nghệ và tiến độ.

## Chạy trên máy lập trình
Cần Node 24. Không cần cài PostgreSQL: bản thử dùng PGlite, dữ liệu ở `data/dev`.

```
npm ci
node apps/api/scripts/du-lieu-thu.ts
node apps/api/scripts/pttt-thu.ts   # thêm dữ liệu giả cho PT/TT, không bắt buộc
npm run build
npm start
```
Mở http://localhost:4100. Tài khoản thử nằm trong `apps/api/scripts/du-lieu-thu.ts`.
Khi sửa giao diện: chạy `npm run dev:api` và `npm run dev:web`, mở http://localhost:5180.

## Kiểm tra trước khi lưu mã
`npm run typecheck`, `npm test`, `npm run build`.

## Chạy trên máy chủ
Cần Docker. Trong thư mục mã nguồn:

| Việc | Lệnh |
|---|---|
| Cài lần đầu | `QLBS_DIA_CHI=<địa chỉ máy chủ> bash trien-khai/cai-dat.sh` |
| Cập nhật (sao lưu, diễn tập trên bản sao dữ liệu, hỏng thì tự quay về nguyên trạng, xong thì dọn rác) | `bash trien-khai/cap-nhat.sh` |
| Cập nhật bằng ảnh đã dựng ở máy khác và nạp sẵn (`docker load`), máy đang có người dùng khỏi dựng nặng | `bash trien-khai/cap-nhat.sh --anh-san <bản>` |
| Dọn rác Docker ngay (bình thường tự chạy 03:30 mỗi đêm và sau mỗi lần cập nhật) | `bash trien-khai/don-rac.sh` |
| Dữ liệu PostgreSQL hỏng, phần mềm không mở được: dựng lại từ kho | `bash trien-khai/dung-lai.sh` |
| Hẹn giờ dọn rác, thêm `--go` để gỡ | `bash trien-khai/hen-gio.sh` |
| Chép dữ liệu từ phần mềm cũ cùng máy | `bash trien-khai/chuyen-tu-ban-cu.sh` |
| So số liệu với phần mềm cũ cùng máy, chỉ đọc | `bash trien-khai/so-voi-ban-cu.sh` |
| Đổi tên miền sang phần mềm này, tự so số liệu trước | `sudo bash trien-khai/doi-ten-mien.sh doi` |
| Lấy phông Times New Roman gốc của phần mềm cũ cùng máy | `bash trien-khai/phong-chu.sh` |
| Soát khuôn mặt có khớp ảnh đã lưu không | `docker compose exec app node tools/chuyen-du-lieu/soat-khuon-mat.ts` (thêm `--sua` để tính lại mẫu sai do ảnh quá lớn) |
| Tạo tài khoản quản trị, hoặc lấy lại quyền khi quên mật khẩu | `docker compose exec app node apps/api/scripts/quan-tri.ts <tên đăng nhập>` |
| Sao lưu ngay từ dòng lệnh | `docker compose exec app node apps/api/scripts/sao-luu.ts` |

- `.env` chứa mật khẩu cơ sở dữ liệu, khoá mã hoá khuôn mặt và khoá kho sao lưu, tự sinh khi cài, không đưa vào mã nguồn. **Cất một bản ở máy khác**: mất khoá kho là không mở được bản sao lưu nào, mất khoá khuôn mặt là phải chụp lại toàn bộ.
- `GIOI_HAN_DEM` trong `.env`: mức tối đa của bộ đệm dựng Docker, mặc định `10GB`. Bộ đệm này dùng chung cho mọi phần mềm trên máy.
- Quét khuôn mặt bằng điện thoại cần địa chỉ HTTPS: trình duyệt không cho dùng camera ở địa chỉ http.
  Dùng Tailscale thì chạy một lần, cần mật khẩu quản trị máy: `sudo tailscale serve --bg --https=8443 http://<QLBS_DIA_CHI>:4200`, rồi đặt `TRUST_PROXY` trong `.env` đúng bằng `QLBS_DIA_CHI` (Tailscale gọi vào từ chính máy đó) và chạy `docker compose up -d app`. Gỡ bằng `sudo tailscale serve --https=8443 off`.
- Nginx giữ tên miền chạy ngay trên máy chủ: đặt trong `.env` ba dòng `QLBS_DIA_CHI=127.0.0.1`, `COOKIE_SECURE=true`, `TRUST_PROXY=cong-mang` rồi `docker compose up -d app`. Từ đó chỉ vào được bằng tên miền; đăng nhập ở địa chỉ http không giữ được phiên. `cong-mang` để phần mềm tự đọc địa chỉ cổng Docker lúc khởi động, nhờ vậy nhật ký và khoá đăng nhập sai tính đúng theo từng máy.
- Có hai lớp sao lưu, cùng mã hoá bằng `KHOA_SAO_LUU`: bản hằng ngày ở ổ `du-lieu` (thư mục `kho`), sao lưu liên tục ở ổ `kho`. Cả hai nằm trên cùng máy chủ nên vẫn phải có bản cất ở máy khác.
- Mất dữ liệu mà phần mềm không mở được: xem mục Sao lưu trong [THIET-KE.md](THIET-KE.md).
- Ổ `kho` và `du-lieu` còn mà danh sách bản sao lưu trống: phần mềm tự đọc kho để dựng lại danh sách lúc khởi động.
- Nếu `QLBS_DIA_CHI` là địa chỉ Tailscale: sau khi khởi động lại máy, Docker có thể lên trước Tailscale nên phần mềm không mở được cổng. Khi đó chạy `docker compose up -d`.
- Khi đã nhập liệu thật ở bản mới, thêm dòng `he_thong.da_van_hanh` vào bảng `settings`: lệnh chép từ phần mềm cũ sẽ từ chối ghi đè.

## Quy ước
- `packages/contracts`: kiểu dữ liệu giữa máy chủ và giao diện, chỉ khai ở đây.
- `packages/rules`: quy tắc nghiệp vụ, hàm thuần, bắt buộc có kiểm thử.
- Đường dẫn `/api` mặc định cần đăng nhập; mở công khai phải khai `config: { public: true }`.
- Đổi bảng: sửa tệp của phân hệ trong `apps/api/src/db/schema/` rồi `npm run db:generate -w @qlbs/api`. Không sửa tệp di trú đã phát hành.
- Cách đổi dữ liệu cũ sang bảng mới nằm ở `tools/chuyen-du-lieu/nguon.ts`.
- `nhan-dien/models` giữ nguyên từng byte: đổi là khuôn mặt đã chụp không còn khớp.
- Không sửa trạng thái cơ sở dữ liệu bằng tay khi đang có `phuc-hoi.json` trong ổ dữ liệu: phần mềm tự hoàn tất hoặc trả lại khi khởi động.
- Không đưa tên thật, mật khẩu, dữ liệu thật vào mã nguồn hay kiểm thử.
- Mục menu chưa làm xong không đặt `ready` trong `apps/web/src/lib/nav.ts`.
