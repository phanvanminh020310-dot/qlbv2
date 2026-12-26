CREATE TABLE "absences" (
	"id" serial PRIMARY KEY NOT NULL,
	"person_id" integer NOT NULL,
	"unit_id" integer,
	"kind" text NOT NULL,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"part" text DEFAULT 'DAY' NOT NULL,
	"weekdays" smallint[] DEFAULT '{}' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'OK' NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"origin" text DEFAULT '' NOT NULL,
	CONSTRAINT "absences_days" CHECK ("absences"."from_day" <= "absences"."to_day")
);
--> statement-breakpoint
CREATE TABLE "clinic_rooms" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"unit_id" integer,
	"location" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duty_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"source" text DEFAULT 'ARRANGED' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duty_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"week_id" integer NOT NULL,
	"post_id" integer NOT NULL,
	"kind" text NOT NULL,
	"state" text NOT NULL,
	"asker_id" integer NOT NULL,
	"out_id" integer NOT NULL,
	"in_id" integer,
	"other_post_id" integer,
	"urgent" boolean DEFAULT false NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"peer_at" timestamp with time zone,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duty_posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"week_id" integer NOT NULL,
	"day" date NOT NULL,
	"room_id" integer NOT NULL,
	"shift_id" integer NOT NULL,
	"need" smallint DEFAULT 1 NOT NULL,
	"note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duty_shifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"span" text DEFAULT 'HALF' NOT NULL,
	"night" boolean DEFAULT false NOT NULL,
	"color" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duty_weeks" (
	"id" serial PRIMARY KEY NOT NULL,
	"start_day" date NOT NULL,
	"state" text DEFAULT 'DRAFT' NOT NULL,
	"lock_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone,
	"locked_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duty_weeks_monday" CHECK (extract(isodow from "duty_weeks"."start_day") = 1)
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"person_id" integer NOT NULL,
	"area" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "room_visits" (
	"id" serial PRIMARY KEY NOT NULL,
	"person_id" integer NOT NULL,
	"post_id" integer,
	"room_id" integer,
	"room_code" text DEFAULT '' NOT NULL,
	"shift_code" text DEFAULT '' NOT NULL,
	"person_name" text DEFAULT '' NOT NULL,
	"arrived_at" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone,
	"method" text NOT NULL,
	"late" boolean DEFAULT false NOT NULL,
	"score" real,
	"device" text DEFAULT '' NOT NULL,
	"origin" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinic_rooms" ADD CONSTRAINT "clinic_rooms_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_assignments" ADD CONSTRAINT "duty_assignments_post_id_duty_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."duty_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_assignments" ADD CONSTRAINT "duty_assignments_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_week_id_duty_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."duty_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_post_id_duty_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."duty_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_asker_id_people_id_fk" FOREIGN KEY ("asker_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_out_id_people_id_fk" FOREIGN KEY ("out_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_in_id_people_id_fk" FOREIGN KEY ("in_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_changes" ADD CONSTRAINT "duty_changes_other_post_id_duty_posts_id_fk" FOREIGN KEY ("other_post_id") REFERENCES "public"."duty_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_posts" ADD CONSTRAINT "duty_posts_week_id_duty_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."duty_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_posts" ADD CONSTRAINT "duty_posts_room_id_clinic_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."clinic_rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_posts" ADD CONSTRAINT "duty_posts_shift_id_duty_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."duty_shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_post_id_duty_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."duty_posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_visits" ADD CONSTRAINT "room_visits_room_id_clinic_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."clinic_rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "absences_person_idx" ON "absences" USING btree ("person_id","from_day","to_day");--> statement-breakpoint
CREATE INDEX "absences_unit_idx" ON "absences" USING btree ("unit_id","from_day");--> statement-breakpoint
CREATE INDEX "absences_days_idx" ON "absences" USING btree ("from_day","to_day");--> statement-breakpoint
CREATE INDEX "absences_wait_idx" ON "absences" USING btree ("created_at") WHERE "absences"."state" = 'WAIT';--> statement-breakpoint
CREATE UNIQUE INDEX "clinic_rooms_code_uq" ON "clinic_rooms" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE UNIQUE INDEX "duty_assignments_uq" ON "duty_assignments" USING btree ("post_id","person_id");--> statement-breakpoint
CREATE INDEX "duty_assignments_person_idx" ON "duty_assignments" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "duty_changes_state_idx" ON "duty_changes" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "duty_changes_asker_idx" ON "duty_changes" USING btree ("asker_id");--> statement-breakpoint
CREATE INDEX "duty_changes_in_idx" ON "duty_changes" USING btree ("in_id");--> statement-breakpoint
CREATE UNIQUE INDEX "duty_posts_uq" ON "duty_posts" USING btree ("day","room_id","shift_id");--> statement-breakpoint
CREATE INDEX "duty_posts_week_idx" ON "duty_posts" USING btree ("week_id");--> statement-breakpoint
CREATE UNIQUE INDEX "duty_shifts_code_uq" ON "duty_shifts" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE UNIQUE INDEX "duty_weeks_start_uq" ON "duty_weeks" USING btree ("start_day");--> statement-breakpoint
CREATE INDEX "notices_person_idx" ON "notices" USING btree ("person_id","id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notices_unread_idx" ON "notices" USING btree ("person_id") WHERE "notices"."read_at" is null;--> statement-breakpoint
CREATE INDEX "room_visits_post_idx" ON "room_visits" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "room_visits_person_idx" ON "room_visits" USING btree ("person_id","arrived_at");--> statement-breakpoint
CREATE INDEX "room_visits_at_idx" ON "room_visits" USING btree ("arrived_at");