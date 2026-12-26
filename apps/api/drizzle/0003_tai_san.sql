CREATE TABLE "asset_books" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"short_name" text DEFAULT '' NOT NULL,
	"prefix" text NOT NULL,
	"unit_id" integer,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"vouchers" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_dues" (
	"asset_id" integer NOT NULL,
	"kind" text NOT NULL,
	"every_months" integer DEFAULT 0 NOT NULL,
	"last_on" date,
	"due_on" date,
	"told_for" date,
	"told_late" boolean DEFAULT false NOT NULL,
	CONSTRAINT "asset_dues_asset_id_kind_pk" PRIMARY KEY("asset_id","kind")
);
--> statement-breakpoint
CREATE TABLE "asset_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"parent_id" integer,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text DEFAULT '' NOT NULL,
	"nature" text DEFAULT 'FIXED' NOT NULL,
	"life_months" integer DEFAULT 60 NOT NULL,
	"rate" numeric(6, 3) DEFAULT 0 NOT NULL,
	"care_months" integer DEFAULT 0 NOT NULL,
	"calibrate_months" integer DEFAULT 0 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_models" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"group_id" integer,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"section" text DEFAULT '' NOT NULL,
	"unit_name" text DEFAULT 'Cái' NOT NULL,
	"price" numeric(18, 2) DEFAULT 0 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"book_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	"model_id" integer,
	"name" text NOT NULL,
	"hostname" text DEFAULT '' NOT NULL,
	"model_name" text DEFAULT '' NOT NULL,
	"serial" text DEFAULT '' NOT NULL,
	"maker" text DEFAULT '' NOT NULL,
	"made_in" text DEFAULT '' NOT NULL,
	"made_year" integer,
	"specs" text DEFAULT '' NOT NULL,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"unit_name" text DEFAULT 'Cái' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_id" integer,
	"place_id" integer,
	"holder_id" integer,
	"status" text DEFAULT 'STORED' NOT NULL,
	"condition" text DEFAULT 'GOOD' NOT NULL,
	"grade" integer,
	"got_on" date,
	"used_on" date,
	"fund_id" integer,
	"supplier_id" integer,
	"papers" text DEFAULT '' NOT NULL,
	"cost" numeric(18, 2) DEFAULT 0 NOT NULL,
	"wear_from" date,
	"life_months" integer DEFAULT 60 NOT NULL,
	"rate" numeric(6, 3) DEFAULT 0 NOT NULL,
	"worn" numeric(18, 2) DEFAULT 0 NOT NULL,
	"worn_year" integer DEFAULT 0 NOT NULL,
	"open_worn" numeric(18, 2) DEFAULT 0 NOT NULL,
	"open_year" integer DEFAULT 0 NOT NULL,
	"counted_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"search" text GENERATED ALWAYS AS (fold_vi(code || ' ' || name || ' ' || hostname || ' ' || serial || ' ' || model_name || ' ' || maker || ' ' || (jsonb_path_query_array(extra, '$.*'))::text)) STORED NOT NULL,
	CONSTRAINT "assets_money" CHECK ("assets"."cost" >= 0 and "assets"."worn" >= 0 and "assets"."worn" <= "assets"."cost"),
	CONSTRAINT "assets_grade" CHECK ("assets"."grade" between 1 and 5),
	CONSTRAINT "assets_quantity" CHECK ("assets"."quantity" >= 1)
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" serial PRIMARY KEY NOT NULL,
	"unit_id" integer,
	"parent_id" integer,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'ROOM' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(code || ' ' || name)) STORED NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stocktake_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"stocktake_id" integer NOT NULL,
	"asset_id" integer,
	"code" text DEFAULT '' NOT NULL,
	"expected" boolean DEFAULT true NOT NULL,
	"book_unit_id" integer,
	"book_place_id" integer,
	"book_status" text DEFAULT '' NOT NULL,
	"book_condition" text DEFAULT '' NOT NULL,
	"book_cost" numeric(18, 2) DEFAULT 0 NOT NULL,
	"book_left" numeric(18, 2) DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'WAIT' NOT NULL,
	"unit_id" integer,
	"place_id" integer,
	"condition" text DEFAULT '' NOT NULL,
	"result" text DEFAULT '' NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"scans" integer DEFAULT 0 NOT NULL,
	"by" integer,
	"at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"settle" text DEFAULT '' NOT NULL,
	"voucher_id" integer,
	"sync" text DEFAULT '' NOT NULL,
	"first" jsonb,
	CONSTRAINT "stocktake_lines_what" CHECK ("stocktake_lines"."asset_id" is not null or "stocktake_lines"."code" <> '')
);
--> statement-breakpoint
CREATE TABLE "stocktake_scans" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"stocktake_id" integer NOT NULL,
	"client_id" text NOT NULL,
	"code" text NOT NULL,
	"line_id" integer,
	"outcome" text NOT NULL,
	"by" integer,
	"at" timestamp with time zone NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stocktakes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"state" text DEFAULT 'DRAFT' NOT NULL,
	"scope" jsonb NOT NULL,
	"planned_on" date,
	"blind" boolean DEFAULT false NOT NULL,
	"committee" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"member_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"decision_no" text DEFAULT '' NOT NULL,
	"conclusion" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" integer,
	"approved_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"tax_code" text DEFAULT '' NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voucher_lines" (
	"voucher_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"amount" numeric(18, 2) DEFAULT 0 NOT NULL,
	"condition" text,
	"note" text DEFAULT '' NOT NULL,
	"before" jsonb,
	"after" jsonb,
	CONSTRAINT "voucher_lines_voucher_id_asset_id_pk" PRIMARY KEY("voucher_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'DRAFT' NOT NULL,
	"day" date NOT NULL,
	"book_id" integer NOT NULL,
	"to_unit_id" integer,
	"to_place_id" integer,
	"to_holder_id" integer,
	"supplier_id" integer,
	"decision_no" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"stocktake_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"decision" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(code || ' ' || reason || ' ' || decision_no || ' ' || note)) STORED NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wear_lines" (
	"run_id" integer NOT NULL,
	"asset_id" integer NOT NULL,
	"unit_id" integer,
	"group_id" integer,
	"cost" numeric(18, 2) DEFAULT 0 NOT NULL,
	"before" numeric(18, 2) DEFAULT 0 NOT NULL,
	"amount" numeric(18, 2) DEFAULT 0 NOT NULL,
	"catch_up" numeric(18, 2) DEFAULT 0 NOT NULL,
	"after" numeric(18, 2) DEFAULT 0 NOT NULL,
	"before_year" integer DEFAULT 0 NOT NULL,
	"rule" text DEFAULT '' NOT NULL,
	"rate" numeric(8, 3) DEFAULT 0 NOT NULL,
	CONSTRAINT "wear_lines_run_id_asset_id_pk" PRIMARY KEY("run_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "wear_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"basis" text DEFAULT '' NOT NULL,
	"from_year" integer NOT NULL,
	"book_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"threshold" numeric(18, 2) DEFAULT 0 NOT NULL,
	"first_year" text DEFAULT 'FULL' NOT NULL,
	"use_asset_rate" boolean DEFAULT false NOT NULL,
	"spread" boolean DEFAULT true NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wear_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"year" integer NOT NULL,
	"book_id" integer,
	"state" text DEFAULT 'DONE' NOT NULL,
	"count" integer NOT NULL,
	"total" numeric(18, 2) DEFAULT 0 NOT NULL,
	"catch_up" numeric(18, 2) DEFAULT 0 NOT NULL,
	"policies" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"by" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_by" integer,
	"cancelled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "asset_books" ADD CONSTRAINT "asset_books_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_dues" ADD CONSTRAINT "asset_dues_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_groups" ADD CONSTRAINT "asset_groups_book_id_asset_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."asset_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_groups" ADD CONSTRAINT "asset_groups_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."asset_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_models" ADD CONSTRAINT "asset_models_book_id_asset_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."asset_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_models" ADD CONSTRAINT "asset_models_group_id_asset_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."asset_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_book_id_asset_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."asset_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_group_id_asset_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."asset_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_model_id_asset_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."asset_models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_holder_id_people_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_fund_id_catalog_items_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."catalog_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_book_unit_id_units_id_fk" FOREIGN KEY ("book_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_book_place_id_places_id_fk" FOREIGN KEY ("book_place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_scans" ADD CONSTRAINT "stocktake_scans_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_scans" ADD CONSTRAINT "stocktake_scans_line_id_stocktake_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."stocktake_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_book_id_asset_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."asset_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_to_unit_id_units_id_fk" FOREIGN KEY ("to_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_to_place_id_places_id_fk" FOREIGN KEY ("to_place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_to_holder_id_people_id_fk" FOREIGN KEY ("to_holder_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wear_lines" ADD CONSTRAINT "wear_lines_run_id_wear_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."wear_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wear_lines" ADD CONSTRAINT "wear_lines_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wear_runs" ADD CONSTRAINT "wear_runs_book_id_asset_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."asset_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "asset_books_code_uq" ON "asset_books" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "asset_dues_due_idx" ON "asset_dues" USING btree ("due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_groups_code_uq" ON "asset_groups" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "asset_groups_parent_idx" ON "asset_groups" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_models_code_uq" ON "asset_models" USING btree ("book_id",lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "asset_models_group_idx" ON "asset_models" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assets_code_uq" ON "assets" USING btree (lower(btrim("code"))) WHERE "assets"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "assets_unit_idx" ON "assets" USING btree ("unit_id","status");--> statement-breakpoint
CREATE INDEX "assets_book_idx" ON "assets" USING btree ("book_id","group_id");--> statement-breakpoint
CREATE INDEX "assets_group_idx" ON "assets" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "assets_place_idx" ON "assets" USING btree ("place_id");--> statement-breakpoint
CREATE INDEX "assets_model_idx" ON "assets" USING btree ("model_id");--> statement-breakpoint
CREATE INDEX "assets_holder_idx" ON "assets" USING btree ("holder_id");--> statement-breakpoint
CREATE INDEX "assets_serial_idx" ON "assets" USING btree (lower(btrim("serial"))) WHERE "assets"."serial" <> '';--> statement-breakpoint
CREATE INDEX "assets_host_idx" ON "assets" USING btree (lower(btrim("hostname"))) WHERE "assets"."hostname" <> '';--> statement-breakpoint
CREATE INDEX "assets_search_idx" ON "assets" USING gin ("search" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "places_code_uq" ON "places" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "places_unit_idx" ON "places" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "places_parent_idx" ON "places" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktake_lines_asset_uq" ON "stocktake_lines" USING btree ("stocktake_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktake_lines_code_uq" ON "stocktake_lines" USING btree ("stocktake_id",lower(btrim("code"))) WHERE "stocktake_lines"."asset_id" is null;--> statement-breakpoint
CREATE INDEX "stocktake_lines_unit_idx" ON "stocktake_lines" USING btree ("stocktake_id","book_unit_id");--> statement-breakpoint
CREATE INDEX "stocktake_lines_asset_idx" ON "stocktake_lines" USING btree ("asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktake_scans_client_uq" ON "stocktake_scans" USING btree ("stocktake_id","client_id");--> statement-breakpoint
CREATE INDEX "stocktake_scans_line_idx" ON "stocktake_scans" USING btree ("line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktakes_code_uq" ON "stocktakes" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "stocktakes_state_idx" ON "stocktakes" USING btree ("state");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_uq" ON "suppliers" USING btree (lower(btrim("name")));--> statement-breakpoint
CREATE INDEX "voucher_lines_asset_idx" ON "voucher_lines" USING btree ("asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_code_uq" ON "vouchers" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE INDEX "vouchers_state_idx" ON "vouchers" USING btree ("state","day" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "vouchers_day_idx" ON "vouchers" USING btree ("day" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "vouchers_unit_idx" ON "vouchers" USING btree ("to_unit_id");--> statement-breakpoint
CREATE INDEX "wear_lines_asset_idx" ON "wear_lines" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "wear_runs_year_idx" ON "wear_runs" USING btree ("year");