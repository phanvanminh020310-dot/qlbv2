# Hệ thiết kế

**Người dùng:** bác sĩ giữa hai lượt khám, điều dưỡng trưởng đầu giờ sáng, kế hoạch tổng hợp chiều thứ sáu. Ít thời gian, máy tính cũ hoặc điện thoại một tay.
**Việc:** xem, điền, ký, rồi quay lại với người bệnh.
**Cảm giác:** như bảng trực treo tường được ghi cẩn thận: rõ, dày thông tin, không ồn.

- **Thế giới của sản phẩm:** bảng trực, ca kíp, băng ca xanh, mực ký, sổ giao ban, biển phòng khám.
- **Dấu ấn:** lưới ngày có *vạch hôm nay* chạy suốt chiều cao; ô thiếu người là ô viền đứt chờ điền, không phải ô đỏ; ký hiệu ca là nhãn chữ hẹp như trên bảng trực.
- **Không làm:** hàng thẻ số liệu giống nhau ở đầu trang; thẻ bo tròn lồng thẻ; màu chỉ để trang trí; mọi thao tác đều mở hộp thoại.

## Quy định
- **Chữ:** Noto Sans, vì xếp đúng hai dấu chồng của tiếng Việt (ỗ, ấ, ẩ); số và ký hiệu ca dùng bản hẹp của cùng phông (`font-hep`). Đổi phông phải thử lại các chữ này. Cỡ 12, 13, 15, 18, 22, 28. Phân cấp bằng độ đậm và màu trước, cỡ sau. Số luôn `tabular-nums`.
- **Màu:** một màu nhấn (`chinh`) cho việc bấm được và hôm nay. `gap` là hỏng hoặc quá hạn, `canh` là thiếu hoặc cần xem, `tot` là xong. Còn lại dùng thang xám xanh.
- **Chiều sâu:** viền mảnh. Bóng chỉ cho lớp nổi (khung bên, thực đơn, hộp thoại).
- **Nhịp:** bội của 4. Trong một nhóm 8, giữa nhóm 24. Hàng bảng 40 trên máy tính, 52 trên điện thoại; lưới lịch 32.
- **Bo góc:** ô nhập và nút 6, khối 10, khung nổi 14.
- **Vùng bấm:** ít nhất 44 trên điện thoại, 36 trên máy tính.
- **Chuyển động:** 120 đến 200 ms, chỉ `transform` và `opacity`; gõ phím và lưới không có chuyển động.
- **Trạng thái đủ:** đang tải có chữ "Đang tải …", trống có lời hướng dẫn, lỗi nói cách làm tiếp, mất mạng giữ nguyên nội dung đang nhập.
- **Mỗi trang một tâm điểm** và một nút chính.
