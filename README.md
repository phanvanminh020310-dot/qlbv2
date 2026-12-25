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

## Quy ước
- `packages/contracts`: kiểu dữ liệu giữa máy chủ và giao diện, chỉ khai ở đây.
- `packages/rules`: quy tắc nghiệp vụ, hàm thuần, bắt buộc có kiểm thử.
- Đường dẫn `/api` mặc định cần đăng nhập; mở công khai phải khai `config: { public: true }`.
- Đổi bảng: sửa `apps/api/src/db/schema.ts` rồi `npm run db:generate -w @qlbs/api`. Không sửa tệp di trú đã phát hành.
- Bảng mang từ phần mềm cũ giữ nguyên tên và cột; thêm vào `tools/chuyen-du-lieu/nguon.ts`.
- Không đưa tên thật, mật khẩu, dữ liệu thật vào mã nguồn hay kiểm thử.
- Mục menu chưa làm xong không đặt `ready` trong `apps/web/src/lib/nav.ts`.
