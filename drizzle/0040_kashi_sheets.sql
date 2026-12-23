CREATE TABLE "sheet_picks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"category" "pick_category" NOT NULL,
	"market_key" text,
	"stat" text NOT NULL,
	"player" text,
	"outcome" text NOT NULL,
	"point" numeric(6, 1),
	"price" integer,
	"prob" numeric(5, 2),
	"edge" numeric(8, 2),
	"projection" numeric(7, 2),
	"gap" numeric(7, 2),
	"section" text,
	"raw" text NOT NULL,
	"check_note" text,
	"pick_id" uuid
);
--> statement-breakpoint
CREATE TABLE "sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text,
	"file_name" text,
	"league" text NOT NULL,
	"away_team" text NOT NULL,
	"home_team" text NOT NULL,
	"game_id" text,
	"start_label" text,
	"posted_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_latest" boolean DEFAULT true NOT NULL,
	"format" text NOT NULL,
	"script" text,
	"projections" text[] DEFAULT '{}'::text[] NOT NULL,
	"unparsed" text[] DEFAULT '{}'::text[] NOT NULL,
	"raw" text NOT NULL,
	"content_hash" text NOT NULL,
	"imported_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sheet_picks" ADD CONSTRAINT "sheet_picks_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_picks" ADD CONSTRAINT "sheet_picks_pick_id_picks_id_fk" FOREIGN KEY ("pick_id") REFERENCES "public"."picks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_imported_by_users_id_fk" FOREIGN KEY ("imported_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sheet_picks_position_unique" ON "sheet_picks" USING btree ("sheet_id","position");--> statement-breakpoint
CREATE INDEX "sheet_picks_pick_idx" ON "sheet_picks" USING btree ("pick_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sheets_source_unique" ON "sheets" USING btree ("source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sheets_content_unique" ON "sheets" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "sheets_posted_idx" ON "sheets" USING btree ("posted_at");--> statement-breakpoint
CREATE INDEX "sheets_matchup_idx" ON "sheets" USING btree ("league","away_team","home_team","posted_at");--> statement-breakpoint
CREATE INDEX "sheets_game_idx" ON "sheets" USING btree ("game_id");