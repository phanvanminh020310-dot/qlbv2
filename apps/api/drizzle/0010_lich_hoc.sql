-- Mô tả vai trò theo tên mới của trang Lịch học. Chỉ đổi khi mô tả vẫn là câu có sẵn, không đụng câu người dùng tự viết.
UPDATE "roles" SET "description" = 'Chấm công, lịch học, báo cáo tuần, quân số' WHERE "code" = 'THU_KY_KHOA' AND "description" = 'Chấm công, vắng mặt, báo cáo tuần, quân số';--> statement-breakpoint
UPDATE "roles" SET "description" = 'Xếp bác sĩ vào phòng khám, đăng ký lịch học' WHERE "code" = 'XEP_LICH' AND "description" = 'Xếp bác sĩ vào phòng khám, khai lịch học và vắng mặt';
