ALTER TABLE "contents" ADD COLUMN "locale" text;--> statement-breakpoint
UPDATE "contents" SET "locale" = COALESCE((SELECT NULLIF(BTRIM("data"->>'locale'), '') FROM "settings" WHERE "namespace" = 'site' LIMIT 1), 'en-US') WHERE "locale" IS NULL;--> statement-breakpoint
ALTER TABLE "contents" ALTER COLUMN "locale" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "translation_group_id" uuid;--> statement-breakpoint
ALTER TABLE "terms" ADD COLUMN "locale" text;--> statement-breakpoint
UPDATE "terms" SET "locale" = COALESCE((SELECT NULLIF(BTRIM("data"->>'locale'), '') FROM "settings" WHERE "namespace" = 'site' LIMIT 1), 'en-US') WHERE "locale" IS NULL;--> statement-breakpoint
ALTER TABLE "terms" ALTER COLUMN "locale" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "terms" ADD COLUMN "translation_group_id" uuid;--> statement-breakpoint
ALTER TABLE "contents" DROP CONSTRAINT "contents_type_slug_unique";--> statement-breakpoint
ALTER TABLE "contents" ADD CONSTRAINT "contents_type_locale_slug_unique" UNIQUE("type","locale","slug");--> statement-breakpoint
ALTER TABLE "terms" DROP CONSTRAINT "terms_taxonomy_slug_unique";--> statement-breakpoint
ALTER TABLE "terms" ADD CONSTRAINT "terms_taxonomy_locale_slug_unique" UNIQUE("taxonomy","locale","slug");--> statement-breakpoint
DROP INDEX IF EXISTS "idx_contents_status_published";--> statement-breakpoint
CREATE INDEX "idx_contents_status_published" ON "contents" USING btree ("type","locale","status","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_contents_translation_group" ON "contents" USING btree ("translation_group_id");--> statement-breakpoint
CREATE INDEX "idx_terms_translation_group" ON "terms" USING btree ("translation_group_id");--> statement-breakpoint
CREATE INDEX "idx_terms_taxonomy_locale" ON "terms" USING btree ("taxonomy","locale");
