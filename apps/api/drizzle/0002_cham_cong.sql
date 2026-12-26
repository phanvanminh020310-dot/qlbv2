CREATE TABLE "time_checks" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"expression" text NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"group_name" text DEFAULT '' NOT NULL,
	"color" text DEFAULT '' NOT NULL,
	"value" numeric(8, 2) DEFAULT 1 NOT NULL,
	"role" text DEFAULT 'NONE' NOT NULL,
	"cuts_workday" boolean DEFAULT false NOT NULL,
	"away" text,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_codes_upper" CHECK ("time_codes"."code" = upper("time_codes"."code"))
);
--> statement-breakpoint
CREATE TABLE "time_columns" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"parent_id" integer,
	"key" text DEFAULT '' NOT NULL,
	"name" text NOT NULL,
	"formula" text DEFAULT '' NOT NULL,
	"color" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_columns_key" CHECK (("time_columns"."kind" = 'GROUP') = ("time_columns"."key" = ''))
);
--> statement-breakpoint
CREATE TABLE "time_marks" (
	"person_id" integer NOT NULL,
	"day" date NOT NULL,
	"code_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"by" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_marks_person_id_day_code_id_pk" PRIMARY KEY("person_id","day","code_id")
);
--> statement-breakpoint
CREATE TABLE "time_months" (
	"unit_id" integer NOT NULL,
	"month" text NOT NULL,
	"state" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"by" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"frozen" jsonb,
	CONSTRAINT "time_months_unit_id_month_pk" PRIMARY KEY("unit_id","month"),
	CONSTRAINT "time_months_frozen" CHECK (("time_months"."state" = 'LOCKED') = ("time_months"."frozen" is not null))
);
--> statement-breakpoint
CREATE TABLE "time_notes" (
	"person_id" integer NOT NULL,
	"day" date NOT NULL,
	"unit_id" integer NOT NULL,
	"note" text NOT NULL,
	"by" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_notes_person_id_day_pk" PRIMARY KEY("person_id","day")
);
--> statement-breakpoint
CREATE TABLE "time_values" (
	"unit_id" integer NOT NULL,
	"month" text NOT NULL,
	"person_id" integer NOT NULL,
	"column_id" integer NOT NULL,
	"value" text NOT NULL,
	"by" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_values_unit_id_month_person_id_column_id_pk" PRIMARY KEY("unit_id","month","person_id","column_id"),
	CONSTRAINT "time_values_month" CHECK ("time_values"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
ALTER TABLE "time_columns" ADD CONSTRAINT "time_columns_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."time_columns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_marks" ADD CONSTRAINT "time_marks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_marks" ADD CONSTRAINT "time_marks_code_id_time_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."time_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_marks" ADD CONSTRAINT "time_marks_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_months" ADD CONSTRAINT "time_months_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_notes" ADD CONSTRAINT "time_notes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_notes" ADD CONSTRAINT "time_notes_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_values" ADD CONSTRAINT "time_values_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_values" ADD CONSTRAINT "time_values_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_values" ADD CONSTRAINT "time_values_column_id_time_columns_id_fk" FOREIGN KEY ("column_id") REFERENCES "public"."time_columns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "time_codes_code_uq" ON "time_codes" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE UNIQUE INDEX "time_columns_key_uq" ON "time_columns" USING btree (lower(btrim("key"))) WHERE "time_columns"."key" <> '';--> statement-breakpoint
CREATE INDEX "time_marks_unit_idx" ON "time_marks" USING btree ("unit_id","day");--> statement-breakpoint
CREATE INDEX "time_marks_code_idx" ON "time_marks" USING btree ("code_id");--> statement-breakpoint
CREATE INDEX "time_notes_unit_idx" ON "time_notes" USING btree ("unit_id","day");--> statement-breakpoint
CREATE INDEX "time_values_column_idx" ON "time_values" USING btree ("column_id");--> statement-breakpoint
CREATE INDEX "time_values_person_idx" ON "time_values" USING btree ("person_id");