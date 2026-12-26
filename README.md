# Phần mềm quản lý bệnh viện (bản viết mới)

Đọc [PHUONG-AN.md](PHUONG-AN.md) trước: phạm vi, công nghệ, thứ tự làm, tiến độ.

## Chạy trên máy lập trình
Cần Node 24. Không cần cài PostgreSQL: bản thử dùng PGlite, dữ liệu ở `data/dev`.

```
npm ci
node apps/api/scripts/du-lieu-thu.ts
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
| Cập nhật (tự sao lưu trước, hỏng thì tự quay về) | `bash trien-khai/cap-nhat.sh` |
| Chép dữ liệu từ phần mềm cũ cùng máy | `bash trien-khai/chuyen-tu-ban-cu.sh` |
| Tạo tài khoản quản trị, hoặc lấy lại quyền khi quên mật khẩu | `docker compose exec app node apps/api/scripts/quan-tri.ts <tên đăng nhập>` |
| Sao lưu ngay từ dòng lệnh | `docker compose exec app node apps/api/scripts/sao-luu.ts` |

- `.env` chứa mật khẩu cơ sở dữ liệu, tự sinh khi cài, không đưa vào mã nguồn.
- Bản sao lưu nằm trong ổ `du-lieu` của Docker. Hằng ngày phải có một bản cất ở máy khác.
- Nếu `QLBS_DIA_CHI` là địa chỉ Tailscale: sau khi khởi động lại máy, Docker có thể lên trước Tailscale nên phần mềm không mở được cổng. Khi đó chạy `docker compose up -d`.
- Khi đã nhập liệu thật ở bản mới, thêm dòng `he_thong.da_van_hanh` vào bảng `settings`: lệnh chép từ phần mềm cũ sẽ từ chối ghi đè.

## Quy ước
- `packages/contracts`: kiểu dữ liệu giữa máy chủ và giao diện, chỉ khai ở đây.
- `packages/rules`: quy tắc nghiệp vụ, hàm thuần, bắt buộc có kiểm thử.
- Đường dẫn `/api` mặc định cần đăng nhập; mở công khai phải khai `config: { public: true }`.
- Đổi bảng: sửa `apps/api/src/db/schema.ts` rồi `npm run db:generate -w @qlbs/api`. Không sửa tệp di trú đã phát hành.
- Bảng mang từ phần mềm cũ giữ nguyên tên và cột; thêm vào `tools/chuyen-du-lieu/nguon.ts`.
- Không sửa trạng thái cơ sở dữ liệu bằng tay khi đang có `phuc-hoi.json` trong ổ dữ liệu: phần mềm tự hoàn tất hoặc trả lại khi khởi động.
- Không đưa tên thật, mật khẩu, dữ liệu thật vào mã nguồn hay kiểm thử.
- Mục menu chưa làm xong không đặt `ready` trong `apps/web/src/lib/nav.ts`.
