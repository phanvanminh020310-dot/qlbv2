DROP INDEX "activities_at_idx";--> statement-breakpoint
DROP INDEX "sign_ins_at_idx";--> statement-breakpoint
DROP INDEX "notices_person_idx";--> statement-breakpoint
DROP INDEX "vouchers_state_idx";--> statement-breakpoint
DROP INDEX "vouchers_day_idx";--> statement-breakpoint
CREATE INDEX "activities_at_idx" ON "activities" USING btree ("at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "sign_ins_at_idx" ON "sign_ins" USING btree ("at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "notices_person_idx" ON "notices" USING btree ("person_id","id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "vouchers_state_idx" ON "vouchers" USING btree ("state","day" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "vouchers_day_idx" ON "vouchers" USING btree ("day" DESC NULLS FIRST,"id" DESC NULLS FIRST);