/**
 * Writing Kashi's sheets to the database. It takes the connection rather than
 * importing it, so the admin actions and the command-line loader
 * (src/db/import-sheets.ts) go through the same code.
 */
import { createHash } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lte, notLike } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { games, sheetPicks, sheets } from "@/db/schema";
import { slateDateString } from "@/lib/slate-date";
import { parseSheets, sizeOf, type ParsedPick, type ParsedSheet } from "./parse";

type Db = Pick<PostgresJsDatabase<Record<string, unknown>>, "select" | "insert" | "update" | "delete">;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** The same game posted again within this long is a newer version of it. */
const REVISION_WINDOW = 4 * DAY;
/** A sheet is for the first game between its teams from just before it was posted to this long after. */
const GAME_WINDOW = 6 * DAY;

export interface SheetFile {
  text: string;
  name?: string;
  /** The Slack file id. Loading the same one twice does nothing. */
  sourceId?: string;
  postedAt?: Date;
}

export interface ImportSummary {
  added: number;
  duplicates: number;
  picks: number;
  /** Lines the parser couldn't read, across the sheets added. */
  unparsed: number;
  errors: string[];
  /** Games on the added sheets the odds feed doesn't have (yet). */
  noGame: string[];
}

export async function importSheets(db: Db, files: SheetFile[], importedBy: string | null): Promise<ImportSummary> {
  const errors: string[] = [];
  const parsed: Array<{ sheet: ParsedSheet; meta: SheetMeta }> = [];
  for (const file of files) {
    const r = parseSheets(file.text, file.name);
    errors.push(...r.errors);
    r.sheets.forEach((sheet, i) =>
      parsed.push({ sheet, meta: { fileName: file.name || null, sourceId: file.sourceId ? (i === 0 ? file.sourceId : `${file.sourceId}#${i + 1}`) : null, postedAt: file.postedAt ?? r.generatedAt } }),
    );
  }
  const out = await saveSheets(db, parsed, importedBy);
  return { ...out, errors: [...errors, ...out.errors] };
}

interface SheetMeta {
  fileName?: string | null;
  sourceId?: string | null;
  postedAt?: Date;
}

export async function saveSheets(db: Db, parsed: Array<{ sheet: ParsedSheet; meta: SheetMeta }>, importedBy: string | null): Promise<ImportSummary> {
  const out: ImportSummary = { added: 0, duplicates: 0, picks: 0, unparsed: 0, errors: [], noGame: [] };
  const ids: string[] = [];
  const touched = new Map<string, { league: string; away: string; home: string }>();
  for (const { sheet: s, meta } of parsed) {
    if (s.picks.length === 0) {
      out.errors.push(`No picks found for ${s.away} @ ${s.home}.`);
      continue;
    }
    const [row] = await db
      .insert(sheets)
      .values({
        sourceId: meta.sourceId ?? null,
        fileName: meta.fileName ?? null,
        league: s.league,
        awayTeam: s.away,
        homeTeam: s.home,
        startLabel: s.startLabel,
        postedAt: meta.postedAt ?? new Date(),
        gameDate: s.gameDate,
        model: s.model,
        format: s.format,
        script: s.script.join("\n") || null,
        projections: s.projections,
        unparsed: s.unparsed,
        raw: s.raw,
        contentHash: createHash("sha256").update(`${s.league}|${s.away}|${s.home}|${s.raw}${s.model ? `|${s.model}` : ""}`).digest("hex"),
        importedBy,
      })
      .onConflictDoNothing()
      .returning({ id: sheets.id });
    if (!row) {
      out.duplicates++;
      continue;
    }
    try {
      await db.insert(sheetPicks).values(s.picks.map((p, position) => pickRow(row.id, p, position)));
    } catch (err) {
      // A sheet without its picks would block a second try as a duplicate.
      await db.delete(sheets).where(eq(sheets.id, row.id));
      throw err;
    }
    ids.push(row.id);
    out.added++;
    out.picks += s.picks.length;
    out.unparsed += s.unparsed.length;
    touched.set(`${s.league}|${s.away}|${s.home}`, { league: s.league, away: s.away, home: s.home });
  }
  for (const m of touched.values()) await renumberVersions(db, m);
  if (out.added > 0) {
    await linkSheetsToGames(db);
    const lost = await db.select({ away: sheets.awayTeam, home: sheets.homeTeam }).from(sheets).where(and(inArray(sheets.id, ids), isNull(sheets.gameId)));
    out.noGame = lost.map((s) => `${s.away} @ ${s.home}`);
  }
  return out;
}

const str = (n: number | null) => (n === null ? null : String(n));

function pickRow(sheetId: string, p: ParsedPick, position: number): typeof sheetPicks.$inferInsert {
  return {
    sheetId,
    position,
    category: p.category,
    marketKey: p.marketKey,
    stat: p.stat,
    player: p.player,
    outcome: p.outcome,
    point: str(p.point),
    price: p.price,
    prob: str(p.prob),
    probAt: p.probAt,
    edge: str(p.edge),
    projection: str(p.projection),
    gap: str(p.gap),
    size: str(sizeOf(p)),
    section: p.section,
    raw: p.raw,
    checkNote: p.check,
  };
}

/**
 * Reads every stored sheet again from its own text, after the parser has
 * learned something. A bet already on the board keeps its link; results are
 * worked out afresh, since the line they were graded at may have changed.
 */
export async function rereadSheets(db: Db): Promise<{ sheets: number; picks: number; unparsed: number }> {
  const all = await db.select().from(sheets);
  const out = { sheets: 0, picks: 0, unparsed: 0 };
  for (const s of all) {
    // The structured format was read exactly the first time.
    if (s.format === "S") continue;
    const [parsed] = parseSheets(s.raw, `${s.league} slate ${s.awayTeam} at ${s.homeTeam}.txt`).sheets;
    if (!parsed || parsed.picks.length === 0) continue;
    const old = await db.select({ raw: sheetPicks.raw, pickId: sheetPicks.pickId }).from(sheetPicks).where(eq(sheetPicks.sheetId, s.id));
    const onBoard = new Map(old.filter((o) => o.pickId).map((o) => [o.raw, o.pickId]));
    await db.delete(sheetPicks).where(eq(sheetPicks.sheetId, s.id));
    await db.insert(sheetPicks).values(parsed.picks.map((p, i) => ({ ...pickRow(s.id, p, i), pickId: onBoard.get(p.raw) ?? null })));
    await db
      .update(sheets)
      .set({ format: parsed.format, projections: parsed.projections, unparsed: parsed.unparsed, script: parsed.script.join("\n") || null })
      .where(eq(sheets.id, s.id));
    out.sheets++;
    out.picks += parsed.picks.length;
    out.unparsed += parsed.unparsed.length;
  }
  return out;
}

/** Works out which posting of a game is the latest. Files can arrive in any order, so it's redone each time. */
export async function renumberVersions(db: Db, m: { league: string; away: string; home: string }): Promise<void> {
  const rows = await db
    .select({ id: sheets.id, postedAt: sheets.postedAt, gameDate: sheets.gameDate })
    .from(sheets)
    .where(and(eq(sheets.league, m.league), eq(sheets.awayTeam, m.away), eq(sheets.homeTeam, m.home)))
    .orderBy(asc(sheets.postedAt), asc(sheets.createdAt), asc(sheets.id));
  const runs: (typeof rows)[] = [];
  for (const r of rows) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    // With both dates known there's nothing to guess: these teams can meet twice in four days.
    const same = last && (last.gameDate && r.gameDate ? last.gameDate === r.gameDate : r.postedAt.getTime() - last.postedAt.getTime() <= REVISION_WINDOW);
    if (same) run.push(r);
    else runs.push([r]);
  }
  for (const run of runs) {
    for (const [i, r] of run.entries()) {
      await db.update(sheets).set({ version: i + 1, isLatest: i === run.length - 1 }).where(eq(sheets.id, r.id));
    }
  }
}

/** "7:10 PM" in New York, the way the sheets write a start. */
function etClock(d: Date): string {
  return d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
}

/**
 * Finds the feed game each unlinked sheet is about: the one on its date when it
 * gives one, else the next between those teams after it was posted. When the two teams meet
 * twice in the window, the start time on the sheet decides; else the first.
 * Also run when the page opens, because a sheet can be posted before the feed
 * has the game.
 */
export async function linkSheetsToGames(db: Db): Promise<number> {
  const open = await db.select().from(sheets).where(isNull(sheets.gameId));
  if (open.length === 0) return 0;
  const posted = open.flatMap((s) => [s.postedAt.getTime(), ...(s.gameDate ? [Date.parse(`${s.gameDate}T12:00:00Z`)] : [])]);
  const teams = [...new Set(open.map((s) => s.homeTeam))];
  const candidates = await db
    .select({ id: games.id, league: games.league, home: games.homeTeam, away: games.awayTeam, at: games.commenceTime })
    .from(games)
    .where(
      and(
        inArray(games.homeTeam, teams),
        // The local demo's invented games have invented scores, and these are real bets.
        // It ties sheets to games of its own (src/db/import-sheets.ts).
        notLike(games.id, "demo\\_%"),
        gte(games.commenceTime, new Date(Math.min(...posted) - DAY)),
        lte(games.commenceTime, new Date(Math.max(...posted) + GAME_WINDOW)),
      ),
    )
    .orderBy(asc(games.commenceTime));
  let linked = 0;
  for (const s of open) {
    const from = s.postedAt.getTime() - 3 * HOUR;
    const fits = candidates.filter(
      (g) =>
        g.league === s.league &&
        g.home === s.homeTeam &&
        g.away === s.awayTeam &&
        (s.gameDate ? slateDateString(g.at) === s.gameDate : g.at.getTime() >= from && g.at.getTime() <= from + GAME_WINDOW),
    );
    const clock = s.startLabel?.replace(/\s*[A-Z]{2,4}$/, (tz) => (/[AP]M$/i.test(tz.trim()) ? tz : "")).trim();
    const game = fits.find((g) => etClock(g.at) === clock) ?? fits[0];
    if (!game) continue;
    await db.update(sheets).set({ gameId: game.id }).where(eq(sheets.id, s.id));
    linked++;
  }
  return linked;
}
