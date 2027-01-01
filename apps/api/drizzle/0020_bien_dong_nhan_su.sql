CREATE TABLE "person_leaves" (
	"person_id" integer NOT NULL,
	"last_day" date NOT NULL,
	"back_day" date,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_leaves_person_id_last_day_pk" PRIMARY KEY("person_id","last_day")
);
--> statement-breakpoint
CREATE TABLE "person_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"person_id" integer,
	"from_unit_id" integer,
	"to_unit_id" integer,
	"wait_unit_id" integer,
	"day" date NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"state" text NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "person_leaves" ADD CONSTRAINT "person_leaves_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_requests" ADD CONSTRAINT "person_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_requests" ADD CONSTRAINT "person_requests_from_unit_id_units_id_fk" FOREIGN KEY ("from_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_requests" ADD CONSTRAINT "person_requests_to_unit_id_units_id_fk" FOREIGN KEY ("to_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_requests" ADD CONSTRAINT "person_requests_wait_unit_id_units_id_fk" FOREIGN KEY ("wait_unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_requests_state_idx" ON "person_requests" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "person_requests_person_idx" ON "person_requests" USING btree ("person_id");
--> statement-breakpoint
-- Vai trò đã có trên máy đang chạy không tự nhận quyền mới, nên thêm ở đây. Chỉ thêm, không bớt quyền nào.
UPDATE roles SET permissions = permissions || ARRAY['staff.report'] WHERE code IN ('THU_KY_KHOA', 'TRUONG_KHOA') AND NOT ('staff.report' = ANY(permissions));
--> statement-breakpoint
UPDATE roles SET permissions = permissions || ARRAY['staff.report', 'staff.approve'] WHERE code IN ('DIEU_HANH', 'QUAN_TRI') AND NOT ('staff.approve' = ANY(permissions));
