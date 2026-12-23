import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { games, lines, picks, sheetPicks, sheets } from "@/db/schema";
import type { PickCategory, PickStatus } from "@/db/schema";
import { marketLabel } from "@/lib/odds/markets";
import { playerKey } from "@/lib/odds/props";
import { americanToDecimal } from "@/lib/settlement";
import { SLATE_DAY_BOUNDARY_HOUR, SLATE_TIMEZONE, slateDateString, zonedTimeToUtc } from "@/lib/slate-date";
import { linkSheetsToGames } from "./import";
import type { Rung } from "./odds";
import type { SheetFormat } from "./parse";

/** What a re-post changed about a bet, against the version before it. */
export type Change = { kind: "new" } | { kind: "flipped"; from: string } | { kind: "line"; from: number };

/** One bet of a night: what the sheet said, what the books say now, and how it came out. */
export interface SheetRow {
  id: string;
  /** The night it's on, YYYY-MM-DD. */
  night: string;
  sheetId: string;
  gameId: string | null;
  league: string;
  away: string;
  home: string;
  startsAt: Date | null;
  /** The game hasn't started, so the line can still be moved and added. */
  open: boolean;
  format: SheetFormat;
  category: PickCategory;
  marketKey: string | null;
  market: string;
  player: string | null;
  outcome: string;
  point: number | null;
  price: number | null;
  prob: number | null;
  probAt: Record<string, number> | null;
  projection: number | null;
  gap: number | null;
  edge: number | null;
  /** 0-100: how big a call this is among his on the same market and format. Null when there's too little to rank it against. */
  strength: number | null;
  /** Where it stands on its own sheet, 1 first: he always lists his strongest first. */
  rank: number;
  of: number;
  change: Change | null;
  raw: string;
  check: string | null;
  /** Every number on offer for this side, lowest first, each at its best price. */
  ladder: Rung[];
  result: PickStatus | null;
  resultValue: number | null;
  board: { selection: string; price: number; date: string } | null;
}

export interface SheetInfo {
  id: string;
  league: string;
  away: string;
  home: string;
  gameId: string | null;
  startsAt: Date | null;
  startLabel: string | null;
  model: string | null;
  postedAt: Date;
  version: number;
  latest: boolean;
  picks: number;
  /** Bets on the version before that this one left out. */
  dropped: string[];
  unparsed: string[];
  script: string | null;
  raw: string;
  /** Whether this game's prop ladders and other spreads and totals have been fetched. */
  oddsLoaded: boolean;
}

export interface Night {
  night: string;
  games: number;
  nba: number;
  nfl: number;
  won: number;
  lost: number;
  net: number;
  /** Games not started yet. */
  open: number;
}

export interface SheetNight {
  /** The night shown; over a range, its last. */
  night: string;
  /** The first and last night shown: the same one unless a range was asked for. */
  from: string;
  to: string;
  nights: Night[];
  rows: SheetRow[];
  sheets: SheetInfo[];
  /** Local demo games (src/db/import-sheets.ts), whose odds are made up. */
  demoOdds: boolean;
}

const slateDay = (ts: ReturnType<typeof sql>) => sql`((${ts} at time zone ${sql.raw(`'${SLATE_TIMEZONE}'`)}) - interval '${sql.raw(String(SLATE_DAY_BOUNDARY_HOUR))} hours')::date`;
/**
 * The night a sheet is about: the date it gives, else its game's, else the day
 * it was posted, since the text sheets carry a start time but no date.
 */
const NIGHT = sql<string>`coalesce(${sheets.gameDate}, ${slateDay(sql`${games.commenceTime}`)}, ${slateDay(sql`${sheets.postedAt}`)})::text`;
/** Profit on a unit at the sheet's own price. */
const NET = sql`case ${sheetPicks.result} when 'won' then case when ${sheetPicks.price} > 0 then ${sheetPicks.price} / 100.0 else 100.0 / abs(${sheetPicks.price}) end when 'lost' then -1 else 0 end`;
const WON = sql<number>`(count(*) filter (where ${sheetPicks.result} = 'won'))::int`;
const LOST = sql<number>`(count(*) filter (where ${sheetPicks.result} = 'lost'))::int`;
const UNITS = sql<number>`coalesce(sum(${NET}), 0)::float8`;
/** Fewer calls than this on a market and "bigger than 90% of them" means nothing. */
const ENOUGH = 20;

/** Every latest bet with its strength, for queries to pick from. */
const strengths = db.$with("strengths").as(
  db
    .select({
      id: sheetPicks.id,
      strength: sql<number | null>`case when ${sheetPicks.size} is not null and count(${sheetPicks.size}) over (partition by ${sheets.format}, ${sheetPicks.marketKey}) >= ${sql.raw(String(ENOUGH))} then least(99, round((percent_rank() over (partition by ${sheets.format}, ${sheetPicks.marketKey}, ${sheetPicks.size} is null order by ${sheetPicks.size}) * 100)::numeric))::int end`.as("strength"),
    })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .where(eq(sheets.isLatest, true)),
);

export async function getNights(): Promise<Night[]> {
  return db
    .select({
      night: NIGHT,
      games: sql<number>`count(distinct ${sheets.id})::int`,
      nba: sql<number>`(count(*) filter (where ${sheets.league} = 'NBA'))::int`,
      nfl: sql<number>`(count(*) filter (where ${sheets.league} = 'NFL'))::int`,
      won: WON,
      lost: LOST,
      net: UNITS,
      open: sql<number>`(count(distinct ${sheets.id}) filter (where ${games.commenceTime} > now()))::int`,
    })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .leftJoin(games, eq(games.id, sheets.gameId))
    .where(eq(sheets.isLatest, true))
    .groupBy(NIGHT)
    .orderBy(NIGHT);
}

/** The start his sheet gives, "7:10 PM EST", on its night: for games the feed never had. */
function startOf(night: string, label: string | null): Date | null {
  const m = /^(\d{1,2}):(\d\d) ?([AP])M/i.exec(label ?? "");
  if (!m) return null;
  const hour = (Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0);
  return zonedTimeToUtc(`${night}T${String(hour).padStart(2, "0")}:${m[2]}`);
}

const market = (key: string | null, stat: string) => (key ? marketLabel(key) : stat.replace(/^\w/, (c) => c.toUpperCase()));
const n = (v: string | null) => (v === null ? null : Number(v));

/** The most nights one range shows: a busy night is a few hundred bets. */
export const MAX_RANGE_DAYS = 92;

/**
 * One night: the one asked for, else the next with a game still to play, else
 * the last. With `range`, every night from its first to its last instead.
 */
export async function getSheetNight(requested?: string, range?: { from: string; to: string }): Promise<SheetNight> {
  await linkSheetsToGames(db);
  const nights = await getNights();
  const night = range ? range.to : (nights.find((x) => x.night === requested)?.night ?? nights.find((x) => x.open > 0)?.night ?? nights[nights.length - 1]?.night ?? slateDateString());
  const from = range ? range.from : night;

  const found = await db
    .select({ sheet: sheets, game: games, night: NIGHT })
    .from(sheets)
    .leftJoin(games, eq(games.id, sheets.gameId))
    .where(range ? sql`${NIGHT} between ${from} and ${night}` : sql`${NIGHT} = ${night}`);
  const at = (f: (typeof found)[number]) => (f.game?.commenceTime ?? startOf(f.night, f.sheet.startLabel))?.getTime() ?? Infinity;
  found.sort((a, b) => at(a) - at(b) || a.sheet.awayTeam.localeCompare(b.sheet.awayTeam) || b.sheet.version - a.sheet.version);
  const ids = found.map((f) => f.sheet.id);
  const bets = ids.length
    ? await db
        .with(strengths)
        .select({ bet: sheetPicks, strength: strengths.strength, board: { selection: picks.selection, price: picks.price, date: picks.slateDate } })
        .from(sheetPicks)
        .leftJoin(strengths, eq(strengths.id, sheetPicks.id))
        .leftJoin(picks, eq(picks.id, sheetPicks.pickId))
        .where(inArray(sheetPicks.sheetId, ids))
        .orderBy(sheetPicks.position)
    : [];
  const bySheet = new Map<string, typeof bets>();
  for (const b of bets) bySheet.set(b.bet.sheetId, [...(bySheet.get(b.bet.sheetId) ?? []), b]);
  const now = Date.now();
  const openGames = [...new Set(found.flatMap((f) => (f.game && f.game.commenceTime.getTime() > now ? [f.game.id] : [])))];
  const ladders = await loadLadders(openGames);

  // The same bet across two versions, whichever side or line each has.
  const about = (b: typeof sheetPicks.$inferSelect) => `${b.marketKey ?? b.stat}|${b.player ? playerKey(b.player) : ""}`;
  const before = new Map(
    // On its own night: over a range, two teams can meet twice.
    found.map(({ sheet, night: on }) => [sheet.id, found.find((f) => f.night === on && f.sheet.version === sheet.version - 1 && f.sheet.awayTeam === sheet.awayTeam && f.sheet.homeTeam === sheet.homeTeam)?.sheet.id]),
  );
  const rows: SheetRow[] = found
    .filter((f) => f.sheet.isLatest)
    .flatMap(({ sheet, game, night: on }) => {
      const list = bySheet.get(sheet.id) ?? [];
      const earlier = before.get(sheet.id);
      const was = earlier ? new Map((bySheet.get(earlier) ?? []).map((b) => [about(b.bet), b.bet])) : null;
      const open = game !== null && game.commenceTime.getTime() > now;
      return list.map(({ bet, strength, board }): SheetRow => {
        const kin = list.filter((x) => x.bet.category === bet.category);
        const point = n(bet.point);
        const old = was?.get(about(bet));
        return {
          id: bet.id,
          night: on,
          sheetId: sheet.id,
          gameId: sheet.gameId,
          league: sheet.league,
          away: sheet.awayTeam,
          home: sheet.homeTeam,
          startsAt: game?.commenceTime ?? startOf(on, sheet.startLabel),
          open,
          format: sheet.format as SheetFormat,
          category: bet.category,
          marketKey: bet.marketKey,
          market: market(bet.marketKey, bet.stat),
          player: bet.player,
          outcome: bet.outcome,
          point,
          price: bet.price,
          prob: n(bet.prob),
          probAt: bet.probAt,
          projection: n(bet.projection),
          gap: n(bet.gap),
          edge: n(bet.edge),
          strength,
          rank: kin.findIndex((x) => x.bet.id === bet.id) + 1,
          of: kin.length,
          change: !was
            ? null
            : !old
              ? { kind: "new" }
              : old.outcome !== bet.outcome
                ? { kind: "flipped", from: old.outcome }
                : old.point !== bet.point && old.point !== null
                  ? { kind: "line", from: Number(old.point) }
                  : null,
          raw: bet.raw,
          check: bet.checkNote,
          ladder: open && bet.marketKey ? (ladders.get(ladderKey(sheet.gameId!, bet.marketKey, bet.outcome, bet.player)) ?? []) : [],
          result: bet.result,
          resultValue: n(bet.resultValue),
          board,
        };
      });
    });

  return {
    night,
    from,
    to: night,
    nights,
    rows,
    sheets: found.map(({ sheet, game }) => {
      const mine = new Set((bySheet.get(sheet.id) ?? []).map((b) => about(b.bet)));
      return {
        id: sheet.id,
        league: sheet.league,
        away: sheet.awayTeam,
        home: sheet.homeTeam,
        gameId: sheet.gameId,
        startsAt: game?.commenceTime ?? null,
        startLabel: sheet.startLabel,
        model: sheet.model,
        postedAt: sheet.postedAt,
        version: sheet.version,
        latest: sheet.isLatest,
        picks: bySheet.get(sheet.id)?.length ?? 0,
        dropped: (bySheet.get(before.get(sheet.id) ?? "") ?? []).filter((b) => !mine.has(about(b.bet))).map((b) => b.bet.raw),
        unparsed: sheet.unparsed,
        script: sheet.script,
        raw: sheet.raw,
        oddsLoaded: game?.propsSyncedAt != null,
      };
    }),
    demoOdds: openGames.some((id) => id.startsWith("demo_")),
  };
}

/* -------------------------------------------------------- the whole record */

/** The model's number for a bet: its projection, else the one its gap implies. */
const EXPECTS = sql<number | null>`coalesce(${sheetPicks.projection}, case when ${sheetPicks.outcome} = 'Over' then ${sheetPicks.point} + ${sheetPicks.gap} when ${sheetPicks.outcome} = 'Under' then ${sheetPicks.point} - ${sheetPicks.gap} end)::float8`;

/** One earlier call on a player. */
export interface Call {
  night: string;
  market: string;
  marketKey: string | null;
  outcome: string;
  point: number | null;
  price: number | null;
  expects: number | null;
  prob: number | null;
  opponent: string;
  result: PickStatus | null;
  resultValue: number | null;
}

/** Everything he has said about one player, newest first. */
export async function getPlayerCalls(league: string, player: string): Promise<Call[]> {
  const rows = await db
    .select({ night: NIGHT, bet: sheetPicks, expects: EXPECTS, away: sheets.awayTeam, home: sheets.homeTeam })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .leftJoin(games, eq(games.id, sheets.gameId))
    .where(and(eq(sheets.league, league), eq(sheets.isLatest, true), eq(sheetPicks.player, player)))
    .orderBy(desc(NIGHT), sheetPicks.position)
    .limit(300);
  return rows.map((r) => ({
    night: r.night,
    market: market(r.bet.marketKey, r.bet.stat),
    marketKey: r.bet.marketKey,
    outcome: r.bet.outcome,
    point: n(r.bet.point),
    price: r.bet.price,
    expects: r.expects,
    prob: n(r.bet.prob),
    opponent: `${r.away} @ ${r.home}`,
    result: r.bet.result,
    resultValue: n(r.bet.resultValue),
  }));
}

export interface Tally {
  won: number;
  lost: number;
  net: number;
}
export interface MarketRecord extends Tally {
  market: string;
  bets: number;
  overs: number;
  unders: number;
  /** The middle size of a call, as a share of the line in percent; null where he gives no projection. */
  gap: number | null;
  /** The average chance his prices imply. */
  implied: number;
  /** Some of these carry a warning (the spread edge). */
  flagged: number;
}
export interface PlayerRecord extends Tally {
  league: string;
  player: string;
  bets: number;
  /** The market he calls most on this player, and which way. */
  market: string;
  calls: number;
  overs: number;
  last: string;
}
export interface SheetRecord {
  total: Tally & { bets: number; games: number; overs: number; unders: number; first: string | null };
  markets: MarketRecord[];
  /** How his bigger calls do against his smaller ones, in quarters, biggest last. */
  quarters: Array<Tally & { from: number }>;
  players: PlayerRecord[];
}

/** Every night at once, or the last `days`, for one league or both. */
export async function getSheetRecord({ league, days, search }: { league?: string; days?: number; search?: string } = {}): Promise<SheetRecord> {
  const scope = and(
    eq(sheets.isLatest, true),
    league ? eq(sheets.league, league) : undefined,
    days ? sql`${sheets.postedAt} > now() - make_interval(days => ${days})` : undefined,
  );
  const overs = sql<number>`(count(*) filter (where ${sheetPicks.outcome} = 'Over'))::int`;
  const unders = sql<number>`(count(*) filter (where ${sheetPicks.outcome} = 'Under'))::int`;
  const bets = sql<number>`count(*)::int`;
  const from = () => ({ won: WON, lost: LOST, net: UNITS });
  const [[total], byMarket, quarters, players] = await Promise.all([
    db
      .select({ ...from(), bets, games: sql<number>`count(distinct ${sheets.id})::int`, overs, unders, first: sql<string | null>`min(${NIGHT})` })
      .from(sheetPicks)
      .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
      .leftJoin(games, eq(games.id, sheets.gameId))
      .where(scope),
    db
      .select({
        ...from(),
        key: sheetPicks.marketKey,
        stat: sql<string>`min(${sheetPicks.stat})`,
        bets,
        overs,
        unders,
        gap: sql<number | null>`(percentile_cont(0.5) within group (order by 100 * ${sheetPicks.gap} / ${sheetPicks.point}) filter (where ${sheetPicks.gap} is not null and ${sheetPicks.point} > 0 and ${sheetPicks.outcome} in ('Over', 'Under')))::float8`,
        implied: sql<number>`avg(case when ${sheetPicks.price} < 0 then -100.0 * ${sheetPicks.price} / (100 - ${sheetPicks.price}) else 10000.0 / (100 + ${sheetPicks.price}) end)::float8`,
        flagged: sql<number>`count(${sheetPicks.checkNote})::int`,
      })
      .from(sheetPicks)
      .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
      .where(scope)
      .groupBy(sheetPicks.marketKey)
      .orderBy(desc(bets)),
    db
      .with(strengths)
      .select({ ...from(), quarter: sql<number>`least(3, floor(${strengths.strength} / 25.0))::int` })
      .from(sheetPicks)
      .innerJoin(strengths, eq(strengths.id, sheetPicks.id))
      .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
      .where(and(scope, sql`${strengths.strength} is not null and ${sheetPicks.result} in ('won', 'lost')`))
      .groupBy(sql`least(3, floor(${strengths.strength} / 25.0))`),
    playerRecords(scope, search),
  ]);
  return {
    total,
    markets: byMarket.map(({ key, stat, ...m }) => ({ ...m, market: market(key, stat) })),
    quarters: quarters.map(({ quarter, ...t }) => ({ ...t, from: quarter * 25 })).sort((a, b) => a.from - b.from),
    players,
  };
}

async function playerRecords(scope: ReturnType<typeof and>, search?: string): Promise<PlayerRecord[]> {
  const found = await db
    .select({ league: sheets.league, player: sheetPicks.player, key: sheetPicks.marketKey, stat: sql<string>`min(${sheetPicks.stat})`, calls: sql<number>`count(*)::int`, overs: sql<number>`(count(*) filter (where ${sheetPicks.outcome} = 'Over'))::int`, won: WON, lost: LOST, net: UNITS, last: sql<string>`max(${NIGHT})` })
    .from(sheetPicks)
    .innerJoin(sheets, eq(sheets.id, sheetPicks.sheetId))
    .leftJoin(games, eq(games.id, sheets.gameId))
    .where(and(scope, sql`${sheetPicks.player} is not null`, search ? sql`${sheetPicks.player} ilike ${`%${search.replace(/[%_\\]/g, "\\$&")}%`}` : undefined))
    .groupBy(sheets.league, sheetPicks.player, sheetPicks.marketKey);
  const by = new Map<string, PlayerRecord>();
  for (const f of found.sort((a, b) => b.calls - a.calls)) {
    const id = `${f.league}|${f.player}`;
    const p = by.get(id);
    // The first seen is the market he calls most.
    if (!p) by.set(id, { league: f.league, player: f.player!, bets: f.calls, market: market(f.key, f.stat), calls: f.calls, overs: f.overs, last: f.last, won: f.won, lost: f.lost, net: f.net });
    else {
      p.bets += f.calls;
      p.won += f.won;
      p.lost += f.lost;
      p.net += f.net;
      if (f.last > p.last) p.last = f.last;
    }
  }
  return [...by.values()].sort((a, b) => b.bets - a.bets).slice(0, 40);
}

/* ----------------------------------------------------------------- odds */

const ladderKey = (gameId: string, key: string, outcome: string, player: string | null) => `${gameId}|${key}|${outcome}|${player ? playerKey(player) : ""}`;

/** The market a line belongs to, main or alternate, in SQL terms as well as baseMarket's. */
const BASE = sql<string>`regexp_replace(${lines.marketKey}, '^alternate_|_alternate$', '')`;

/**
 * Every number on offer in these games, by bet. The best price per number is
 * picked in the database: a night of NBA ladders is tens of thousands of
 * lines, and the page needs one per rung.
 */
async function loadLadders(gameIds: string[]): Promise<Map<string, Rung[]>> {
  const out = new Map<string, Rung[]>();
  if (gameIds.length === 0) return out;
  const best = await db
    .selectDistinctOn([lines.gameId, BASE, lines.outcome, lines.player, lines.point], {
      id: lines.id,
      gameId: lines.gameId,
      market: BASE.as("market"),
      outcome: lines.outcome,
      player: lines.player,
      point: lines.point,
      price: lines.price,
      book: lines.bookTitle,
    })
    .from(lines)
    .where(and(inArray(lines.gameId, gameIds), eq(lines.available, true)))
    // Highest American price is the best payout, on either side of zero.
    .orderBy(lines.gameId, BASE, lines.outcome, lines.player, lines.point, desc(lines.price));
  for (const l of best) {
    const key = ladderKey(l.gameId, l.market, l.outcome, l.player);
    const list = out.get(key) ?? [];
    const rung = { lineId: l.id, point: n(l.point), price: l.price, book: l.book };
    // Two books can spell a player differently ("C.J." and "CJ"): one rung per number.
    const twin = list.findIndex((r) => r.point === rung.point);
    if (twin < 0) list.push(rung);
    else if (americanToDecimal(rung.price) > americanToDecimal(list[twin].price)) list[twin] = rung;
    out.set(key, list);
  }
  for (const list of out.values()) list.sort((a, b) => (a.point ?? 0) - (b.point ?? 0));
  return out;
}
