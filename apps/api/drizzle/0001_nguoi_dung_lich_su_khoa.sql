CREATE TABLE "duty_attendance_department_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"department_id" integer NOT NULL,
	"effective_from" date NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "temp_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "duty_attendance_department_assignments" ADD CONSTRAINT "duty_attendance_department_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_attendance_department_assignments" ADD CONSTRAINT "duty_attendance_department_assignments_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_attendance_department_assignments" ADD CONSTRAINT "duty_attendance_department_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "duty_attendance_department_assignments_user_from_uq" ON "duty_attendance_department_assignments" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE INDEX "duty_attendance_department_assignments_department_from_idx" ON "duty_attendance_department_assignments" USING btree ("department_id","effective_from");