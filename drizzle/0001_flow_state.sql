CREATE TABLE "contact_flow_state" (
	"contact_id" bigint PRIMARY KEY NOT NULL,
	"flow_id" bigint NOT NULL,
	"flow_version" integer NOT NULL,
	"node_id" text NOT NULL,
	"wait" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "welcome_flow_id" bigint;--> statement-breakpoint
ALTER TABLE "contact_flow_state" ADD CONSTRAINT "contact_flow_state_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_flow_state" ADD CONSTRAINT "contact_flow_state_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."flows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Starter flows created before the graph format existed get a Start node.
UPDATE "flows" SET "draft" = '{"version":1,"nodes":[{"id":"start","type":"start","position":{"x":0,"y":120},"data":{"keywords":[],"match":"exact"}}],"edges":[]}'::jsonb WHERE "draft"->>'startNodeId' IS NULL AND jsonb_array_length("draft"->'nodes') = 0;
