ALTER TABLE "media" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
UPDATE "media" SET "updated_at" = "created_at" WHERE "updated_at" IS NULL;--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "updated_at" SET NOT NULL;
