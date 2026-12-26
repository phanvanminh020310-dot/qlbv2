CREATE TABLE "comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"entity_id" integer NOT NULL,
	"person_id" integer,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "doc_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"body" text NOT NULL,
	"landscape" boolean DEFAULT false NOT NULL,
	"font_size" double precision DEFAULT 13 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_data" (
	"file_id" integer PRIMARY KEY NOT NULL,
	"data" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "record_flows" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"steps" jsonb NOT NULL,
	"unit_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"family" integer DEFAULT 0 NOT NULL,
	"current" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "record_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"state" text DEFAULT 'WAIT' NOT NULL,
	"flow_id" integer NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"step_key" text DEFAULT '' NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"created_by" integer,
	"requester_id" integer NOT NULL,
	"requester_name" text NOT NULL,
	"requester_title" text DEFAULT '' NOT NULL,
	"unit_id" integer,
	"unit_name" text DEFAULT '' NOT NULL,
	"patient" text NOT NULL,
	"birth" text DEFAULT '' NOT NULL,
	"gender" text DEFAULT '' NOT NULL,
	"visit_code" text DEFAULT '' NOT NULL,
	"card_no" text DEFAULT '' NOT NULL,
	"in_on" date,
	"out_on" date,
	"payer" text DEFAULT '' NOT NULL,
	"reason" text NOT NULL,
	"content" text NOT NULL,
	"amount" text DEFAULT '' NOT NULL,
	"returns" integer DEFAULT 0 NOT NULL,
	"return_note" text DEFAULT '' NOT NULL,
	"returned_by" integer,
	"returned_at" timestamp with time zone,
	"close_note" text DEFAULT '' NOT NULL,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" text GENERATED ALWAYS AS (fold_vi(code || ' ' || patient || ' ' || visit_code || ' ' || card_no || ' ' || requester_name || ' ' || unit_name || ' ' || content || ' ' || reason)) STORED NOT NULL
);
--> statement-breakpoint
CREATE TABLE "record_signs" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"step_key" text NOT NULL,
	"step_name" text DEFAULT '' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"person_id" integer NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"hash" text DEFAULT '' NOT NULL,
	"ip" text DEFAULT '' NOT NULL,
	"device" text DEFAULT '' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "path" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_data" ADD CONSTRAINT "file_data_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_requests" ADD CONSTRAINT "record_requests_flow_id_record_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."record_flows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_requests" ADD CONSTRAINT "record_requests_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_requests" ADD CONSTRAINT "record_requests_requester_id_people_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_requests" ADD CONSTRAINT "record_requests_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_signs" ADD CONSTRAINT "record_signs_request_id_record_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."record_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_signs" ADD CONSTRAINT "record_signs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comments_entity_idx" ON "comments" USING btree ("entity","entity_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "doc_templates_default_uq" ON "doc_templates" USING btree ("kind") WHERE "doc_templates"."is_default";--> statement-breakpoint
CREATE INDEX "doc_templates_kind_idx" ON "doc_templates" USING btree ("kind");--> statement-breakpoint
CREATE UNIQUE INDEX "record_flows_default_uq" ON "record_flows" USING btree ("is_default") WHERE "record_flows"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "record_requests_code_uq" ON "record_requests" USING btree ("code");--> statement-breakpoint
CREATE INDEX "record_requests_state_idx" ON "record_requests" USING btree ("state","step_key");--> statement-breakpoint
CREATE INDEX "record_requests_unit_idx" ON "record_requests" USING btree ("unit_id","created_at");--> statement-breakpoint
CREATE INDEX "record_requests_requester_idx" ON "record_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "record_requests_creator_idx" ON "record_requests" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "record_requests_at_idx" ON "record_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "record_requests_visit_idx" ON "record_requests" USING btree (upper("visit_code"));--> statement-breakpoint
CREATE INDEX "record_requests_search_idx" ON "record_requests" USING gin ("search" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "record_signs_uq" ON "record_signs" USING btree ("request_id","step_key");--> statement-breakpoint
CREATE INDEX "record_signs_person_idx" ON "record_signs" USING btree ("person_id");