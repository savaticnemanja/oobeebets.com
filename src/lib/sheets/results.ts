import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, notLike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { games, oddsSync, playerGameStats, sheetPicks, sheets, statPlayers } from "@/db/schema";
import { gradeLine, isGameMarket, type FeedLeague } from "@/lib/odds/markets";
import { playerKey } from "@/lib/odds/props";
import { statsConfigured } from "@/lib/players/balldontlie";
import { LEAGUE_BY_NAME, currentSeason } from "@/lib/players/catalog";
import { ensureGameLog } from "@/lib/players/sync";
import { claim } from "@/lib/sync-claim";
import { gradeSheetProp } from "./grade";
import { resolveTeam } from "./teams";

/**
 * How Kashi's bets came out, at the line and side on the sheet. Nothing here
 * touches the board: a pick on it is settled where picks are settled.
 *
 * Results come from the players' game logs, which carry the final score as well
 * as their own numbers. That matters for his older sheets: their games were
 * over before the odds feed had ever been asked about them.
 */

const HOUR = 3600_000;
/** A game is over by now, whatever its overtime. */
const OVER_AFTER = 5 * HOUR;
/** An NBA log gives only the date, which reads as midnight UTC: up to this much before a late game's tip-off. */
const LOG_EARLY = 29 * HOUR;
/** How long after posting the game can be, as when a sheet is matched to the feed. */
const AHEAD = 6 * 24 * HOUR;

/** Grades every sheet bet whose result is on file and returns how many. Reads and writes the database only. */
export async function gradeSheets(): Promise<number> {
  const due = await db
    .select({ id: sheetPicks.id, marketKey: sheetPicks.marketKey, outcome: sheetPicks.outcome, player: sheetPicks.player, point: sheetPicks.point, sheet: sheets, game: games })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .leftJoin(games, eq(games.id, sheets.gameId))
    .where(
      and(
        isNull(sheetPicks.result),
        isNotNull(sheetPicks.marketKey),
        // Never against the local demo's made-up scores.
        or(isNull(sheets.gameId), notLike(sheets.gameId, "demo\\_%")),
        or(eq(games.completed, true), and(isNull(sheets.gameId), lt(sheets.postedAt, new Date(Date.now() - OVER_AFTER)))),
      ),
    );
  if (due.length === 0) return 0;

  const times = due.map((d) => (d.game?.commenceTime ?? d.sheet.postedAt).getTime());
  const logs = await db
    .select({ league: statPlayers.league, name: statPlayers.name, team: playerGameStats.teamAbbr, opponent: playerGameStats.opponentAbbr, at: playerGameStats.playedAt, own: playerGameStats.teamScore, other: playerGameStats.opponentScore, stats: playerGameStats.stats })
    .from(playerGameStats)
    .innerJoin(statPlayers, eq(statPlayers.id, playerGameStats.playerId))
    .where(
      and(
        inArray(statPlayers.league, [...new Set(due.map((d) => d.sheet.league))]),
        gte(playerGameStats.playedAt, new Date(Math.min(...times) - LOG_EARLY)),
        lte(playerGameStats.playedAt, new Date(Math.max(...times) + AHEAD)),
      ),
    );
  type Log = (typeof logs)[number] & { full: string };
  const byMatchup = new Map<string, Log[]>();
  for (const l of logs) {
    const team = l.team && resolveTeam(l.league as FeedLeague, l.team);
    const opponent = l.opponent && resolveTeam(l.league as FeedLeague, l.opponent);
    if (!team || !opponent) continue;
    const key = [l.league, ...[team, opponent].sort()].join("|");
    byMatchup.set(key, [...(byMatchup.get(key) ?? []), { ...l, full: team }]);
  }

  const done: Array<{ id: string; result: "won" | "lost" | "push"; value: number | null }> = [];
  const perSheet = new Map<string, { score: { home: number; away: number } | null; players: Map<string, Record<string, number> | null> }>();
  for (const d of due) {
    let found = perSheet.get(d.sheet.id);
    if (!found) {
      const rows = byMatchup.get([d.sheet.league, ...[d.sheet.awayTeam, d.sheet.homeTeam].sort()].join("|")) ?? [];
      // The game itself: at its kick-off when the feed has it, else the first after posting.
      const target = d.game?.commenceTime.getTime() ?? d.sheet.postedAt.getTime();
      const near = rows.filter((r) => (d.game ? Math.abs(r.at.getTime() - target) < LOG_EARLY : r.at.getTime() > target - LOG_EARLY && r.at.getTime() < target + AHEAD));
      const first = Math.min(...near.map((r) => r.at.getTime()));
      const game = near.filter((r) => r.at.getTime() - first < 20 * HOUR);
      const home = game.find((r) => r.full === d.sheet.homeTeam && r.own !== null && r.other !== null);
      const away = game.find((r) => r.full === d.sheet.awayTeam && r.own !== null && r.other !== null);
      const players = new Map<string, Record<string, number> | null>();
      // Two players of one name in a game can't be told apart, so neither is graded.
      for (const r of game) players.set(playerKey(r.name), players.has(playerKey(r.name)) ? null : r.stats);
      const g = d.game;
      found = {
        score:
          g?.completed && g.homeScore !== null && g.awayScore !== null
            ? { home: g.homeScore, away: g.awayScore }
            : home
              ? { home: home.own!, away: home.other! }
              : away
                ? { home: away.other!, away: away.own! }
                : null,
        players,
      };
      perSheet.set(d.sheet.id, found);
    }
    const point = d.point === null ? null : Number(d.point);
    if (isGameMarket(d.marketKey!)) {
      if (!found.score) continue;
      const { home, away } = found.score;
      const status = gradeLine({ marketKey: d.marketKey!, outcome: d.outcome, player: null, point }, { homeTeam: d.sheet.homeTeam, awayTeam: d.sheet.awayTeam, homeScore: home, awayScore: away });
      if (status !== "won" && status !== "lost" && status !== "push") continue;
      // What it came to: the total, or how much the picked team won by.
      done.push({ id: d.id, result: status, value: d.marketKey === "totals" ? home + away : d.outcome === d.sheet.homeTeam ? home - away : away - home });
    } else if (d.player) {
      const stats = found.players.get(playerKey(d.player));
      const g = stats && gradeSheetProp({ marketKey: d.marketKey!, outcome: d.outcome, point }, stats);
      if (g && g.status !== "void") done.push({ id: d.id, result: g.status, value: g.value });
    }
  }
  for (let i = 0; i < done.length; i += 1000) {
    const rows = done.slice(i, i + 1000).map((r) => sql`(${r.id}::uuid, ${r.result}::pick_status, ${r.value}::numeric)`);
    await db.execute(sql`update ${sheetPicks} set result = v.result, result_value = v.value from (values ${sql.join(rows, sql`, `)}) as v(id, result, value) where ${sheetPicks.id} = v.id`);
  }
  return done.length;
}

/** gradeSheets for a page view: after the response, and at most every ten minutes. */
export async function gradeSheetsSoon(): Promise<void> {
  if (await claim("sheets:grade", 10)) await gradeSheets();
}

/** Players with bets still open whose game log could settle them, longest since fetched first. */
async function missingLogs(): Promise<Array<{ id: string; season: number }>> {
  const open = await db
    .select({ league: sheets.league, player: sheetPicks.player, last: sql<Date>`max(${sheets.postedAt})`.mapWith((v) => new Date(v)) })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .where(and(isNull(sheetPicks.result), isNotNull(sheetPicks.player), isNotNull(sheetPicks.marketKey), lt(sheets.postedAt, new Date(Date.now() - 2 * OVER_AFTER))))
    .groupBy(sheets.league, sheetPicks.player);
  if (open.length === 0) return [];
  const [roster, fetched] = await Promise.all([
    db.select({ id: statPlayers.id, league: statPlayers.league, name: statPlayers.name }).from(statPlayers).where(inArray(statPlayers.league, [...new Set(open.map((o) => o.league))])),
    db.select({ key: oddsSync.key, at: oddsSync.syncedAt }).from(oddsSync).where(sql`${oddsSync.key} like 'gamelog:%'`),
  ]);
  const ids = new Map<string, string[]>();
  for (const p of roster) ids.set(`${p.league}|${playerKey(p.name)}`, [...(ids.get(`${p.league}|${playerKey(p.name)}`) ?? []), p.id]);
  const at = new Map(fetched.map((f) => [f.key, f.at.getTime()]));
  return open
    .flatMap((o) => {
      const league = LEAGUE_BY_NAME[o.league as keyof typeof LEAGUE_BY_NAME];
      if (!league) return [];
      const season = currentSeason(league, o.last);
      return (ids.get(`${o.league}|${playerKey(o.player!)}`) ?? []).map((id) => ({ id, season, fetched: at.get(`gamelog:${id}:${season}`) ?? 0, last: o.last.getTime() }));
    })
    // Fetched since the game and still open means he didn't play, or the feed lacks it: asking again won't help.
    .filter((p) => p.fetched < p.last + 2 * OVER_AFTER)
    .sort((a, b) => a.fetched - b.fetched);
}

export interface ResultsState {
  /** Whether the stats feed has a key; without one there's nothing to fetch from. */
  configured: boolean;
  /** Players whose games are still to be fetched. */
  waiting: number;
}

export async function resultsState(): Promise<ResultsState> {
  const configured = await statsConfigured();
  return { configured, waiting: configured ? (await missingLogs()).length : 0 };
}

/** Fetches some of the missing game logs (one stats-feed request a player), then grades what they settle. */
export async function fetchSheetResults(most: number): Promise<{ graded: number; waiting: number }> {
  const waiting = await missingLogs();
  const queue = waiting.slice(0, most);
  await Promise.all(
    [0, 1, 2, 3].map(async () => {
      for (let p = queue.shift(); p; p = queue.shift()) await ensureGameLog(p.id, p.season, 60);
    }),
  );
  return { graded: await gradeSheets(), waiting: Math.max(0, waiting.length - most) };
}
