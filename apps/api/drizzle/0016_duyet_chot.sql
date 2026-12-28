CREATE TABLE "pttt_months" (
	"id" serial PRIMARY KEY NOT NULL,
	"month" text NOT NULL,
	"people_total" bigint DEFAULT 0 NOT NULL,
	"fund_total" bigint DEFAULT 0 NOT NULL,
	"closed_by" integer,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_by" integer,
	"opened_at" timestamp with time zone,
	"reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "pttt_months_month" CHECK ("pttt_months"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "approved_by" integer;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD COLUMN "returned" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_sheet_rows" ADD COLUMN "money" jsonb;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD COLUMN "state" text DEFAULT 'HOAN_TAT' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD COLUMN "approved_by" integer;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD COLUMN "returned" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD COLUMN "rule" jsonb;--> statement-breakpoint
ALTER TABLE "pttt_months" ADD CONSTRAINT "pttt_months_closed_by_people_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_months" ADD CONSTRAINT "pttt_months_opened_by_people_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_months_closed_uq" ON "pttt_months" USING btree ("month") WHERE "pttt_months"."opened_at" is null;