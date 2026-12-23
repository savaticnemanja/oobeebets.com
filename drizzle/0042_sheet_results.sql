ALTER TABLE "sheet_picks" ADD COLUMN "size" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "sheet_picks" ADD COLUMN "result" "pick_status";--> statement-breakpoint
ALTER TABLE "sheet_picks" ADD COLUMN "result_value" numeric(7, 1);--> statement-breakpoint
CREATE INDEX "sheet_picks_player_idx" ON "sheet_picks" USING btree ("player");