CREATE TABLE "pttt_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'NHAP' NOT NULL,
	"kcb" text NOT NULL,
	"kcb_key" text NOT NULL,
	"patient" text NOT NULL,
	"birth" text DEFAULT '' NOT NULL,
	"gender" text DEFAULT '' NOT NULL,
	"ref" text DEFAULT '' NOT NULL,
	"room" text DEFAULT '' NOT NULL,
	"unit_id" integer NOT NULL,
	"partner_unit_id" integer,
	"dept_count" integer DEFAULT 1 NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone,
	"mode" text NOT NULL,
	"method" text DEFAULT 'CHI_TIET' NOT NULL,
	"service_id" integer NOT NULL,
	"service_hh" text NOT NULL,
	"service_code" text NOT NULL,
	"service_name" text NOT NULL,
	"service_group" text DEFAULT '' NOT NULL,
	"klass" text DEFAULT '' NOT NULL,
	"qty" numeric(12, 3) DEFAULT 1 NOT NULL,
	"unit_price" bigint DEFAULT 0 NOT NULL,
	"price" bigint DEFAULT 0 NOT NULL,
	"cost" bigint,
	"paid" text DEFAULT 'CHO' NOT NULL,
	"base" bigint DEFAULT 0 NOT NULL,
	"people_total" bigint DEFAULT 0 NOT NULL,
	"fund_total" bigint DEFAULT 0 NOT NULL,
	"rule_id" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"proof_id" integer,
	"proof" jsonb,
	"done_at" timestamp with time zone,
	"done_by" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"search" text GENERATED ALWAYS AS (fold_vi(kcb || ' ' || patient || ' ' || ref || ' ' || service_code || ' ' || service_name)) STORED NOT NULL,
	CONSTRAINT "pttt_cases_dept" CHECK ("pttt_cases"."dept_count" in (1, 2))
);
--> statement-breakpoint
CREATE TABLE "pttt_funds" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"side" integer NOT NULL,
	"unit_id" integer,
	"percent" numeric(7, 4) NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pttt_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"position" integer NOT NULL,
	"person_id" integer,
	"staff_code" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"percent" numeric(7, 4),
	"amount" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pttt_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"service_id" integer NOT NULL,
	"from_day" date NOT NULL,
	"request" bigint DEFAULT 0 NOT NULL,
	"hospital" bigint DEFAULT 0 NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pttt_prices_positive" CHECK ("pttt_prices"."request" >= 0 and "pttt_prices"."hospital" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pttt_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"from_day" date NOT NULL,
	"basis" text DEFAULT '' NOT NULL,
	"official" boolean DEFAULT false NOT NULL,
	"config" jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pttt_services" (
	"id" serial PRIMARY KEY NOT NULL,
	"hh" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"group_name" text DEFAULT '' NOT NULL,
	"klass" text DEFAULT '' NOT NULL,
	"pending" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(hh || ' ' || code || ' ' || name)) STORED NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD CONSTRAINT "pttt_cases_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD CONSTRAINT "pttt_cases_partner_unit_id_units_id_fk" FOREIGN KEY ("partner_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD CONSTRAINT "pttt_cases_service_id_pttt_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."pttt_services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD CONSTRAINT "pttt_cases_rule_id_pttt_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."pttt_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_cases" ADD CONSTRAINT "pttt_cases_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_funds" ADD CONSTRAINT "pttt_funds_case_id_pttt_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."pttt_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_funds" ADD CONSTRAINT "pttt_funds_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_members" ADD CONSTRAINT "pttt_members_case_id_pttt_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."pttt_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_members" ADD CONSTRAINT "pttt_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pttt_prices" ADD CONSTRAINT "pttt_prices_service_id_pttt_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."pttt_services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_cases_pack_uq" ON "pttt_cases" USING btree ("kcb_key") WHERE "pttt_cases"."mode" = 'GOI' and "pttt_cases"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "pttt_cases_kcb_idx" ON "pttt_cases" USING btree ("kcb_key");--> statement-breakpoint
CREATE INDEX "pttt_cases_unit_idx" ON "pttt_cases" USING btree ("unit_id","start_at");--> statement-breakpoint
CREATE INDEX "pttt_cases_partner_idx" ON "pttt_cases" USING btree ("partner_unit_id");--> statement-breakpoint
CREATE INDEX "pttt_cases_start_idx" ON "pttt_cases" USING btree ("start_at");--> statement-breakpoint
CREATE INDEX "pttt_cases_service_idx" ON "pttt_cases" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "pttt_cases_rule_idx" ON "pttt_cases" USING btree ("rule_id");--> statement-breakpoint
CREATE INDEX "pttt_cases_search_idx" ON "pttt_cases" USING gin ("search" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_funds_uq" ON "pttt_funds" USING btree ("case_id","side");--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_members_uq" ON "pttt_members" USING btree ("case_id","position");--> statement-breakpoint
CREATE INDEX "pttt_members_person_idx" ON "pttt_members" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_prices_uq" ON "pttt_prices" USING btree ("service_id","from_day");--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_rules_day_uq" ON "pttt_rules" USING btree ("from_day");--> statement-breakpoint
CREATE UNIQUE INDEX "pttt_services_hh_uq" ON "pttt_services" USING btree ("hh");--> statement-breakpoint
CREATE INDEX "pttt_services_search_idx" ON "pttt_services" USING gin ("search" gin_trgm_ops);