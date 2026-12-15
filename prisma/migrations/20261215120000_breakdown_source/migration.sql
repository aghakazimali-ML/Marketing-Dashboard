-- Marks website breakdown rows that were typed in by a person ("manual") so a later fetch never overwrites them.
-- Additive and nullable: existing rows (all fetched) keep NULL.
ALTER TABLE "WebsiteBreakdown" ADD COLUMN "source" TEXT;
