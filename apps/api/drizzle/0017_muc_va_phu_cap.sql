ALTER TABLE "pttt_cases" ADD COLUMN "timed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "section" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "allowance_total" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_members" ADD COLUMN "allowance" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_services" ADD COLUMN "section" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_services" ADD COLUMN "depts" integer;--> statement-breakpoint
ALTER TABLE "pttt_services" ADD CONSTRAINT "pttt_services_depts" CHECK ("pttt_services"."depts" in (1, 2));--> statement-breakpoint
-- Tách cột Nhóm cũ thành mục và số khoa làm, giống hàm parseGroup. Chữ cũ ở group_name giữ nguyên.
UPDATE "pttt_services" SET
	"depts" = CASE WHEN fold_vi("group_name") ~ '1 khoa' THEN 1 WHEN fold_vi("group_name") ~ '2 khoa' THEN 2 END,
	"section" = CASE
		WHEN fold_vi("group_name") ~ '^\s*(ko|khong) chia' THEN 'KO'
		WHEN fold_vi("group_name") ~ 'xe chuyen' THEN '4.6'
		ELSE coalesce(upper(substring(regexp_replace(fold_vi("group_name"), '(dvkt )?[12] khoa', ' ') from '(?:^\s*|muc )(i|[0-9](?:\.[0-9]{1,2})?)(?![0-9.a-z])')), '') END
WHERE "group_name" <> '';
