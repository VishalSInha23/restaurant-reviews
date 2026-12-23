-- Split 'indian' into north/south and add 'multi'. Hand-edited from the drizzle-kit output:
-- the generated version drops and recreates the enum, which fails for existing 'indian'
-- rows. Renaming keeps those rows (they become 'north_indian') and the value order matches
-- core CUISINES (the db test compares them).
ALTER TYPE "public"."cuisine" RENAME VALUE 'indian' TO 'north_indian';--> statement-breakpoint
ALTER TYPE "public"."cuisine" ADD VALUE 'south_indian' AFTER 'north_indian';--> statement-breakpoint
ALTER TYPE "public"."cuisine" ADD VALUE 'multi' BEFORE 'other';
