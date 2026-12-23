"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditLog, games, lines, picks, selections, sheetPicks, sheets, slates, statPlayers } from "@/db/schema";
import { createPickAction } from "@/app/actions/admin";
import { rateLimit, requireAdmin, type AuthContext } from "@/lib/auth";
import { baseMarket, gradeLine, isGameMarket } from "@/lib/odds/markets";
import { playerKey } from "@/lib/odds/props";
import { statsConfigured } from "@/lib/players/balldontlie";
import { ensureGameAlternates, ensureGameProps, feedConfigured } from "@/lib/odds/sync";
import { gradeSheets, fetchSheetResults } from "@/lib/sheets/results";
import { getPlayerCalls, type Call } from "@/lib/sheets/store";
import { importSheets, renumberVersions, saveSheets, type ImportSummary } from "@/lib/sheets/import";
import { betsToSheets, explainIssues, sheetPushSchema } from "@/lib/sheets/structured";
import { slateDateString } from "@/lib/slate-date";

type Result = { ok: true; message: string } | { ok: false; error: string };
type Warned = Result & { warnings?: string[] };

async function audit(actor: AuthContext, action: string, entityId: string | null, meta: Record<string, unknown>) {
  await db.insert(auditLog).values({ actorId: actor.user.id, actorEmail: actor.user.email, action, entity: "sheet", entityId, meta });
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/* --------------------------------------------------------------- import */

const importSchema = z
  .array(
    z.object({
      text: z.string().min(1, "There's nothing to read").max(200_000, "That file is too big to be a sheet"),
      name: z.string().max(300).optional(),
      sourceId: z.string().max(100).optional(),
      postedAt: z.coerce.date().max(new Date(8.64e15)).optional(),
    }),
  )
  .min(1, "Paste a sheet or choose files first")
  .max(400, "400 files at a time is the most");

/** Reads pasted text or dropped files into sheets. One already loaded is skipped, so re-sending a folder is safe. */
export async function importSheetsAction(files: z.input<typeof importSchema>): Promise<Warned> {
  const actor = await requireAdmin();
  const parsed = importSchema.safeParse(files);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Couldn't read that" };
  const r = await importSheets(db, parsed.data, actor.user.id);
  if (r.added === 0 && r.duplicates === 0) return { ok: false, error: r.errors[0] ?? "No sheets found in that.", warnings: r.errors.slice(1) };
  return imported(actor, r);
}

async function imported(actor: AuthContext, r: ImportSummary): Promise<Warned> {
  if (r.added > 0) {
    await audit(actor, "sheet.imported", null, { sheets: r.added, picks: r.picks, unparsed: r.unparsed });
    // An older sheet's game may be over and its result on file already.
    await gradeSheets();
  }
  revalidatePath("/admin", "layout");
  const parts = [
    r.added > 0 ? `${plural(r.added, "sheet")} added, ${plural(r.picks, "pick")}` : "Nothing new",
    r.duplicates > 0 ? `${r.duplicates} already here` : null,
    r.unparsed > 0 ? `${plural(r.unparsed, "line")} couldn't be read` : null,
  ];
  const warnings = [...r.errors];
  if (r.noGame.length) warnings.push(`Not in the odds feed yet, so no lines to move: ${r.noGame.join(", ")}.`);
  return { ok: true, message: `${parts.filter(Boolean).join(" · ")}.`, warnings };
}

/**
 * Structured bets, straight from the model or from Claude: all of them, or none
 * and every reason why. `dryRun` checks them, players included, and saves
 * nothing.
 */
export async function pushSheetsAction(push: unknown, dryRun = false): Promise<Warned> {
  const actor = await requireAdmin();
  const parsed = sheetPushSchema.safeParse(push);
  if (!parsed.success) {
    const all = explainIssues(parsed.error.issues, (i) => `Bet ${i + 1}`);
    return { ok: false, error: `Nothing was loaded. ${all.slice(0, 20).join("; ")}${all.length > 20 ? `; and ${all.length - 20} more` : ""}.` };
  }
  const built = betsToSheets(parsed.data);
  const strangers = await unknownPlayers(parsed.data.bets);
  const warnings = strangers.length ? [`Not a player we have stats for, so check the spelling: ${strangers.join(", ")}.`] : [];
  if (dryRun) return { ok: true, message: `Good to send: ${plural(built.length, "sheet")}, ${plural(parsed.data.bets.length, "pick")}. Nothing was saved.`, warnings };
  const postedAt = parsed.data.generatedAt ? new Date(parsed.data.generatedAt) : undefined;
  const r = await saveSheets(db, built.map((sheet) => ({ sheet, meta: { postedAt } })), actor.user.id);
  const done = await imported(actor, r);
  return { ...done, warnings: [...(done.warnings ?? []), ...warnings] };
}

async function unknownPlayers(bets: Array<{ league: string; player?: string | null }>): Promise<string[]> {
  const props = bets.filter((b) => b.player);
  if (props.length === 0) return [];
  const known = await db.select({ league: statPlayers.league, name: statPlayers.name }).from(statPlayers).where(inArray(statPlayers.league, [...new Set(props.map((b) => b.league))]));
  const keys = new Set(known.map((p) => `${p.league}|${playerKey(p.name)}`));
  // No stats loaded at all says nothing about the spelling.
  if (keys.size === 0) return [];
  return [...new Set(props.filter((b) => !keys.has(`${b.league}|${playerKey(b.player!)}`)).map((b) => b.player!))];
}

export async function deleteSheetAction(sheetId: string): Promise<Result> {
  const actor = await requireAdmin();
  if (!z.string().uuid().safeParse(sheetId).success) return { ok: false, error: "Bad request" };
  const [gone] = await db.delete(sheets).where(eq(sheets.id, sheetId)).returning();
  if (!gone) return { ok: false, error: "That sheet is already gone." };
  await renumberVersions(db, { league: gone.league, away: gone.awayTeam, home: gone.homeTeam });
  await audit(actor, "sheet.deleted", sheetId, { game: `${gone.awayTeam} @ ${gone.homeTeam}` });
  revalidatePath("/admin/sheets");
  return { ok: true, message: `Removed the ${gone.awayTeam} @ ${gone.homeTeam} sheet. Picks already on the board stay.` };
}

/* -------------------------------------------------------------- history */

/** Everything he has said about a player, for the bet that's open. */
export async function playerCallsAction(league: string, player: string): Promise<Call[]> {
  await requireAdmin();
  const q = z.object({ league: z.enum(["NBA", "NFL"]), player: z.string().min(1).max(80) }).safeParse({ league, player });
  return q.success ? getPlayerCalls(q.data.league, q.data.player) : [];
}

/** How many players' game logs one press fetches: a stats-feed request each, and the NFL's plan allows sixty a minute. */
const LOGS_A_PRESS = 50;

export async function fetchSheetResultsAction(): Promise<Result> {
  const actor = await requireAdmin();
  if (!(await statsConfigured())) return { ok: false, error: "Player stats are off. Add the BALLDONTLIE key in Data feeds." };
  if (!(await rateLimit("sheets:results", actor.user.id, 40, 60 * 60 * 1000))) return { ok: false, error: "That's a lot of stats requests this hour. Try again later." };
  const r = await fetchSheetResults(LOGS_A_PRESS);
  revalidatePath("/admin/sheets");
  const left = r.waiting > 0 ? ` ${plural(r.waiting, "player")} still to fetch.` : "";
  return { ok: true, message: `${plural(r.graded, "bet")} settled.${left}` };
}

/* ----------------------------------------------------------------- odds */

/**
 * Fetches the prop ladders and the other spreads and totals for these games,
 * so their lines can be moved. Costs feed credits (up to about 19 a game), so
 * it only happens when an admin asks, and only for what's gone stale.
 */
export async function loadSheetOddsAction(gameIds: string[]): Promise<Result> {
  const actor = await requireAdmin();
  const ids = z.array(z.string().min(1).max(100)).min(1).max(20).safeParse([...new Set(gameIds)]);
  if (!ids.success) return { ok: false, error: "Up to 20 games at a time." };
  if (!(await feedConfigured())) return { ok: false, error: "The odds feed is off. Add The Odds API key in Data feeds." };
  if (!(await rateLimit("sheets:odds", actor.user.id, 30, 60 * 60 * 1000))) {
    return { ok: false, error: "That's a lot of odds refreshes this hour. Try again later." };
  }
  // Two at a time: quick enough for a full night, gentle on the provider.
  const queue = [...ids.data];
  await Promise.all(
    [0, 1].map(async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        await ensureGameProps(id);
        await ensureGameAlternates(id);
      }
    }),
  );
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(games)
    .where(and(inArray(games.id, ids.data), sql`${games.propsSyncedAt} is not null`));
  revalidatePath("/admin/sheets");
  return n === 0
    ? { ok: false, error: "The books have no player lines up for these games yet, or the feed refused. Check Data feeds." }
    : { ok: true, message: `Lines are in for ${plural(n, "game")}.` };
}

/* --------------------------------------------------------- to the board */

const addSchema = z
  .array(
    z.object({
      sheetPickId: z.string().uuid(),
      lineId: z.string().uuid("Choose a line first"),
      expectedPrice: z.number().int(),
      units: z.number(),
      confidence: z.number().nullish(),
      evPct: z.number().nullish(),
      reasoning: z.string().max(1000).nullish(),
    }),
  )
  .min(1)
  .max(50, "50 at a time is the most");

export type SheetAdd = z.input<typeof addSchema>[number];

/**
 * Puts sheet bets on the board at the line the admin settled on. Each goes
 * through createPickAction, so it's the same pick, with the same checks, as
 * one made by hand on Publish slate; here it's also tied back to its sheet.
 */
export async function addSheetPicksAction(items: SheetAdd[]): Promise<Result & { added: number; failed: string[] }> {
  await requireAdmin();
  const parsed = addSchema.safeParse(items);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Bad request", added: 0, failed: [] };

  let added = 0;
  let last = "";
  const failed: string[] = [];
  for (const item of parsed.data) {
    const error = await addOne(item);
    if (error.ok) {
      added++;
      last = error.message;
    } else failed.push(error.error);
  }
  revalidatePath("/admin/sheets");
  if (added === 0) return { ok: false, error: failed[0] ?? "Nothing was added.", added, failed };
  return { ok: true, message: added === 1 && failed.length === 0 ? last : `${plural(added, "pick")} added to the board.`, added, failed };
}

async function addOne(item: z.output<typeof addSchema>[number]): Promise<Result> {
  const [bet] = await db
    .select({ bet: sheetPicks, gameId: sheets.gameId })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .where(eq(sheetPicks.id, item.sheetPickId));
  if (!bet) return { ok: false, error: "That sheet has been removed." };
  const name = `${bet.bet.player ?? bet.bet.outcome} ${bet.bet.stat}`;
  if (bet.bet.pickId) return { ok: false, error: `${name} is already on the board.` };

  const [row] = await db.select({ line: lines, game: games }).from(lines).innerJoin(games, eq(games.id, lines.gameId)).where(eq(lines.id, item.lineId));
  // The line may be any number, but it has to be this bet.
  const same =
    row &&
    row.line.gameId === bet.gameId &&
    baseMarket(row.line.marketKey) === bet.bet.marketKey &&
    row.line.outcome === bet.bet.outcome &&
    (isGameMarket(bet.bet.marketKey) || playerKey(row.line.player ?? "") === playerKey(bet.bet.player ?? ""));
  if (!same) return { ok: false, error: `The line for ${name} has changed. Reload and choose it again.` };

  const slateDate = slateDateString(row.game.commenceTime);
  const [slate] = await db.select({ publishedAt: slates.publishedAt }).from(slates).where(eq(slates.date, slateDate));
  if (slate?.publishedAt) return { ok: false, error: `The ${slateDate} slate is already published, so nothing can be added to it.` };

  const form = new FormData();
  form.set("slateDate", slateDate);
  form.set("lineId", item.lineId);
  form.set("expectedPrice", String(item.expectedPrice));
  form.set("units", String(item.units));
  if (item.confidence != null) form.set("confidence", String(Math.round(item.confidence)));
  if (item.evPct != null) form.set("evPct", String(item.evPct));
  if (item.reasoning) form.set("reasoning", item.reasoning);
  const created = await createPickAction(null, form);
  if (!created?.ok) return { ok: false, error: `${name}: ${created?.error ?? "couldn't be added"}` };

  const [pick] = await db
    .select({ id: picks.id })
    .from(picks)
    .innerJoin(selections, eq(selections.id, picks.selectionId))
    .where(
      and(
        eq(picks.slateDate, slateDate),
        eq(selections.gameId, row.line.gameId),
        eq(selections.marketKey, bet.bet.marketKey!),
        eq(selections.outcome, row.line.outcome),
        sql`${selections.player} is not distinct from ${row.line.player}`,
        sql`${selections.point} is not distinct from ${row.line.point}`,
      ),
    )
    .orderBy(desc(picks.createdAt))
    .limit(1);
  if (pick) await db.update(sheetPicks).set({ pickId: pick.id }).where(eq(sheetPicks.id, bet.bet.id));
  return { ok: true, message: created.message ?? "Pick added." };
}

/* ----------------------------------------------------- settled by hand */

const settleSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Choose a bet first").max(5000, "That's more bets than one go takes"),
  /** Null reopens them; the results job may then grade them again. */
  result: z.enum(["won", "lost", "push", "void"]).nullable(),
});

/** Sets how bets came out, for what the stats feed can't grade or got wrong. */
export async function settleSheetPicksAction(ids: string[], result: "won" | "lost" | "push" | "void" | null): Promise<Result> {
  const actor = await requireAdmin();
  const parsed = settleSchema.safeParse({ ids, result });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Bad request" };
  const done = await db
    .update(sheetPicks)
    .set({ result: parsed.data.result, resultValue: null })
    .where(inArray(sheetPicks.id, parsed.data.ids))
    .returning({ id: sheetPicks.id });
  if (done.length === 0) return { ok: false, error: "Those bets are gone." };
  await audit(actor, "sheet.settled", null, { bets: done.length, result: parsed.data.result });
  revalidatePath("/admin/sheets");
  return { ok: true, message: parsed.data.result ? `${plural(done.length, "bet")} marked ${parsed.data.result}.` : `${plural(done.length, "bet")} reopened.` };
}

const scoreSchema = z.object({
  sheetId: z.string().uuid(),
  away: z.number().int().min(0).max(400),
  home: z.number().int().min(0).max(400),
});

/** A game's final score settles the spreads, totals and moneylines on its sheet. */
export async function settleSheetGameAction(sheetId: string, away: number, home: number): Promise<Result> {
  const actor = await requireAdmin();
  const parsed = scoreSchema.safeParse({ sheetId, away, home });
  if (!parsed.success) return { ok: false, error: "Enter both scores as whole numbers." };
  const [sheet] = await db.select().from(sheets).where(eq(sheets.id, parsed.data.sheetId));
  if (!sheet) return { ok: false, error: "That sheet is gone." };
  const bets = await db
    .select({ id: sheetPicks.id, marketKey: sheetPicks.marketKey, outcome: sheetPicks.outcome, point: sheetPicks.point })
    .from(sheetPicks)
    .where(eq(sheetPicks.sheetId, sheet.id));
  const g = { homeTeam: sheet.homeTeam, awayTeam: sheet.awayTeam, homeScore: parsed.data.home, awayScore: parsed.data.away };
  const graded = bets.flatMap((b) => {
    if (!b.marketKey || !isGameMarket(b.marketKey)) return [];
    const status = gradeLine({ marketKey: b.marketKey, outcome: b.outcome, player: null, point: b.point === null ? null : Number(b.point) }, g);
    if (status !== "won" && status !== "lost" && status !== "push") return [];
    const value = b.marketKey === "totals" ? g.homeScore + g.awayScore : b.outcome === g.homeTeam ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
    return [{ id: b.id, status, value }];
  });
  if (graded.length === 0) return { ok: false, error: "This sheet has no spread, total or moneyline to settle." };
  const rows = graded.map((r) => sql`(${r.id}::uuid, ${r.status}::pick_status, ${r.value}::numeric)`);
  await db.execute(sql`update ${sheetPicks} set result = v.result, result_value = v.value from (values ${sql.join(rows, sql`, `)}) as v(id, result, value) where ${sheetPicks.id} = v.id`);
  await audit(actor, "sheet.game_settled", sheet.id, { game: `${sheet.awayTeam} @ ${sheet.homeTeam}`, away: g.awayScore, home: g.homeScore, bets: graded.length });
  revalidatePath("/admin/sheets");
  const won = graded.filter((r) => r.status === "won").length;
  const lost = graded.filter((r) => r.status === "lost").length;
  return { ok: true, message: `${sheet.awayTeam} ${g.awayScore}, ${sheet.homeTeam} ${g.homeScore}: ${plural(graded.length, "game bet")} settled, ${won}–${lost}.` };
}
