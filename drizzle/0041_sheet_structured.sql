ALTER TABLE "sheet_picks" ADD COLUMN "prob_at" jsonb;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "game_date" date;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "model" text;