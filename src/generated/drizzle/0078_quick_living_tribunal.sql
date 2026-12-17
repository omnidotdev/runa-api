CREATE TABLE "product_task_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"task_id" uuid NOT NULL,
	"created_at" timestamp(6) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_task_request_grant_key_unique" UNIQUE("grant_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "product_task_request" ADD CONSTRAINT "product_task_request_grant_id_product_project_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."product_project_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_task_request" ADD CONSTRAINT "product_task_request_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_task_request_task_id_idx" ON "product_task_request" USING btree ("task_id");