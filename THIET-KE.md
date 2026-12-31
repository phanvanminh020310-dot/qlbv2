# Thiết kế tổng thể

Bản này là gốc cho mọi phân hệ. Mã nguồn làm khác thì sửa bản này trước.
Căn cứ: yêu cầu ngày 26/12/2026 của chủ dự án và số liệu dùng thật đọc từ máy dexx cùng ngày.

## 1. Được giữ, không được giữ
Giữ: dữ liệu cũ (cả khuôn mặt), các công việc phải làm được, cách tính chấm công và hao mòn, nguyên y mẫu in **kiểm kê tài sản** và **lịch trực phòng khám**.
Mọi thứ khác thiết kế lại: bảng dữ liệu, vai trò, đường dẫn máy chủ, trang, thao tác, báo cáo, mẫu in còn lại. Tên bảng, tên vai trò, bố cục trang cũ không phải lý do để làm giống.

## 2. Bản cũ rối ở đâu (số thật)
| Nơi | Số liệu | Bản mới |
|---|---|---|
| Vai trò | 23 vai trò, 160 quyền; 113 người có quyền xếp lịch, 23 người từng xếp | 12 vai trò, phạm vi gắn vào từng lần giao |
| Phạm vi | Lấy phạm vi rộng nhất cho mọi việc | Mỗi quyền có phạm vi riêng |
| Người vắng | Khai ở 4 nơi: nghỉ khám, lịch học, chấm công, quân số | Đi học đăng ký ở Lịch học; phép, ốm, công tác chấm ở bảng công; lịch khám và quân số tự đọc |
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
Khoá chính số nguyên; bảng ghi liên tục dùng bigint. Người giữ mã số cũ để đối chiếu. Cột và chỉ mục xem `apps/api/src/db/schema/`, mỗi phân hệ một tệp.

- **Dùng chung:** `units` đơn vị dạng cây · `catalog_items` danh mục chung · `calendar_days` ngày lễ, nghỉ, làm bù, phòng khám đóng · `activities` dòng thời gian mọi phân hệ · `files`, `file_data` tệp · `comments` trao đổi · `notices` thông báo · `settings` cấu hình · `doc_templates` mẫu văn bản
- **Người và quyền:** `people` hồ sơ · `person_units` khoa theo từng thời gian · `person_positions` · `accounts` (một người tối đa một) · `sessions` · `sign_ins` · `roles` · `grants` giao vai trò hoặc quyền lẻ kèm phạm vi, hạn, lý do · `faces` ảnh và đặc trưng khuôn mặt, mã hoá
- **Lịch khám:** `clinic_rooms` · `duty_shifts` · `duty_weeks` · `duty_posts` phòng, ngày, ca đang mở · `duty_assignments` · `duty_changes` khoa chọn người thay, điều hành duyệt
- **Nhận phòng khám:** `room_visits` lượt nhận phòng · `kiosk_terminals` máy đã kết nối · `kiosk_unlocks` lần mở máy đang có hiệu lực, ai mở, lý do
- **Lịch học:** `absences` loại `STUDY`; các loại khác chỉ còn dữ liệu cũ, giữ chỗ cho trang báo vắng sau này
- **Chấm công:** `time_codes` ký hiệu · `time_marks` ngày công · `time_notes` · `time_columns` cột và công thức · `time_values` ô nhập tay · `time_checks` kiểm tra số liệu · `time_months` nộp, khoá tháng kèm bản chụp số liệu
- **Tài sản:** `asset_books` sổ, ô riêng của sổ · `asset_groups` · `asset_models` · `places` · `suppliers` · `assets` · `asset_dues` hạn bảo dưỡng, kiểm định · `vouchers`, `voucher_lines` chứng từ, giữ giá trị trước và sau · `stocktakes`, `stocktake_lines`, `stocktake_scans` kiểm kê · `wear_policies`, `wear_runs`, `wear_lines` hao mòn
- **BHYT:** `claim_batches` đợt · `claims` lượt điều trị · `claim_issues` lỗi của lượt · `claim_sheets` cách đọc tệp HIS · `icd_codes`
- **Sửa hồ sơ bệnh án:** `record_flows` quy trình · `record_requests` · `record_signs` chữ ký kèm vân tay nội dung
- **Phẫu thuật, thủ thuật:** `pttt_services` danh mục dịch vụ · `pttt_prices` giá theo ngày áp dụng · `pttt_rules` bộ tỷ lệ theo ngày · `pttt_cases` phiếu · `pttt_members` tiền từng vị trí · `pttt_funds` tiền quỹ khoa. Phiếu nháp nhập từ sổ phẫu thuật (`apps/api/src/pttt/book.ts`) giữ `book_key` để nhập lại không trùng; `book_at` bằng `updated_at` là chưa ai sửa nên sổ mới được ghi đè, khác đi thì giữ nguyên; dịch vụ chưa khớp thì `service_id` trống, tên trùng thì `pttt_members` chỉ có tên. Từ 01/01/2027 (`ONE_KIND_FROM`, theo ngày thực hiện) mỗi phiếu chỉ hưởng một loại tiền theo hình thức đã chọn; phụ cấp không tự cộng vào hình thức khác. Trọn gói không có phụ cấp ở mọi ngày. Một dịch vụ của một người bệnh trong cùng ngày không hưởng hai loại tiền (`otherKind`); khác ngày thì phải ghi lý do. Phiếu phụ cấp có vị trí riêng từ `PAY_AT`, xếp ba nhóm theo Thông tư 224/2026/TT-BQP (người chính, người phụ, người giúp việc), nhập cho ai người đó hưởng đủ mức, và chỉ lập được khi danh mục có loại PT/TT. Phiếu nhập từ sổ để hình thức `CHUA_CHON`, chưa chọn thì chưa hoàn tất được. `pttt_sheets`, `pttt_sheet_rows` số liệu khoa nhập từ Excel theo tháng, chưa chốt thì tính theo bộ tỷ lệ của tháng khi xem, chốt tháng thì ghi lại tiền từng dòng và bộ tỷ lệ đã dùng; trang Tổng hợp theo khoa cộng chung với phiếu đã hoàn tất và xuất Excel. Công thức ở `packages/rules/src/pttt.ts`, máy chủ và màn hình dùng chung; số tiền lưu luôn do máy chủ tính. Tỷ lệ, phụ cấp, giá đều sửa trên màn hình; bộ tỷ lệ đã có phiếu hoàn tất thì không sửa, chỉ thêm bộ mới. Các bước: nháp, hoàn tất, đã duyệt, đã chốt; `pttt_months` ghi mỗi lần chốt và mở lại tháng kèm lý do. Duyệt (`pttt.review`), xem bảng chi (`pttt.pay`), chốt tháng (`pttt.close`), mở lại tháng (`pttt.reopen`) là bốn quyền riêng, không gắn sẵn vào vai trò PT/TT nào; quản trị viên tự giao. Danh mục ghi riêng `section` (mục trong quyết định: I, 3.1…, KO là không chia) và `depts` (dịch vụ kỹ thuật một hay hai khoa); một dịch vụ có thể có cả hai. Dịch vụ thuộc mục có dòng ở `config.extra` thì phiếu mang hình thức `KHOAN`, chia theo mục; còn lại chia trọn gói hoặc theo yêu cầu. Phụ cấp PT/TT tự tính theo loại cho vị trí đã có người, nằm ở `allowance`, do Quỹ bệnh viện chi, không trừ vào tiền đem chia. Phần của Quỹ bệnh viện và các ban tính lại từ bộ tỷ lệ khi xem, không lưu.
- **Công việc:** `tasks` · `task_people` · `task_steps`
- **Báo cáo, quân số:** `report_forms`, `report_rows` mẫu · số liệu, chốt kỳ, quân số ngày trong `schema/report.ts`; người vắng đọc từ `absences`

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
| *_attachments, *_comments, hsba_signatures | files, comments, record_signs |
| bhyt_sessions, bhyt_cases | claim_batches, claims, claim_issues |
| report_templates, _sections, _blocks, _rows, _columns, report_entries, report_snapshots | report_* |
| daily_strength_* | quân số trong `schema/report.ts`, absences |

Công cụ chuyển đếm và so từng bảng nguồn. Bảng tưởng là trống mà có dòng thì dừng, không im lặng bỏ. `--bo-sung <phân hệ>` chỉ thêm phân hệ mới viết xong, không đụng phần đang có.

**Có dữ liệu ở bản cũ mà không mang, và lý do** (còn nguyên trong bản sao lưu của phần mềm cũ):
| Bảng cũ | Số dòng | Lý do |
|---|---|---|
| notifications | 5.357 | Thông báo đã qua; việc còn chờ tính lại từ trạng thái |
| job_runs, scheduled_jobs | 27.082 · 10 | Vết chạy máy; bản mới có lịch việc nền riêng |
| kiosk_biometric_terminal_leases, kiosk_global_releases | 611 · 224 | Trạng thái mở máy theo ca, hết ca là hết hiệu lực. Lượt nhận phòng đã mang đủ |
| print_templates, print_template_versions | 9 · 6 | Mẫu kiểu cũ không dùng được với bộ in mới; mẫu đang dùng được dựng lại |
| studio_dashboards, utilities | 12 · 5 | Lối tắt và bảng số liệu dựng sẵn của phần mềm cũ |
| task_templates | 1 | Mẫu thử; bản mới dùng việc lặp lại |
| daily_strength_audits | 1 | Vết lưu cấu hình cột |
| duty_attendance_national_holiday_plans | 1 | Công thức sinh ngày nghỉ năm 2027; 16 ngày đã sinh nằm trong calendar_days |
| legal_entities, sites, warehouses | 1 · 1 · 1 | Dòng mặc định, chưa ai dùng |

## 5. Vai trò
Ai cũng có sẵn phần việc của **Nhân viên**; người có chức danh bác sĩ có thêm phần việc của **Bác sĩ**. Cả hai không phải giao; chỉ giao thêm vai trò dưới đây khi có việc thêm.
Phạm vi (khoa mình, một số khoa, toàn viện) chọn lúc giao và chỉ áp dụng cho vai trò đó.

| Vai trò | Làm được | Thay cho vai trò cũ |
|---|---|---|
| Quản trị tối cao | Mọi việc, kể cả phục hồi dữ liệu | SUPER_ADMIN |
| Quản trị phần mềm | Nhân sự, tài khoản, danh mục, cấu hình, sao lưu | (tách mới từ ADMIN) |
| Điều hành chuyên môn | Mọi phân hệ chuyên môn toàn viện, không quản trị tài khoản | ADMIN |
| Ban Giám đốc | Xem toàn viện, duyệt tài sản, giao việc | LANH_DAO, XEM_BAO_CAO |
| Kế hoạch tổng hợp | Lập tuần khám, công bố, chốt; tổng hợp báo cáo, quân số | KHTB, DIEU_PHOI_TRUC, DIEU_PHOI_NHAP_BAO_CAO |
| Trưởng khoa | Xem mọi việc của khoa, giao việc, kiểm kê | TRUONG_KHOA, QUAN_LY_CONG_VIEC |
| Thư ký khoa | Chấm công, lịch học, báo cáo tuần, quân số | NHAP_CHAM_CONG, DIEU_PHOI_CHAM_CONG, NHAP_BAO_CAO |
| Xếp lịch khám | Xếp người, khai lịch học và vắng | NGUOI_XEP_LICH_TRUC_KHOA (chỉ người đồng thời là thư ký khoa), DANG_KY_LICH_HOC |
| Bảo hiểm y tế | Đợt giám định, giao lỗi, đối chiếu, ICD-10 | BHYT, BAO_HIEM |
| Tài chính | Xem phiếu sửa hồ sơ; ký khi được giao | TAI_CHINH |
| Kế toán tài sản | Nguyên giá, hao mòn | KE_TOAN_TAI_SAN |
| Quản lý tài sản | Sổ, chứng từ, kiểm kê, bảo dưỡng | QL_TAI_SAN, QL_TAI_SAN_THEO_KHOA |
| Phiếu PT/TT của khoa | Lập, hoàn tất, mở lại phiếu PT/TT của khoa | (mới) |
| Quản lý PT/TT | Xem phiếu toàn viện, danh mục dịch vụ, giá, tỷ lệ chia | (mới) |

Mọi người đi làm tự có phần việc của nhân viên (xem lịch, công của mình, xin nghỉ, lập phiếu sửa hồ sơ, việc được giao). Người có chức danh bác sĩ tự có thêm phần sửa lỗi BHYT của mình.

- **Quyền ký giao đích danh** cho từng bước của quy trình, không đi kèm vai trò.
- Giao tạm thời có ngày hết hạn, dùng khi uỷ quyền.
- Khi chuyển: máy so quyền cũ và mới của từng người. Thiếu thì phải bù trước khi chạy; thừa thì liệt kê cho chủ dự án duyệt.

## 6. Máy chủ
- Mỗi phân hệ một thư mục: `routes.ts` nhận yêu cầu, `service.ts` làm việc với dữ liệu, quy tắc thuần ở `packages/rules`.
- Quyền hỏi bằng `reach(me, 'duty.arrange')`: trả về không có, chính mình, danh sách đơn vị, hoặc toàn viện. Mọi truy vấn lọc theo kết quả này.
- Đường dẫn `/api/<phân hệ>/…`; lỗi luôn có câu tiếng Việt và ô sai.
- Màn hình nhiều người cùng xem nhận thay đổi ngay qua kênh sự kiện (`/api/duty/live`); người lưu sau được báo khi có người vừa sửa, không ghi đè.
- Dịch vụ nhận diện khuôn mặt (`nhan-dien/`) chạy riêng trong mạng nội bộ Docker, bắt buộc khoá, không lưu ảnh. Tắt nó thì phần mềm vẫn chạy.

### Sao lưu, dọn dẹp, cập nhật
| Lớp | Cách làm | Dùng khi |
|---|---|---|
| Liên tục | pgBackRest: PostgreSQL đẩy nhật ký thay đổi sang kho mỗi 2 phút; Chủ nhật bản đủ, ngày khác chỉ phần đổi; giữ 14 ngày | Cần về đúng một phút, hoặc mất dữ liệu giữa ngày |
| Hằng ngày | Bản chép độc lập với đời PostgreSQL, cất vào kho restic; giữ theo ngày, tuần, tháng trong Cấu hình | Cần bản cũ hơn 14 ngày, hoặc chuyển sang máy khác |

- Cả hai kho mã hoá AES-256. Bản hằng ngày để nguyên không nén trước khi vào kho, để kho gộp được phần trùng.
- Bản nào cũng được nạp thử và đếm lại từng bảng mới tính là tốt. Chỗ nạp thử dùng bảng không ghi nhật ký nên không làm phình kho liên tục.
- Lấy lại dữ liệu theo giờ không đụng dữ liệu đang dùng: dựng ở chỗ riêng, cất thành một bản sao lưu, muốn phục hồi thì phục hồi như mọi bản khác.
- Mỗi Chủ nhật tự soát cả hai kho và tự diễn tập dựng lại dữ liệu. Diễn tập chốt số bảng tại một mốc giờ rồi so với đúng mốc đó; phần mềm mới cài chưa có bảng nào thì đợi.
- Kho liên tục hỏng hoặc đầy thì phần mềm vẫn chạy; nhật ký chờ quá 2 GB thì bỏ và báo lỗi, không chất đầy đĩa.
- Tự dọn mỗi đêm: phiên hết hạn, lịch sử đăng nhập và thông báo quá hạn, bản dữ liệu bị thay sau phục hồi quá 14 ngày, ảnh Docker cũ, bộ đệm dựng. Không bao giờ tự xoá dữ liệu nghiệp vụ và nhật ký thao tác.
- Sao lưu trễ, kho lỗi, đĩa quá 85%, lịch dọn không chạy: báo khẩn cho người có quyền sao lưu, mỗi việc một lần mỗi ngày.
- Cập nhật: bản mới phải chạy được trên bản sao dữ liệu thật và trả lời mọi trang đọc rồi mới được thay bản đang dùng. Có đổi dữ liệu thì chụp nguyên trạng ngay trước khi chuyển, hỏng thì trả về đúng nguyên trạng đó.

Khi phần mềm không mở được mà cần dữ liệu (chạy trong thư mục mã nguồn, máy phải còn `.env`):
1. Xem kho còn những bản nào: `docker compose run --rm --entrypoint pgbackrest sao-luu info`.
2. Hỏng riêng dữ liệu PostgreSQL: `bash trien-khai/dung-lai.sh`, thêm `"2026-12-26 14:05"` nếu muốn về một thời điểm. Lệnh giữ lại dữ liệu hỏng ở thư mục bên cạnh, không thành công thì để nguyên như cũ.
3. Mất cả máy: cài lại bằng mã nguồn và đúng tệp `.env` cũ, chép lại hai ổ `kho` và `du-lieu`, rồi làm bước 2.

## 7. Giao diện và thao tác
Hướng thiết kế: **bảng trực của bệnh viện**. Lưới ngày và người là hình ảnh chủ đạo, vạch đánh dấu hôm nay xuyên suốt mọi phân hệ có lịch. Quyết định chi tiết ở `.interface-design/system.md`.

| Khu | Mở ra thấy gì | Thao tác chính |
|---|---|---|
| Hôm nay | Việc đang chờ mình, ca hôm nay, ai vắng trong khoa | Bấm một việc là vào đúng chỗ làm |
| Lịch khám | Lưới phòng × ngày của tuần; ô thiếu người nổi lên | Bấm ô, gõ tên, Enter; kéo để đổi; chép tuần trước. Bác sĩ không tự đăng ký; lịch đã chốt thì thư ký khoa chọn người thay, điều hành duyệt |
| Máy phòng khám | Phòng nào đã có bác sĩ nhận, máy nào đang khoá | Mở một phòng hoặc mở khẩn cấp, có lý do |
| Lịch học | Lưới người × ngày của khoa | Chọn khoảng ngày, buổi, thứ trong tuần |
| Chấm công | Lưới người × ngày của tháng | Gõ ký hiệu thẳng vào ô, dán từ Excel, điền nhanh cả hàng |
| Tài sản | Ô tìm và quét mã; danh sách theo khoa | Chọn nhiều, lập một chứng từ |
| Kiểm kê | Tiến độ theo phòng | Quét liên tục, chỉ dừng ở máy sai |
| BHYT | Lượt điều trị xếp theo bác sĩ | Giao cả nhóm, bác sĩ sửa lần lượt |
| Sửa hồ sơ | Phiếu xếp theo bước đang chờ | Mở phiếu, ký ngay trong khung bên |
| Công việc | Việc của tôi, việc tôi giao | Đổi trạng thái tại chỗ |
| Báo cáo, quân số | Khoa nào nộp, khoa nào thiếu | Nhập như bảng tính, chép kỳ trước |

- Mỗi trang: tiêu đề, một nút chính, bộ lọc, nội dung. Chi tiết mở ở khung bên, không rời danh sách.
- Mọi danh sách dùng chung một bảng (`components/grid`). Đầu mỗi cột có phễu: xếp thứ tự, đặt điều kiện, chọn giá trị kèm số dòng, dán cả danh sách mã. Nút Cột: ẩn, hiện, đổi chỗ, đổi độ rộng; nhớ theo tài khoản, quản trị đặt được mặc định cho mọi người. Tệp Excel tải về theo đúng cột và phần đang lọc.
- Danh sách lớn do máy chủ lọc và chia trang (`ServerGrid`), danh sách ngắn lọc ngay trên máy (`LocalGrid`). Cột khai một lần ở `packages/rules`, hai bên cùng dùng nên lọc ra kết quả như nhau.
- Ma trận (bảng công, lịch tuần, vai trò) giữ kiểu riêng vì cột là ngày hoặc vai trò, không phải thuộc tính.
- Ô chọn (`components/select.tsx`): máy tính mở bảng riêng, từ 9 mục trở lên có ô tìm không cần dấu; điện thoại dùng bảng chọn của máy.
- Tìm nhanh toàn phần mềm bằng Ctrl K. Điện thoại có thanh dưới và thao tác một tay.
- Nút In ngay tại trang, có xem trước, PDF, Word, chỉnh mẫu.
- Mọi bản in dùng Times New Roman. Phông này của Microsoft, không được kèm theo phần mềm, nên bệnh viện tải tệp gốc lên ở trang Mẫu in (lưu trong cơ sở dữ liệu, đi cùng bản sao lưu). Chưa có thì tạm dùng Tinos, cùng độ rộng chữ.

### Nhận phòng khám bằng khuôn mặt
1. Máy phòng khám khoá màn hình và hiện mã QR khi phòng có ca. Bác sĩ quét bằng điện thoại, trang `/scan/<mã>` tự mở camera trước và tự gửi, không cần đăng nhập.
2. Chỉ người đang có tên trong ca đã công bố mới mở được. Đổi người trực hoặc hết ca thì máy khoá lại. Ngày không phải quét đặt trong Cấu hình.
3. Ảnh in, ảnh trên màn hình bị từ chối. Mã QR đổi liên tục, dùng một lần.
4. Khi có sự cố: mã mở máy của phòng Công nghệ thông tin, mở khẩn cấp từ phần mềm, hoặc đặt máy ở chế độ không khoá. Mọi lần mở đều vào nhật ký. Mất liên lạc với máy chủ thì máy tự mở, không để bác sĩ mắc kẹt.
5. Chương trình trên máy phòng khám của bản cũ dùng tiếp được, chỉ đổi địa chỉ máy chủ.

## 8. Bản in
Hai mẫu giữ nguyên được dựng lại từ định nghĩa cũ và so từng trang ảnh với bản cũ. Mẫu khác thiết kế mới theo Nghị định 30/2020 về thể thức, chung một bộ khung đầu trang, chữ ký, chân trang, chỉnh được trên giao diện.

## 9. Kiểm chứng
- Đếm và so tổng sau mỗi lần chuyển; số công từng người từng tháng và hao mòn từng tài sản phải bằng bản cũ.
- Đo với dữ liệu gấp 20 lần: danh sách dưới 200 ms, lưới tháng một khoa dưới 300 ms.
  Đo ngày 26/12/2026 trên dexx (1 CPU; 8.400 người, 740 đơn vị, 19.660 tài sản, 557.500 dòng nhật ký, 140.400 ô công): nhân sự 81 ms, nhật ký 37 ms (trước khi sửa 460), lịch tuần 164 ms, bảng công một khoa 306 ms (trước 1.000), tài sản 66 ms, BHYT 118 ms, còn lại dưới 60 ms. Chậm hơn mục tiêu: danh sách công của 740 đơn vị 0,4 giây, vắng mặt cả tháng 0,5 giây, hao mòn năm 0,8 giây, sổ tài sản cả năm 1,2 giây. Chưa đo bản cũ nên không có số so sánh.
- Phông chữ phải thử với "Đỗ số tấm Khẩn": hai dấu chồng nhau lệch là không dùng.
- Đếm số lần bấm cho việc thường làm, so với bản cũ. Không nêu con số chưa đo.

## 10. Không làm lại
Dự án và ghi giờ trong Công việc, việc tiên quyết, nhắn Telegram, khấu hao theo tháng, mua sắm nhiều bước, phụ tùng, bút toán kế toán: bản cũ không ai dùng. Cần lại thì thêm phân hệ, không ảnh hưởng dữ liệu đang có.
SQL Console, sơ đồ CSDL, báo cáo tuỳ biến: chờ chủ dự án quyết định.
