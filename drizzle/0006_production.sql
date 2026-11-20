CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "verify_token" text;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "verified_at" timestamp with time zone;
--> statement-breakpoint
-- Domains added before verification existed (seeded/admin-added) are trusted.
UPDATE "domains" SET "verified_at" = now() WHERE "verified_at" IS NULL;
