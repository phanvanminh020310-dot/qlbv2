# Phương án viết mới phần mềm quản lý bệnh viện

Trạng thái: xong bước 0 (nền), chuẩn bị bước 1. Ngày 26/12/2026 người dùng chọn giao diện mẫu B và yêu cầu có đủ giao diện máy tính, điện thoại, đầu trang, nội dung, chân trang, logo và tên bệnh viện từ phần mềm cũ.

## Hiện trạng dự án cũ (đo ngày 26/12/2026)
- Backend 66.000 dòng, frontend 60.000 dòng, 92 tệp kiểm thử, 138 bảng, khoảng 76 trang.
- Dữ liệu trên máy thử: 95 MB trong CSDL, 25 MB tệp đính kèm.
- 419 người dùng, 107 khuôn mặt, 2.787 ô lịch khám, 6.912 ô chấm công, 534 đăng ký lịch học,
  983 tài sản, 2.065 ca BHYT, 194 phiếu đề nghị sửa hồ sơ, 43 công việc.
- Máy thử: 1 CPU, 3,8 GB RAM, chạy chung với phần mềm khác.

## Công nghệ
| Phần | Cũ | Mới | Lý do |
|---|---|---|---|
| Giao diện | Next.js 15 | React 19 + Vite + TanStack Router, Query, Table | Phần mềm nội bộ không cần dựng trang trên máy chủ; bớt một tiến trình, dựng nhẹ hơn |
| Thành phần giao diện | Tự viết từng trang | Tailwind 4 + shadcn/ui, một bộ khung trang chung | Sửa một chỗ, mọi trang đổi theo |
| Máy chủ | NestJS 11 | Fastify + Zod, TypeScript | Ít lớp trung gian; không còn loại lỗi chỉ hiện ra khi khởi động do cơ chế tiêm phụ thuộc |
| Kiểu dữ liệu | Khai hai lần | Khai một lần, hai bên dùng chung | Sửa một đầu thì đầu kia báo lỗi ngay khi dựng |
| CSDL | PostgreSQL 16 + Drizzle | PostgreSQL 18 + Drizzle | Giữ loại CSDL để chuyển dữ liệu an toàn |
| Tác vụ nền | Redis + BullMQ | pg-boss (chạy trong PostgreSQL) | Bớt một dịch vụ |
| Nhận diện khuôn mặt | Dịch vụ AI riêng | Giữ nguyên dịch vụ và mô hình | Đổi mô hình thì phải chụp lại toàn bộ khuôn mặt |
| Biên dịch máy chủ | Có | Không cần, Node 24 chạy thẳng TypeScript | Bớt một bước khi cập nhật |
| Phiên đăng nhập | JWT trong trình duyệt + Redis | Mã phiên trong cookie, lưu PostgreSQL | Mã trên trang không đọc được; thu hồi có hiệu lực ngay |
| Kiểm thử | node:test | Vitest + Playwright | Kiểm cả quy tắc lẫn thao tác trên trình duyệt |

## Cấu trúc
- `apps/web` giao diện, `apps/api` máy chủ, `packages/contracts` kiểu dữ liệu dùng chung,
  `packages/rules` quy tắc nghiệp vụ thuần (chấm công, hao mòn, xếp lịch), `tools/chuyen-du-lieu` công cụ chuyển dữ liệu.
- Mỗi phân hệ một thư mục, tệp dưới khoảng 400 dòng.
- Quy tắc nghiệp vụ đã chốt và bộ kiểm thử của nó được mang sang, không nghĩ lại từ đầu.

## Chuyển dữ liệu
- Công cụ chỉ đọc CSDL cũ, ghi sang CSDL mới; chạy lại nhiều lần được.
- Giữ nguyên mã định danh; mật khẩu mang sang, người dùng không phải đổi.
- Khuôn mặt: mang cả ảnh lẫn dữ liệu nhận diện, mã hoá lại bằng khoá riêng của hệ thống mới, không phải chụp lại.
- Sau mỗi lần chuyển: đếm và so từng bảng; so tổng công từng người, giá trị còn lại từng tài sản giữa hai bản.
- Bảng cũ nào không mang sang phải có lý do ghi rõ và vẫn lưu trong bản sao lưu.

## Thứ tự làm
0. Nền: đăng nhập, người dùng, khoa, phân quyền, khung giao diện, công cụ chuyển dữ liệu, sao lưu và phục hồi.
1. Lịch khám bệnh, lịch học cán bộ, kiosk nhận diện khuôn mặt.
2. Bảng chấm công.
3. Quản lý tài sản (kiểm kê, hao mòn, chứng từ, in tem).
4. BHYT, hồ sơ bệnh án, quản lý công việc.
5. Báo cáo tuần, quân số, mẫu in, thông báo, quản trị.
6. Chạy cạnh bản cũ trên dexx, đối chiếu, dùng thử; ổn mới bàn chuyển máy qlbv.

## Đề xuất không mang sang
SQL Console, sơ đồ quan hệ CSDL, báo cáo tuỳ biến dạng thiết kế tự do. Chờ người dùng xác nhận.

## Điều kiện để chuyển thật
- Mọi việc hằng ngày làm được trên bản mới; số liệu hai bản khớp.
- Đã thử phục hồi từ bản sao lưu.
- Bản cũ giữ nguyên để quay lại khi cần.

## Tiến độ
- [x] Khung dự án, bảng nền, đăng nhập, phân quyền, phạm vi theo khoa.
- [x] Khung trang mẫu B: máy tính, điện thoại, nền sáng và tối.
- [x] Trang Tổng quan, Tài khoản.
- [x] Quản trị: người dùng, vai trò và quyền, quyền riêng có thời hạn, khoa phòng dạng cây, danh mục chung, nhật ký, cấu hình.
- [x] Sao lưu tự động có phục hồi thử, phục hồi, tải về, đưa bản có sẵn vào.
- [x] Đóng gói Docker, cài đặt, cập nhật có tự quay về, công cụ chuyển 17 bảng nền có đối chiếu nội dung.
- [ ] Phân hệ nghiệp vụ (xem Thứ tự làm, từ bước 1).

## Nguyên tắc đã chốt trong phần nền
- Không ai cấp được quyền, phạm vi, vai trò mà chính mình không có; không tự sửa quyền hoặc khoa của mình; luôn còn ít nhất một Quản trị tối cao dùng được.
- Sửa kèm mốc thời gian của lần xem; người khác vừa sửa thì báo, không ghi đè.
- Nhật ký ghi trong cùng giao dịch với việc sửa, chỉ ghi ô thay đổi, che trường bí mật.
- Chuyển khoa là thêm mốc vào lịch sử, không sửa mốc cũ, vì chấm công tính theo khoa ở từng ngày.
- Phục hồi luôn nạp vào chỗ riêng, đối chiếu số dòng, rồi mới thay. Ngắt giữa chừng thì lần khởi động sau tự hoàn tất hoặc trả lại nguyên trạng.

## Chưa làm trong phần nền
- Danh mục quyền ban đầu khi cài mới hoàn toàn (hiện lấy từ dữ liệu chuyển sang).
- Tự đẩy bản sao lưu ra ngoài máy chủ, mã hoá bản sao lưu.
- Nhập và xuất danh sách người dùng bằng Excel; HTTPS.

## Chờ người dùng quyết định
- 372/392 tài khoản đang bị đánh dấu phải đổi mật khẩu nhưng phần mềm cũ không áp dụng. Bản mới mặc định tắt (Cấu hình, mục Đăng nhập).
- Có bỏ SQL Console, sơ đồ CSDL, báo cáo tuỳ biến hay không. Chưa bỏ gì khi chưa có câu trả lời.
- Kho mã nguồn riêng tư cho dự án mới.
