CREATE TABLE "headcount_aways" (
	"headcount_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"reason" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	CONSTRAINT "headcount_aways_headcount_id_person_id_pk" PRIMARY KEY("headcount_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "headcount_days" (
	"day" date PRIMARY KEY NOT NULL,
	"confirmed_by" integer,
	"confirmed_at" timestamp with time zone,
	"open_until" timestamp with time zone,
	"open_units" integer[] DEFAULT '{}'::int[] NOT NULL,
	"open_reason" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "headcount_units" (
	"unit_id" integer PRIMARY KEY NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "headcounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"unit_id" integer NOT NULL,
	"total" integer NOT NULL,
	"types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"signed_by" integer,
	"signed_name" text DEFAULT '' NOT NULL,
	"signed_at" timestamp with time zone,
	"hash" text DEFAULT '' NOT NULL,
	"changed" boolean DEFAULT false NOT NULL,
	"updated_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "headcounts_total" CHECK ("headcounts"."total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "report_closings" (
	"id" serial PRIMARY KEY NOT NULL,
	"form_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"closed_by" integer,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_by" integer,
	"opened_at" timestamp with time zone,
	"reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "report_closings_days" CHECK ("report_closings"."from_day" <= "report_closings"."to_day")
);
--> statement-breakpoint
CREATE TABLE "report_days" (
	"form_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"day" date NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_days_form_id_unit_id_day_pk" PRIMARY KEY("form_id","unit_id","day")
);
--> statement-breakpoint
CREATE TABLE "report_forms" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"unit_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"body" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "report_values" (
	"form_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"day" date NOT NULL,
	"row_key" text NOT NULL,
	"col_key" text NOT NULL,
	"value" double precision NOT NULL,
	CONSTRAINT "report_values_form_id_unit_id_day_row_key_col_key_pk" PRIMARY KEY("form_id","unit_id","day","row_key","col_key")
);
--> statement-breakpoint
ALTER TABLE "headcount_aways" ADD CONSTRAINT "headcount_aways_headcount_id_headcounts_id_fk" FOREIGN KEY ("headcount_id") REFERENCES "public"."headcounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "headcount_aways" ADD CONSTRAINT "headcount_aways_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "headcount_units" ADD CONSTRAINT "headcount_units_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "headcounts" ADD CONSTRAINT "headcounts_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_closings" ADD CONSTRAINT "report_closings_form_id_report_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."report_forms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_closings" ADD CONSTRAINT "report_closings_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_days" ADD CONSTRAINT "report_days_form_id_report_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."report_forms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_days" ADD CONSTRAINT "report_days_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_values" ADD CONSTRAINT "report_values_form_id_report_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."report_forms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_values" ADD CONSTRAINT "report_values_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "headcount_aways_person_idx" ON "headcount_aways" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "headcounts_day_unit_uq" ON "headcounts" USING btree ("day","unit_id");--> statement-breakpoint
CREATE INDEX "report_closings_unit_idx" ON "report_closings" USING btree ("form_id","unit_id","from_day") WHERE "report_closings"."opened_at" is null;--> statement-breakpoint
CREATE INDEX "report_days_day_idx" ON "report_days" USING btree ("form_id","day");--> statement-breakpoint
CREATE INDEX "report_values_day_idx" ON "report_values" USING btree ("form_id","day");