CREATE TABLE "claim_batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"sheets" text[] DEFAULT '{}'::text[] NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_issues" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"drug_code" text DEFAULT '' NOT NULL,
	"substance" text DEFAULT '' NOT NULL,
	"drug_name" text DEFAULT '' NOT NULL,
	"dx_have" text DEFAULT '' NOT NULL,
	"dx_rule" text DEFAULT '' NOT NULL,
	"sheet" text DEFAULT '' NOT NULL,
	"verdict" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(error || ' ' || detail || ' ' || drug_code || ' ' || substance || ' ' || drug_name || ' ' || dx_have)) STORED NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_sheets" (
	"name" text PRIMARY KEY NOT NULL,
	"map" jsonb NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" integer NOT NULL,
	"code" text NOT NULL,
	"state" text DEFAULT 'OPEN' NOT NULL,
	"doctor" text DEFAULT '' NOT NULL,
	"unit" text DEFAULT '' NOT NULL,
	"assignee_id" integer,
	"assigned_by" integer,
	"assigned_at" timestamp with time zone,
	"confirmed_by" integer,
	"confirmed_at" timestamp with time zone,
	"fixed_by" integer,
	"fixed_at" timestamp with time zone,
	"closed_by" integer,
	"closed_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "icd_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"chapter" text DEFAULT '' NOT NULL,
	"chapter_name" text DEFAULT '' NOT NULL,
	"block" text DEFAULT '' NOT NULL,
	"parent" text DEFAULT '' NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"leaf" boolean DEFAULT true NOT NULL,
	"marker" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(code || ' ' || key || ' ' || name)) STORED NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claim_batches" ADD CONSTRAINT "claim_batches_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_issues" ADD CONSTRAINT "claim_issues_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_batch_id_claim_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."claim_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_assignee_id_people_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_batches_at_idx" ON "claim_batches" USING btree ("imported_at");--> statement-breakpoint
CREATE INDEX "claim_issues_claim_idx" ON "claim_issues" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_issues_error_idx" ON "claim_issues" USING btree ("error");--> statement-breakpoint
CREATE INDEX "claim_issues_search_idx" ON "claim_issues" USING gin ("search" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "claims_batch_code_uq" ON "claims" USING btree ("batch_id","code");--> statement-breakpoint
CREATE INDEX "claims_code_idx" ON "claims" USING btree ("code");--> statement-breakpoint
CREATE INDEX "claims_assignee_idx" ON "claims" USING btree ("assignee_id","state");--> statement-breakpoint
CREATE INDEX "claims_state_idx" ON "claims" USING btree ("state","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "icd_codes_key_uq" ON "icd_codes" USING btree ("key");--> statement-breakpoint
CREATE INDEX "icd_codes_chapter_idx" ON "icd_codes" USING btree ("chapter","key");--> statement-breakpoint
CREATE INDEX "icd_codes_search_idx" ON "icd_codes" USING gin ("search" gin_trgm_ops);