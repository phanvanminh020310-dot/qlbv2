ALTER TABLE "pttt_cases" ALTER COLUMN "service_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "book_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_cases_book_uq" ON "pttt_cases" USING btree ("book_key") WHERE "pttt_cases"."deleted_at" is null;