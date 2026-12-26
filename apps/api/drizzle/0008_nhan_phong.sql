CREATE TABLE "kiosk_terminals" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_id" integer NOT NULL,
	"code" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"ip" text DEFAULT '' NOT NULL,
	"agent" text DEFAULT '' NOT NULL,
	"free" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kiosk_unlocks" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_id" integer NOT NULL,
	"terminal_id" integer,
	"method" text NOT NULL,
	"post_id" integer,
	"person_id" integer,
	"visit_id" integer,
	"roster" text DEFAULT '' NOT NULL,
	"opened_by" integer,
	"opened_name" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kiosk_terminals" ADD CONSTRAINT "kiosk_terminals_room_id_clinic_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."clinic_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_room_id_clinic_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."clinic_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_terminal_id_kiosk_terminals_id_fk" FOREIGN KEY ("terminal_id") REFERENCES "public"."kiosk_terminals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_post_id_duty_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."duty_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_visit_id_room_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."room_visits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_unlocks" ADD CONSTRAINT "kiosk_unlocks_opened_by_people_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kiosk_terminals_uq" ON "kiosk_terminals" USING btree ("room_id","code");--> statement-breakpoint
CREATE INDEX "kiosk_unlocks_open_idx" ON "kiosk_unlocks" USING btree ("room_id") WHERE "kiosk_unlocks"."ended_at" is null;