CREATE TABLE "product_project_grant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"product" text NOT NULL,
	"granted_by" text NOT NULL,
	"created_at" timestamp(6) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_project_grant_project_product_unique" UNIQUE("project_id","product")
);
--> statement-breakpoint
ALTER TABLE "product_project_grant" ADD CONSTRAINT "product_project_grant_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_project_grant" ADD CONSTRAINT "product_project_grant_column_id_column_id_fk" FOREIGN KEY ("column_id") REFERENCES "public"."column"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_project_grant_organization_id_idx" ON "product_project_grant" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "product_project_grant_column_id_idx" ON "product_project_grant" USING btree ("column_id");