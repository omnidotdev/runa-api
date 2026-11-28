CREATE TABLE "project_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"slot" text NOT NULL,
	"storage_key" text NOT NULL,
	"file_size" integer NOT NULL,
	"created_at" timestamp(6) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_media_slot_check" CHECK (slot in ('avatar', 'background'))
);
--> statement-breakpoint
ALTER TABLE "project_media" ADD CONSTRAINT "project_media_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_media_storage_key_index" ON "project_media" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "project_media_organization_id_index" ON "project_media" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "project_media_project_id_slot_index" ON "project_media" USING btree ("project_id","slot");