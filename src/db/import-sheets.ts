/**
 * Loads a folder of Kashi's sheets, as his Slack export lays them out:
 *
 *   raw/<file id>.txt    the sheets
 *   data/files.jsonl     their file names and when each was posted
 *
 *   npm run sheets:import -- ~/Projects/kashi-context
 *
 * Anything already loaded is skipped, so run it again after every export. It
 * only adds, never deletes, and works on whatever DATABASE_URL points at.
 *
 * --reread also reads the sheets already in the database again, from their own
 * text: for after the parser changes.
 *
 * --demo is for a local database seeded with db:seed:demo. The sheets are real
 * but their games are over by the time you work on this page, so it also makes
 * up a game for each sheet of the newest batch, tomorrow night, with invented
 * odds around every line on it. The page says so while they're showing.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { desc, eq, gte, inArray, isNotNull, like, and } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { LEAGUE_CONFIG, type FeedLeague } from "../lib/odds/markets";
import { addDays, slateDateString, zonedTimeToUtc } from "../lib/slate-date";
import { importSheets, rereadSheets, type SheetFile } from "../lib/sheets/import";
import { games, lines, sheetPicks, sheets } from "./schema";

const args = process.argv.slice(2);
const demo = args.includes("--demo");
const dir = resolve((args.find((a) => !a.startsWith("--")) ?? process.env.KASHI_DIR ?? join(homedir(), "Projects/kashi-context")).replace(/^~/, homedir()));

function die(msg: string): never {
  console.error(`[sheets] ${msg}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL ?? die("DATABASE_URL is not set — copy .env.example to .env");
if (demo && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname)) die("--demo makes up games and odds: local databases only.");
const raw = join(dir, "raw");
if (!existsSync(raw)) {
  // Not everyone with the repo has the export; the rest of the demo stands without it.
  console.log(`[sheets] no ${raw}, so no sheets loaded.`);
  process.exit(demo ? 0 : 1);
}

const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client);

interface IndexRow {
  file_id: string;
  name: string;
  posted_utc: string;
}

async function main() {
  const indexFile = join(dir, "data/files.jsonl");
  const index = new Map<string, IndexRow>();
  if (existsSync(indexFile)) {
    for (const l of readFileSync(indexFile, "utf8").split("\n")) {
      if (!l.trim()) continue;
      const row = JSON.parse(l) as IndexRow;
      index.set(row.file_id, row);
    }
  }
  const files: SheetFile[] = readdirSync(raw)
    .filter((f) => f.endsWith(".txt"))
    .map((f) => {
      const id = f.slice(0, -4);
      const meta = index.get(id);
      return { text: readFileSync(join(raw, f), "utf8"), name: meta?.name ?? f, sourceId: id, postedAt: meta ? new Date(meta.posted_utc) : undefined };
    });
  const undated = files.filter((f) => !f.postedAt).length;
  if (undated) console.warn(`[sheets] ${undated} files aren't in data/files.jsonl, so they count as posted now.`);

  const r = await importSheets(db, files, null);
  for (const e of r.errors) console.warn(`[sheets] ${e}`);
  console.log(`[sheets] ${r.added} sheets added (${r.picks} picks), ${r.duplicates} already loaded, ${r.unparsed} lines unread.`);
  if (args.includes("--reread")) {
    const again = await rereadSheets(db);
    console.log(`[sheets] read ${again.sheets} stored sheets again: ${again.picks} picks, ${again.unparsed} lines unread.`);
  }
  if (demo) await demoOdds();
  await client.end();
}

/* ------------------------------------------------------------------- demo */

const BOOKS = [
  ["draftkings", "DraftKings"],
  ["fanduel", "FanDuel"],
  ["betmgm", "BetMGM"],
] as const;

const implied = (price: number) => (price < 0 ? -price / (100 - price) : 100 / (price + 100));
function american(p: number): number {
  const q = Math.min(0.94, Math.max(0.06, p));
  return q >= 0.5 ? -Math.max(100, Math.round((100 * q) / (1 - q) / 2) * 2) : Math.max(100, Math.round((100 * (1 - q)) / q / 2) * 2);
}

async function demoOdds() {
  const [newest] = await db.select({ at: sheets.postedAt }).from(sheets).orderBy(desc(sheets.postedAt)).limit(1);
  if (!newest) return;
  const batch = await db
    .select()
    .from(sheets)
    .where(and(eq(sheets.isLatest, true), gte(sheets.postedAt, new Date(newest.at.getTime() - 3600_000))));
  const day = addDays(slateDateString(), 1);
  const ids = batch.map((s) => `demo_sheet_${s.id}`);
  await db.update(sheetPicks).set({ result: null, resultValue: null }).where(isNotNull(sheetPicks.result));
  await db.update(sheets).set({ gameId: null }).where(like(sheets.gameId, "demo\\_%"));
  // The games themselves stay: a pick may have been made on one since the last run.
  await db.delete(lines).where(inArray(lines.gameId, ids));

  let count = 0;
  for (const s of batch) {
    const id = `demo_sheet_${s.id}`;
    const league = s.league as FeedLeague;
    const m = /^(\d{1,2}):(\d\d) ?([AP])M/i.exec(s.startLabel ?? "") ?? ["", "7", "30", "P"];
    const hour = (Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0);
    const commenceTime = zonedTimeToUtc(`${day}T${String(hour).padStart(2, "0")}:${m[2]}`);
    const fresh = { commenceTime, completed: false, homeScore: null, awayScore: null, propsSyncedAt: new Date() };
    await db.insert(games).values({
      id, league, sportKey: LEAGUE_CONFIG[league].sportKey, homeTeam: s.homeTeam, awayTeam: s.awayTeam,
      ...fresh,
    }).onConflictDoUpdate({ target: games.id, set: fresh });
    await db.update(sheets).set({ gameId: id }).where(eq(sheets.id, s.id));

    const rows: (typeof lines.$inferInsert)[] = [];
    const picks = await db.select().from(sheetPicks).where(and(eq(sheetPicks.sheetId, s.id), isNotNull(sheetPicks.marketKey)));
    for (const [i, p] of picks.entries()) {
      const market = p.marketKey!;
      const base = implied(p.price ?? -110);
      const other = p.outcome === "Over" ? "Under" : p.outcome === "Under" ? "Over" : p.outcome === s.homeTeam ? s.awayTeam : s.homeTeam;
      const spread = market === "spreads";
      const main = p.point === null ? null : Number(p.point);
      const yards = market.endsWith("_yds");
      const [size, sd] = yards ? [5, 22] : spread || market === "totals" ? [1, 12] : [1, Math.max(1.1, Math.abs(main ?? 0) * 0.42)];
      const steps = main === null ? [0] : [-3, -2, -1, 0, 1, 2, 3];
      for (const k of steps) {
        const point = main === null ? null : main + k * size;
        if (point !== null && !spread && point < 0.5) continue;
        // Easier numbers cost more: a lower over, a higher under, more points on a spread.
        const easier = p.outcome === "Over" ? -k : k;
        const logit = Math.log(base / (1 - base)) + (easier * size * 1.7) / sd;
        const prob = 1 / (1 + Math.exp(-logit));
        const alt = market === "totals" ? "alternate_totals" : spread ? "alternate_spreads" : `${market}_alternate`;
        for (const [b, [book, bookTitle]] of BOOKS.entries()) {
          const wobble = (((i * 7 + b * 5 + k * 3) % 5) - 2) * 0.004;
          const row = (outcome: string, pt: number | null, pr: number) =>
            rows.push({ gameId: id, marketKey: k === 0 ? market : alt, outcome, player: p.player, point: pt === null ? null : pt.toFixed(1), price: american(pr), book, bookTitle });
          row(p.outcome, point, prob + wobble);
          row(other, point === null ? null : spread ? 0 - point : point, 1.045 - prob - wobble);
        }
      }
    }
    for (let i = 0; i < rows.length; i += 400) await db.insert(lines).values(rows.slice(i, i + 400)).onConflictDoNothing();
    count += rows.length;
  }
  console.log(`[sheets] demo: ${batch.length} made-up games on ${day} with ${count} made-up prices, for the newest sheets.`);
}

main().catch(async (err) => {
  console.error("[sheets] failed:", err);
  await client.end();
  process.exit(1);
});
