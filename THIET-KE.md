# Thiết kế tổng thể

Bản này là gốc cho mọi phân hệ. Mã nguồn làm khác thì sửa bản này trước.
Căn cứ: yêu cầu ngày 26/12/2026 của chủ dự án và số liệu dùng thật đọc từ máy dexx cùng ngày.

## 1. Được giữ, không được giữ
Giữ: dữ liệu cũ (cả khuôn mặt), các công việc phải làm được, cách tính chấm công và hao mòn, nguyên y mẫu in **kiểm kê tài sản** và **lịch trực phòng khám**.
Mọi thứ khác thiết kế lại: bảng dữ liệu, vai trò, đường dẫn máy chủ, trang, thao tác, báo cáo, mẫu in còn lại. Tên bảng, tên vai trò, bố cục trang cũ không phải lý do để làm giống.

## 2. Bản cũ rối ở đâu (số thật)
| Nơi | Số liệu | Bản mới |
|---|---|---|
| Vai trò | 23 vai trò, 160 quyền; 113 người có quyền xếp lịch, 23 người từng xếp | 12 vai trò, khoảng 40 quyền, phạm vi gắn vào từng lần giao |
| Phạm vi | Lấy phạm vi rộng nhất cho mọi việc | Mỗi quyền có phạm vi riêng |
| Người vắng | Khai ở 4 nơi: nghỉ khám, lịch học, chấm công, quân số | Khai một lần ở Vắng mặt, nơi khác đọc lại |
| Chấm công | Một ngày ghi 2 bảng, cấu hình 4 bảng | Một bảng ngày công, một bố cục có phiên bản |
| Lịch khám | 2.787 ô sinh sẵn, 1.661 ô trống | Mở phòng theo mẫu tuần; ô trống là việc còn thiếu người |
| Báo cáo tuần | 29 mẫu giống nhau | 1 mẫu giao cho nhiều khoa |
| BHYT | 2.065 dòng rời của 807 lượt điều trị, chưa giao ai | Gom theo lượt điều trị, giao cả lượt |
| Nhật ký | 7 bảng, mỗi phân hệ một kiểu | Một dòng thời gian chung |
| Thông báo | 5.357, đọc khoảng 3% | Việc cần làm tính từ trạng thái; thông báo chỉ khi có người chờ |
| Tài sản | Bảng 73 cột, nhiều cột luôn trống | Phần chung ít cột, phần riêng theo sổ |

## 3. Nguyên tắc
1. **Một sự việc nhập một lần.** Phân hệ khác đọc lại, không bắt nhập lại.
2. **Tổ chức theo việc.** Mở phần mềm thấy ngay việc của mình; từ việc bấm thẳng vào chỗ làm.
3. **Người khác tài khoản.** Hồ sơ nhân sự tồn tại dù chưa có tài khoản; khoá tài khoản không làm mất người khỏi lịch cũ.
4. **Phần chung làm một lần:** dòng thời gian, tệp, trao đổi, chữ ký, in, xuất Excel, lọc, tìm kiếm. Phân hệ mới chỉ khai thêm.
5. **Trạng thái đổi qua hàm thuần** trong `packages/rules`, có kiểm thử; máy chủ và giao diện dùng chung.
6. **Cấu hình có phiên bản** (bố cục, mẫu, quy trình). Số liệu tháng cũ mở ra vẫn theo phiên bản lúc đó.
7. **Lớn lên được:** danh sách phân trang ở máy chủ, tìm không dấu có chỉ mục, nhật ký dùng khoá bigint, việc nặng chạy nền, không giữ trạng thái trong bộ nhớ tiến trình để chạy được nhiều bản máy chủ.
8. **Không mất dấu:** sửa có mốc chống ghi đè, nhật ký cùng giao dịch, xoá là ẩn.

## 4. Dữ liệu
Khoá chính số nguyên; bảng ghi liên tục dùng bigint. Người giữ mã số cũ để đối chiếu.

### Dùng chung
- `units` đơn vị dạng cây · `catalog_items` danh mục chung (chức danh, chức vụ, loại nhân viên…) · `calendar_days` ngày lễ, ngày nghỉ, ngày làm bù, ngày phòng khám đóng: một lịch cho cả lịch khám và chấm công
- `activities` dòng thời gian mọi phân hệ · `files` · `comments` · `signatures` chữ ký kèm vân tay nội dung · `notices` · `settings` · `doc_templates` mẫu in có phiên bản · `jobs` việc chạy nền
### Người và quyền
- `people` hồ sơ · `person_units` khoa theo từng thời gian · `person_positions` chức vụ kiêm nhiệm
- `accounts` tài khoản (một người tối đa một) · `sessions` · `sign_ins`
- `roles` (quyền là danh sách trong vai trò) · `grants` giao vai trò hoặc một quyền lẻ cho một người, kèm phạm vi, đơn vị, hạn dùng, lý do, người giao
- `faces` ảnh và đặc trưng khuôn mặt, mã hoá
### Lịch khám
- `clinic_rooms` · `duty_shifts` · `duty_weeks` · `duty_posts` (phòng, ngày, ca đang mở) · `duty_assignments` · `duty_changes` xin đổi hoặc thay · `room_visits` nhận phòng bằng khuôn mặt hoặc mở khẩn cấp
### Vắng mặt
- `absences` nghỉ, học, công tác, bận: người, từ ngày, đến ngày, buổi, lý do, trạng thái duyệt
### Chấm công
- `time_codes` ký hiệu và cách tính · `time_entries` (người, ngày, ký hiệu) · `time_notes` · `time_layouts` cột báo cáo có phiên bản · `time_values` ô nhập tay theo tháng · `time_locks`
### Tài sản
- `asset_books` sổ · `asset_groups` nhóm · `asset_models` mẫu máy · `places` vị trí · `assets` · `asset_vouchers` và `asset_voucher_lines` chứng từ · `asset_care` bảo dưỡng, kiểm định, sửa chữa
- `stocktakes`, `stocktake_lines`, `stocktake_scans` kiểm kê · `depreciation_policies`, `depreciation_runs`, `depreciation_lines` hao mòn · `suppliers`, `purchases`, `purchase_lines` mua sắm
### Bảo hiểm y tế và hồ sơ
- `claim_batches` đợt giám định · `claims` lượt điều trị · `claim_issues` lỗi của lượt · `icd10`
- `record_requests` phiếu sửa hồ sơ · `record_flows` quy trình có phiên bản, người ký giao đích danh
### Công việc, báo cáo, quân số
- `tasks`, `task_people` (người làm, phối hợp, theo dõi), `task_steps` việc nhỏ
- `report_forms` mẫu có phiên bản, `report_form_units`, `report_values`, `report_closings` chốt kỳ
- `headcounts`, `headcount_lines` quân số ngày; người vắng lấy từ `absences`

### Bảng cũ đi về đâu
| Bảng cũ | Bảng mới |
|---|---|
| departments, job_titles, employee_types, management_positions | units, catalog_items |
| users, user_management_positions, duty_attendance_department_assignments | people, accounts, person_positions, person_units |
| roles, permissions, role_permissions, user_roles, user_department_scopes, user_*_overrides | roles, grants |
| user_biometrics | faces |
| duty_rooms, duty_shift_types, duty_periods, duty_slots, duty_assignments, duty_requests | clinic_rooms, duty_shifts, duty_weeks, duty_posts, duty_assignments, duty_changes |
| duty_absences, duty_absence_requests, staff_learning_registrations | absences |
| duty_closed_days, duty_attendance_holidays, _workday_overrides, _national_holiday_plans | calendar_days |
| duty_attendance, kiosk_* | room_visits |
| duty_attendance_entries, _entry_codes, _codes, _code_groups, _daily_notes, _manual_values, _sections, _columns, _column_groups, _validations | time_* |
| audit_logs, duty_logs, hsba_logs, task_logs, bhyt_case_events, asset_events, report_entry_audits, daily_strength_audits | activities |
| login_logs | sign_ins |
| *_attachments, *_comments, hsba_signatures | files, comments, signatures |
| bhyt_sessions, bhyt_cases | claim_batches, claims, claim_issues |
| report_templates, _sections, _blocks, _rows, _columns, report_entries, report_snapshots | report_* |
| daily_strength_* | headcounts, headcount_lines, absences |
| job_runs, scheduled_jobs, kiosk_global_releases, studio_*, legal_entities, sites, warehouses | Không mang: chỉ là vết chạy máy hoặc chưa dùng. Còn nguyên trong bản sao lưu của phần mềm cũ. |

Công cụ chuyển phải đếm và so từng bảng nguồn; dòng nào không mang phải nêu lý do. Không im lặng bỏ dòng.

## 5. Vai trò
Ai cũng có sẵn phần việc của **Nhân viên**; người có chức danh bác sĩ có thêm phần việc của **Bác sĩ**. Cả hai không phải giao. Chỉ giao thêm 10 vai trò còn lại khi có việc thêm.
Phạm vi (khoa mình, một số khoa, toàn viện) chọn lúc giao và chỉ áp dụng cho vai trò đó.

| Vai trò | Làm được | Thay cho vai trò cũ |
|---|---|---|
| Nhân viên (tự có) | Xem lịch khám, công của mình, lập và ký phiếu sửa hồ sơ, việc được giao, xin nghỉ | NHAP_LIEU, NHAN_VIEN_TRUC |
| Bác sĩ (tự có theo chức danh) | Vào danh sách xếp khám, sửa lỗi BHYT của mình | BHYT_BS |
| Xếp lịch khám | Xếp người, khai lịch học và vắng | NGUOI_XEP_LICH_TRUC_KHOA, DANG_KY_LICH_HOC |
| Thư ký khoa | Chấm công, vắng mặt, báo cáo tuần, quân số | NHAP_CHAM_CONG, DIEU_PHOI_CHAM_CONG, NHAP_BAO_CAO |
| Trưởng khoa | Xem mọi thứ của khoa, giao việc, đề nghị tài sản | TRUONG_KHOA, QUAN_LY_CONG_VIEC |
| Kế hoạch tổng hợp | Lập tuần khám, công bố, chốt, tổng hợp báo cáo, quân số | KHTB, DIEU_PHOI_TRUC, DIEU_PHOI_NHAP_BAO_CAO |
| Bảo hiểm y tế | Đợt giám định, giao lỗi, đối chiếu, ICD-10 | BHYT, BAO_HIEM |
| Tài chính | Hồ sơ liên quan thanh toán, giá trị tài sản, hao mòn | TAI_CHINH, KE_TOAN_TAI_SAN |
| Quản lý tài sản | Sổ, chứng từ, kiểm kê, bảo dưỡng | QL_TAI_SAN, QL_TAI_SAN_THEO_KHOA |
| Ban Giám đốc | Xem toàn viện, phê duyệt | LANH_DAO, XEM_BAO_CAO |
| Quản trị phần mềm | Người dùng, danh mục, cấu hình, sao lưu | ADMIN |
| Quản trị tối cao | Mọi thứ, gồm phục hồi | SUPER_ADMIN |

- **Quyền ký giao đích danh** cho từng bước của quy trình, không đi kèm vai trò.
- Giao tạm thời có ngày hết hạn, dùng khi uỷ quyền.
- Khi chuyển: máy so quyền cũ và mới của từng người. Thiếu thì phải bù trước khi chạy; thừa thì liệt kê cho chủ dự án duyệt.

## 6. Máy chủ
- Mỗi phân hệ một thư mục: `routes.ts` nhận yêu cầu, `service.ts` làm việc với dữ liệu, quy tắc thuần ở `packages/rules`.
- Quyền hỏi bằng `reach(me, 'duty.arrange')`: trả về không có, chính mình, danh sách đơn vị, hoặc toàn viện. Mọi truy vấn lọc theo kết quả này.
- Đường dẫn `/api/<phân hệ>/…`; lỗi luôn có câu tiếng Việt và ô sai.
- Màn hình nhiều người cùng sửa (lịch khám, chấm công, kiểm kê) nhận thay đổi ngay qua một kênh sự kiện dựa trên LISTEN/NOTIFY của PostgreSQL.

## 7. Giao diện và thao tác
Hướng thiết kế: **bảng trực của bệnh viện**. Lưới ngày và người là hình ảnh chủ đạo, vạch đánh dấu hôm nay xuyên suốt mọi phân hệ có lịch. Quyết định chi tiết ở `.interface-design/system.md`.

| Khu | Mở ra thấy gì | Thao tác chính |
|---|---|---|
| Hôm nay | Việc đang chờ mình, ca hôm nay, ai vắng trong khoa | Bấm một việc là vào đúng chỗ làm |
| Lịch khám | Lưới phòng × ngày của tuần; ô thiếu người nổi lên | Bấm ô, gõ tên, Enter; kéo để đổi; chép tuần trước |
| Vắng mặt | Lưới người × ngày của khoa | Quét nhiều ngày, chọn lý do |
| Chấm công | Lưới người × ngày của tháng | Gõ ký hiệu thẳng vào ô, dán từ Excel, điền nhanh cả hàng |
| Tài sản | Ô tìm và quét mã; danh sách theo khoa | Chọn nhiều, lập một chứng từ |
| Kiểm kê | Tiến độ theo phòng | Quét liên tục, chỉ dừng ở máy sai |
| BHYT | Lượt điều trị xếp theo bác sĩ | Giao cả nhóm, bác sĩ sửa lần lượt |
| Sửa hồ sơ | Phiếu xếp theo bước đang chờ | Mở phiếu, ký ngay trong khung bên |
| Công việc | Việc của tôi, việc tôi giao | Đổi trạng thái tại chỗ |
| Báo cáo, quân số | Khoa nào nộp, khoa nào thiếu | Nhập như bảng tính, chép kỳ trước |

- Mỗi trang: tiêu đề, một nút chính, bộ lọc, nội dung. Chi tiết mở ở khung bên, không rời danh sách.
- Tìm nhanh toàn phần mềm bằng Ctrl K. Điện thoại có thanh dưới và thao tác một tay.
- Nút In ngay tại trang, có xem trước, PDF, Word, chỉnh mẫu.

## 8. Bản in
Hai mẫu giữ nguyên được dựng lại từ định nghĩa cũ và so từng trang ảnh với bản cũ. Mẫu khác thiết kế mới theo Nghị định 30/2020 về thể thức, chung một bộ khung đầu trang, chữ ký, chân trang, chỉnh được trên giao diện.

## 9. Kiểm chứng
- Đếm và so tổng sau mỗi lần chuyển; số công từng người từng tháng và hao mòn từng tài sản phải bằng bản cũ.
- Đo với dữ liệu gấp 20 lần: danh sách dưới 200 ms, lưới tháng một khoa dưới 300 ms.
- Đếm số lần bấm cho việc thường làm, so với bản cũ. Không nêu con số chưa đo.
