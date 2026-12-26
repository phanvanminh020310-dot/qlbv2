CREATE TABLE "grid_layouts" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"person_id" integer,
	"layout" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "grid_layouts" ADD CONSTRAINT "grid_layouts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "grid_layouts_uq" ON "grid_layouts" USING btree ("name",coalesce("person_id", 0));--> statement-breakpoint
CREATE INDEX "grid_layouts_person_idx" ON "grid_layouts" USING btree ("person_id");