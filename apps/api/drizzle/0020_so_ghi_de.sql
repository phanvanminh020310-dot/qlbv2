ALTER TABLE "pttt_cases" ADD COLUMN "book_at" timestamp with time zone;--> statement-breakpoint
-- Phiếu nhập từ sổ trước bản này: lần sổ ghi vào phiếu là lúc lập. Ai đã sửa thì updated_at khác, nên vẫn được giữ khi nhập lại.
UPDATE "pttt_cases" SET "book_at" = "created_at" WHERE "book_key" IS NOT NULL;--> statement-breakpoint
-- Bỏ bộ mức phụ cấp từ 15/07/2026, thay bằng mức theo Thông tư 224/2026/TT-BQP có hiệu lực từ 11/12/2026. Chỉ đụng bộ đặt sẵn mà mức phụ cấp còn nguyên; tỷ lệ chia đã chỉnh thì giữ.
UPDATE "pttt_rules" SET "from_day" = '2026-12-11', "name" = 'Mức phụ cấp theo Thông tư 224/2026/TT-BQP', "basis" = 'Tỷ lệ: dự thảo quyết định 2027. Phụ cấp: Thông tư 224/2026/TT-BQP, hiệu lực từ 11/12/2026', "updated_at" = now(),
  "config" = jsonb_set("config", '{allowance}', '{"main":[280000,125000,65000,50000],"assistant":[200000,90000,50000,30000],"helper":[120000,70000,30000,15000],"procedureFactor":0.3}'::jsonb)
WHERE "from_day" = '2026-07-15' AND "config"->'allowance' @> '{"main":[560000,250000,130000,100000],"assistant":[400000,180000,100000,60000],"helper":[240000,140000,60000,40000]}'::jsonb AND NOT EXISTS (SELECT 1 FROM "pttt_rules" x WHERE x."from_day" = '2026-12-11');--> statement-breakpoint
UPDATE "pttt_rules" SET "name" = 'Mức trước 11/12/2026' WHERE "name" = 'Mức trước 15/07/2026' AND EXISTS (SELECT 1 FROM "pttt_rules" x WHERE x."from_day" = '2026-12-11');--> statement-breakpoint
-- Phiếu nháp của ca trước ngày hiệu lực về đúng bộ của ngày đó. Tiền không tự đổi: máy chủ bắt lưu lại để tính lại rồi mới cho hoàn tất. Phiếu đã hoàn tất giữ nguyên số tiền đã lưu.
UPDATE "pttt_cases" c SET "rule_id" = (SELECT x."id" FROM "pttt_rules" x WHERE x."from_day" <= (c."start_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date ORDER BY x."from_day" DESC LIMIT 1)
WHERE c."state" = 'NHAP' AND c."rule_id" IN (SELECT x."id" FROM "pttt_rules" x WHERE x."from_day" = '2026-12-11') AND (c."start_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date < '2026-12-11' AND EXISTS (SELECT 1 FROM "pttt_rules" x WHERE x."from_day" <= (c."start_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
