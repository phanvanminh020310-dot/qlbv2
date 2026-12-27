CREATE TABLE "pttt_sheet_rows" (
	"id" serial PRIMARY KEY NOT NULL,
	"sheet_id" integer NOT NULL,
	"group_name" text NOT NULL,
	"kcb" text DEFAULT '' NOT NULL,
	"patient" text DEFAULT '' NOT NULL,
	"service" text DEFAULT '' NOT NULL,
	"base" bigint DEFAULT 0 NOT NULL,
	"main_unit_id" integer NOT NULL,
	"partner_unit_id" integer,
	"method" text DEFAULT 'CHI_TIET' NOT NULL,
	"team" jsonb NOT NULL,
	CONSTRAINT "pttt_sheet_rows_base" CHECK ("pttt_sheet_rows"."base" > 0)
);
--> statement-breakpoint
CREATE TABLE "pttt_sheets" (
	"id" serial PRIMARY KEY NOT NULL,
	"unit_id" integer NOT NULL,
	"month" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pttt_sheets_month" CHECK ("pttt_sheets"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
ALTER TABLE "pttt_sheet_rows" ADD CONSTRAINT "pttt_sheet_rows_sheet_id_pttt_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."pttt_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_sheet_rows" ADD CONSTRAINT "pttt_sheet_rows_main_unit_id_units_id_fk" FOREIGN KEY ("main_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_sheet_rows" ADD CONSTRAINT "pttt_sheet_rows_partner_unit_id_units_id_fk" FOREIGN KEY ("partner_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_sheets" ADD CONSTRAINT "pttt_sheets_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pttt_sheet_rows_sheet_idx" ON "pttt_sheet_rows" USING btree ("sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_sheets_uq" ON "pttt_sheets" USING btree ("unit_id","month");