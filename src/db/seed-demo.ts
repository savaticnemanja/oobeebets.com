/**
 * LOCAL DEMO DATA. Never for a deployed database.
 *
 * `npm run db:seed:demo` runs the normal seed (one admin account, player
 * stats) and then this, which fills a local database with invented activity,
 * so every screen has something on it while you work: two weeks of graded
 * slates, today's board with open and locked picks, tomorrow's draft, the odds
 * feed (games, lines and the selections picked from them), Oobee and community
 * parlays, testers with follows, a social feed with replies, likes and
 * notifications, a waitlist, invites, reports, feedback and the audit log.
 *
 * src/db/seed.ts stays account-only on purpose: the product's whole claim is a
 * real record, and invented settled picks must never reach anything that is
 * read as one. So this script refuses to run against anything but a database
 * on this machine, and nothing in CI, Docker or the deploy calls it.
 *
 * Every date is relative to when it runs (the slate day is lib/slate-date.ts's),
 * so re-running it moves the demo up to today. The made-up games have ids that
 * start with "demo_", which no feed sync will ever match or grade. Run the dev
 * server with ODDS_API_KEY and RESEND_API_KEY blank while the demo is loaded:
 * otherwise the score poller spends feed credits on games that never finish,
 * and the waitlist sync copies the demo addresses into the real Resend audience.
 * Demo accounts all use @example.com and share the admin's password.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import bcrypt from "bcryptjs";
import * as t from "./schema";
import type { PickStatus, SpendBand } from "./schema";
import { addDays, slateDateString, zonedTimeToUtc } from "../lib/slate-date";
import { eventLabel, finalScoreLabel, gradeLine, isGameMarket, lineLabel, marketCategory, marketEnum, PROP_LABELS } from "../lib/odds/markets";
import { propResultLabel } from "../lib/odds/props";
import { americanToDecimal } from "../lib/settlement";

/* ------------------------------------------------------------------ guards */

function die(msg: string): never {
  console.error(`[seed:demo] ${msg}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL ?? die("DATABASE_URL is not set — copy .env.example to .env");
if (process.env.NODE_ENV === "production") die("refusing to run: NODE_ENV=production.");
if (process.env.ALLOW_DESTRUCTIVE_SEED !== "1") die("refusing to run without ALLOW_DESTRUCTIVE_SEED=1.");
const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  die(`refusing to write demo data to ${host || "an unparseable DATABASE_URL"}: local databases only.`);
}

const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client);

/* ------------------------------------------------------------------ random */

// Seeded, so the same run of the seed gives the same demo (dates aside).
let state = 20261222;
function rand(): number {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const chance = (p: number) => rand() < p;
const pickOne = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
function shuffle<T>(xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const sample = <T>(xs: readonly T[], n: number): T[] => shuffle(xs).slice(0, Math.max(0, n));
function normal(sd: number): number {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()) * sd;
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(24).toString("base64url");

/* -------------------------------------------------------------------- time */

const now = new Date();
const today = slateDateString(now);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const plus = (d: Date, ms: number) => new Date(d.getTime() + ms);
/** Never later than a minute ago. */
const past = (d: Date) => new Date(Math.min(d.getTime(), now.getTime() - MIN));
const at = (date: string, hhmm: string) => zonedTimeToUtc(`${date}T${hhmm}`);
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** A moment between a and b, never after now. */
function between(a: Date, b: Date): Date {
  const hi = Math.min(b.getTime(), now.getTime() - MIN);
  const lo = Math.min(a.getTime(), hi);
  return new Date(lo + rand() * (hi - lo));
}

/* ------------------------------------------------------------------- teams */

type League = "NFL" | "NBA";

const NBA_TEAMS: Record<string, string> = {
  ATL: "Atlanta Hawks", BKN: "Brooklyn Nets", BOS: "Boston Celtics", CHA: "Charlotte Hornets",
  CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GSW: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "Los Angeles Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
  MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NOP: "New Orleans Pelicans", NYK: "New York Knicks",
  OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
  POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SAS: "San Antonio Spurs", TOR: "Toronto Raptors",
  UTA: "Utah Jazz", WAS: "Washington Wizards",
};

const NFL_TEAMS: Record<string, string> = {
  ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
  CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
  DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
  HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
  LAC: "Los Angeles Chargers", LAR: "Los Angeles Rams", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
  MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
  NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks",
  SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans", WSH: "Washington Commanders",
};

const LEAGUE = {
  NFL: { sport: "football" as const, sportKey: "americanfootball_nfl", teams: NFL_TEAMS, length: 3.5 * HOUR },
  NBA: { sport: "basketball" as const, sportKey: "basketball_nba", teams: NBA_TEAMS, length: 2.6 * HOUR },
};

const BOOKS = [
  { key: "draftkings", title: "DraftKings" },
  { key: "fanduel", title: "FanDuel" },
  { key: "betmgm", title: "BetMGM" },
];

/* ----------------------------------------------------------------- players */

/** One prop market a player is offered on: the line is their season average. */
interface PropSpec {
  player: string;
  team: string;
  market: string;
  avg: number;
  /** Yes price for an anytime TD. */
  yesPrice?: number;
}

/** The real players in the seeded stats tables, so props link to /players. */
async function loadPropSpecs(): Promise<Record<League, Map<string, PropSpec[]>>> {
  const out: Record<League, Map<string, PropSpec[]>> = { NFL: new Map(), NBA: new Map() };
  const add = (league: League, s: PropSpec) => {
    const list = out[league].get(s.team) ?? [];
    // One line per player and market: the same back can be a team's top rusher and receiver.
    if (list.some((x) => x.player === s.player && x.market === s.market)) return;
    list.push(s);
    out[league].set(s.team, list);
  };

  const nba = await client.unsafe<{ name: string; team: string; pts: number; reb: number; ast: number; fg3m: number }[]>(`
    with latest as (select max(season) s from player_season_stats where league = 'NBA' and season_type = 'regular')
    select name, team, pts, reb, ast, fg3m from (
      select p.name, p.team_abbr team,
             (s.stats->>'pts')::float8 pts, coalesce((s.stats->>'reb')::float8, 0) reb,
             coalesce((s.stats->>'ast')::float8, 0) ast, coalesce((s.stats->>'fg3m')::float8, 0) fg3m,
             row_number() over (partition by p.team_abbr order by (s.stats->>'pts')::float8 desc nulls last) rn
      from player_season_stats s join stat_players p on p.id = s.player_id, latest
      where s.league = 'NBA' and s.season = latest.s and s.season_type = 'regular'
        and coalesce((s.stats->>'gp')::float8, 0) >= 10 and p.team_abbr is not null and s.stats ? 'pts'
    ) x where rn <= 2`);
  for (const p of nba) {
    add("NBA", { player: p.name, team: p.team, market: "player_points", avg: p.pts });
    if (p.reb >= 8) add("NBA", { player: p.name, team: p.team, market: "player_rebounds", avg: p.reb });
    else if (p.ast >= 6) add("NBA", { player: p.name, team: p.team, market: "player_assists", avg: p.ast });
    else if (p.fg3m >= 2) add("NBA", { player: p.name, team: p.team, market: "player_threes", avg: p.fg3m });
    else add("NBA", { player: p.name, team: p.team, market: "player_points_rebounds_assists", avg: p.pts + p.reb + p.ast });
  }

  type NflRow = { name: string; team: string; pos: string | null; gp: number | null; py: number | null; ry: number | null; rcy: number | null; td: number | null };
  const nfl: NflRow[] = await client.unsafe<NflRow[]>(`
    with latest as (select max(season) s from player_season_stats where league = 'NFL' and season_type = 'regular')
    select p.name, p.team_abbr team, p.position pos, nullif((s.stats->>'gp')::float8, 0) gp,
           (s.stats->>'pass_yds')::float8 py, (s.stats->>'rush_yds')::float8 ry, (s.stats->>'rec_yds')::float8 rcy,
           coalesce((s.stats->>'rush_td')::float8, 0) + coalesce((s.stats->>'rec_td')::float8, 0) td
    from player_season_stats s join stat_players p on p.id = s.player_id, latest
    where s.league = 'NFL' and s.season = latest.s and s.season_type = 'regular' and p.team_abbr is not null`);
  const byTeam = new Map<string, NflRow[]>();
  for (const r of nfl) if (r.gp && r.gp >= 3) byTeam.set(r.team, [...(byTeam.get(r.team) ?? []), r]);
  const top = (rows: NflRow[], key: "py" | "ry" | "rcy") =>
    rows.filter((r) => (r[key] ?? 0) > 0).sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0))[0];
  const tdPrice = (tdPerGame: number) => Math.max(110, Math.min(320, Math.round((1 / Math.max(tdPerGame, 0.2) - 1) * 100 / 10) * 10));
  for (const [team, rows] of byTeam) {
    const qb = top(rows.filter((r) => r.pos === "QB"), "py");
    const rb = top(rows.filter((r) => r.pos === "RB"), "ry");
    const wr = top(rows.filter((r) => r.pos === "WR" || r.pos === "TE"), "rcy");
    if (qb) add("NFL", { player: qb.name, team, market: "player_pass_yds", avg: qb.py! / qb.gp! });
    if (rb) {
      add("NFL", { player: rb.name, team, market: "player_rush_yds", avg: rb.ry! / rb.gp! });
      add("NFL", { player: rb.name, team, market: "player_anytime_td", avg: 0, yesPrice: tdPrice((rb.td ?? 0) / rb.gp!) });
    }
    if (wr) {
      add("NFL", { player: wr.name, team, market: "player_reception_yds", avg: wr.rcy! / wr.gp! });
      add("NFL", { player: wr.name, team, market: "player_anytime_td", avg: 0, yesPrice: tdPrice((wr.td ?? 0) / wr.gp!) });
    }
  }
  return out;
}

/* ------------------------------------------------------------------- feed */

interface Game {
  id: string;
  league: League;
  date: string;
  home: string;
  away: string;
  homeAbbr: string;
  awayAbbr: string;
  start: Date;
  state: "final" | "live" | "upcoming";
  /** The home team's handicap: -5.5 means home is favoured by 5.5. */
  spreadHome: number;
  total: number;
  homeProb: number;
  homeScore: number | null;
  awayScore: number | null;
  lines: LineRow[];
}

interface LineRow {
  id: string;
  gameId: string;
  marketKey: string;
  outcome: string;
  player: string | null;
  point: number | null;
  price: number;
  book: string;
  bookTitle: string;
}

/** Probability to American odds, rounded the way books print them. */
function american(prob: number): number {
  const p = Math.min(0.97, Math.max(0.03, prob));
  if (p >= 0.5) return -Math.max(100, Math.round((100 * p) / (1 - p) / 5) * 5);
  return Math.max(100, Math.round((100 * (1 - p)) / p / 5) * 5);
}

const JUICE: ReadonlyArray<[number, number]> = [
  [-110, -110], [-110, -110], [-105, -115], [-115, -105], [-108, -112], [-112, -108], [-120, 100], [100, -120],
];

const NFL_SPREADS = [1, 1.5, 2.5, 3, 3, 3.5, 3.5, 4.5, 5.5, 6, 6.5, 7, 7, 7.5, 9.5, 10, 13.5];

function scheduleFor(date: string, offset: number): Array<{ league: League; time: string }> {
  const mmdd = date.slice(5);
  if (mmdd === "12-24") return [];
  const nba =
    offset > 1
      ? []
      : mmdd === "12-25"
        ? ["12:00", "14:30", "17:00", "20:00", "22:30"]
        : sample(["19:00", "19:00", "19:30", "19:30", "20:00", "20:00", "21:00", "22:00", "22:30"], int(3, 6));
  const wd = weekday(date);
  const nfl =
    mmdd === "12-25"
      ? ["13:00", "16:30", "20:15"]
      : wd === 4 || wd === 1
        ? ["20:15"]
        : wd === 6 && date.slice(5, 7) === "12"
          ? ["16:30", "20:00"]
          : wd === 0
            ? ["13:00", "13:00", "13:00", "13:00", "16:05", "16:25", "16:25", "20:20"]
            : [];
  return [
    ...nfl.map((time) => ({ league: "NFL" as const, time })),
    ...nba.map((time) => ({ league: "NBA" as const, time })),
  ].sort((a, b) => a.time.localeCompare(b.time));
}

function buildGames(props: Record<League, Map<string, PropSpec[]>>): Game[] {
  const games: Game[] = [];
  const nflUsed = new Map<string, Set<string>>();
  for (let offset = -13; offset <= 6; offset++) {
    const date = addDays(today, offset);
    const slots = scheduleFor(date, offset);
    const nbaPool = shuffle(Object.keys(NBA_TEAMS));
    const wd = weekday(date);
    const week = addDays(date, -((wd + 5) % 7));
    const used = nflUsed.get(week) ?? new Set<string>();
    nflUsed.set(week, used);
    const nflPool = shuffle(Object.keys(NFL_TEAMS).filter((a) => !used.has(a)));

    slots.forEach((slot, i) => {
      const pool = slot.league === "NBA" ? nbaPool : nflPool;
      if (pool.length < 2) return;
      const homeAbbr = pool.pop()!;
      const awayAbbr = pool.pop()!;
      if (slot.league === "NFL") used.add(homeAbbr).add(awayAbbr);
      const cfg = LEAGUE[slot.league];
      const start = at(date, slot.time);
      const age = now.getTime() - start.getTime();
      const state = age > cfg.length + 20 * MIN ? "final" : age >= 0 ? "live" : "upcoming";

      const spreadHome =
        slot.league === "NFL"
          ? (chance(0.62) ? -1 : 1) * pickOne(NFL_SPREADS)
          : (chance(0.6) ? -1 : 1) * Math.max(1, Math.round(Math.abs(normal(6)) * 2) / 2);
      const total =
        slot.league === "NFL" ? Math.floor(int(37, 51) + rand()) + 0.5 : int(212, 238) + (chance(0.75) ? 0.5 : 0);
      const homeProb = 1 / (1 + Math.exp(spreadHome * 0.14));

      let homeScore: number | null = null;
      let awayScore: number | null = null;
      if (state !== "upcoming") {
        const margin = -spreadHome + normal(slot.league === "NFL" ? 13 : 12);
        const sum = Math.max(slot.league === "NFL" ? 13 : 180, total + normal(slot.league === "NFL" ? 12 : 17));
        homeScore = Math.max(0, Math.round((sum + margin) / 2));
        awayScore = Math.max(0, Math.round((sum - margin) / 2));
        if (slot.league === "NFL") {
          if (homeScore === 1) homeScore = 3;
          if (awayScore === 1) awayScore = 0;
          if (homeScore === awayScore && chance(0.9)) homeScore += 3;
        } else if (homeScore === awayScore) homeScore += 2;
        if (state === "live") {
          // Somewhere in the first half.
          homeScore = Math.round(homeScore * 0.4);
          awayScore = Math.round(awayScore * 0.4);
        }
      }

      const game: Game = {
        id: `demo_${slot.league.toLowerCase()}_${date}_${i + 1}`,
        league: slot.league,
        date,
        home: cfg.teams[homeAbbr],
        away: cfg.teams[awayAbbr],
        homeAbbr,
        awayAbbr,
        start,
        state,
        spreadHome,
        total,
        homeProb,
        homeScore,
        awayScore,
        lines: [],
      };

      const line = (marketKey: string, outcome: string, point: number | null, price: number, book: (typeof BOOKS)[number], player: string | null = null) =>
        game.lines.push({ id: randomUUID(), gameId: game.id, marketKey, outcome, player, point, price, book: book.key, bookTitle: book.title });

      for (const book of BOOKS) {
        const wobble = normal(0.012);
        line("h2h", game.home, null, american(homeProb + wobble + 0.022), book);
        line("h2h", game.away, null, american(1 - homeProb - wobble + 0.022), book);
        const [sh, sa] = pickOne(JUICE);
        line("spreads", game.home, spreadHome, sh, book);
        line("spreads", game.away, -spreadHome, sa, book);
        const [o, u] = pickOne(JUICE);
        line("totals", "Over", total, o, book);
        line("totals", "Under", total, u, book);
      }

      for (const spec of [...(props[slot.league].get(homeAbbr) ?? []), ...(props[slot.league].get(awayAbbr) ?? [])]) {
        if (spec.market === "player_anytime_td") {
          for (const book of BOOKS) line(spec.market, "Yes", null, spec.yesPrice! + pickOne([-10, 0, 0, 10]), book, spec.player);
          continue;
        }
        const scale = spec.market.includes("yds") ? 8 : spec.market === "player_threes" ? 0.6 : 1.5;
        const point = Math.max(0.5, Math.floor(spec.avg + normal(scale)) + 0.5);
        for (const book of BOOKS) {
          const [o, u] = pickOne(JUICE);
          line(spec.market, "Over", point, o, book, spec.player);
          line(spec.market, "Under", point, u, book, spec.player);
        }
      }
      games.push(game);
    });
  }
  return games;
}

/* ------------------------------------------------------------- selections */

interface SelectionRow {
  id: string;
  line: LineRow;
  status: PickStatus;
  finalScore: string | null;
  voidReason: string | null;
  settledAt: Date | null;
  settledBy: string | null;
}

const selections = new Map<string, SelectionRow>();
const propValues = new Map<string, number>();
const gameById = new Map<string, Game>();

/** The best price on offer for one bet (same market, outcome, player and point). */
function bestLine(game: Game, marketKey: string, outcome: string, player: string | null, point: number | null): LineRow | null {
  const offers = game.lines.filter(
    (l) => l.marketKey === marketKey && l.outcome === outcome && l.player === player && l.point === point,
  );
  return offers.sort((a, b) => americanToDecimal(b.price) - americanToDecimal(a.price))[0] ?? null;
}

const propKey = (l: LineRow) => `${l.gameId}|${l.player}|${l.marketKey}`;

/** A finished prop's stat, made up once per player and market and shared by every bet on it. */
function propValue(l: LineRow, want?: "won" | "lost"): number {
  const key = propKey(l);
  const known = propValues.get(key);
  if (known !== undefined) return known;
  let v: number;
  if (l.marketKey === "player_anytime_td") {
    const scores = want ? want === "won" : chance(0.38);
    v = scores ? (chance(0.25) ? 2 : 1) : 0;
  } else {
    const point = l.point ?? 0;
    const spread = l.marketKey.includes("yds") ? 45 : l.marketKey === "player_threes" ? 2 : l.marketKey === "player_points_rebounds_assists" ? 10 : 7;
    const overWins = want ? (want === "won") === (l.outcome === "Over") : chance(0.5);
    v = overWins ? point + 0.5 + int(0, spread) : Math.max(0, point - 0.5 - int(0, spread));
  }
  propValues.set(key, v);
  return v;
}

function grade(l: LineRow): { status: PickStatus; finalScore: string | null } {
  const game = gameById.get(l.gameId)!;
  if (game.state !== "final") return { status: "pending", finalScore: null };
  if (isGameMarket(l.marketKey)) {
    const result = { homeTeam: game.home, awayTeam: game.away, homeScore: game.homeScore!, awayScore: game.awayScore! };
    return { status: gradeLine(l, result) ?? "void", finalScore: finalScoreLabel(result) };
  }
  const v = propValue(l);
  let status: PickStatus;
  if (l.marketKey === "player_anytime_td") status = v >= 1 ? "won" : "lost";
  else {
    const over = v > (l.point ?? 0) ? "won" : v < (l.point ?? 0) ? "lost" : "push";
    status = l.outcome === "Over" ? over : over === "won" ? "lost" : over === "lost" ? "won" : "push";
  }
  return { status, finalScore: propResultLabel(l.player!, l.marketKey, v) };
}

/** Freezes a line into a selection (deduplicated like freezeLine), graded if its game is over. */
function select(l: LineRow, adminId: string): SelectionRow {
  const key = [l.gameId, l.marketKey, l.outcome, l.player, l.point, l.price, l.book].join("|");
  const existing = selections.get(key);
  if (existing) return existing;
  const game = gameById.get(l.gameId)!;
  const g = grade(l);
  const settled = g.status !== "pending";
  const row: SelectionRow = {
    id: randomUUID(),
    line: l,
    status: g.status,
    finalScore: g.finalScore,
    voidReason: null,
    settledAt: settled ? past(plus(game.start, LEAGUE[game.league].length + int(5, 50) * MIN)) : null,
    // Game markets grade themselves from the score; some props were settled by hand.
    settledBy: settled && !isGameMarket(l.marketKey) && chance(0.3) ? adminId : null,
  };
  selections.set(key, row);
  return row;
}

/* --------------------------------------------------------------- accounts */

interface DemoUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string | null;
  band: SpendBand;
  /** How much they use the site, 0–1. */
  level: number;
  createdAt: Date;
  suspended?: boolean;
}

const PEOPLE: Array<[string, string, string | null, SpendBand, number, number]> = [
  // display name, username, bio, spend band, activity, days since joining
  ["Marcus Reed", "marcus_r", "NFL sides and totals. Unders until proven otherwise.", "200_500", 0.85, 68],
  ["Dani Okafor", "dani_bets", "NBA props, mostly rebounds. Flat 1u, no chasing.", "50_200", 0.8, 64],
  ["Tyler Brooks", "tbrooks", "Sunday 1pm window is my church.", "500_1000", 0.6, 61],
  ["Priya Nair", "priya_n", "Numbers first. Line shopping is free money.", "200_500", 0.75, 57],
  ["Jordan Kim", "jkim_picks", "Parlays for fun, singles for rent.", "50_200", 0.7, 52],
  ["Sam Alvarez", "samalv", null, "under_50", 0.45, 49],
  ["Chris Donovan", "cdonovan", "Bills fan. Bias acknowledged.", "200_500", 0.5, 45],
  ["Alexis Grant", "lexi_g", "Tracking every bet since 2023.", "50_200", 0.65, 41],
  ["Mike Torres", "miket", "Primetime overs or nothing.", "over_1000", 0.55, 37],
  ["Hannah Lee", "hannah_lee", "Here for the props board.", "50_200", 0.6, 33],
  ["Derek Walsh", "dwalsh", "Contrarian by nature.", "500_1000", 0.4, 29],
  ["Nina Petrova", "ninap", "NBA totals and pace spots.", "200_500", 0.5, 24],
  ["Omar Haddad", "omar_h", null, "under_50", 0.35, 18],
  ["Kelsey Burke", "kburke", "Learning the ropes. Small stakes.", "under_50", 0.45, 12],
  ["Ray Jackson", "rayjack", "VIP picks, DM for access 💰", "over_1000", 0.2, 9],
  ["Luis Moreno", "lmoreno", null, "50_200", 0, 1],
];

/* ----------------------------------------------------------------- content */

const REASON_TAIL = [
  "The line has moved our way since open.",
  "We'd still play it a half-point worse; beyond that it's a pass.",
  "Smaller stake: the edge is real but thin.",
  "Projection is stable across the last three model runs.",
  "Market and model agree on the side and disagree on the size.",
];

const STATIC_POSTS = [
  "Card is looking thin on value so far. Waiting on the injury reports before I touch anything.",
  "Rule I keep relearning: if I have to talk myself into a bet, it's a pass.",
  "Flat 1u on everything this month. Boring, but my record actually means something now.",
  "Props board tonight is stacked. Pace-up spots everywhere.",
  "Who's tailing rank 1 tonight? Feels like free money, which is usually when it isn't.",
  "Logging every bet here has been humbling. I'm 4-11 on Thursday nights. No more Thursday nights.",
  "Line shopping across three books gained me about 6 cents a bet this month. Adds up.",
  "Christmas slate is going to be chaos. Five NBA games and the NFL on top of it.",
  "Quick tip for new folks: tap \"I took this\" before kickoff or it doesn't count toward your record.",
  "Second straight week the unders have carried me. Not complaining.",
  "Back-to-backs in December are where I make my money. Tired legs, lower totals.",
  "Hot take: same-game parlays are a tax. Singles all day.",
  "@{u} what book are you using for alt lines? Mine keeps limiting me.",
  "Big thanks to @{u} for the heads up on that rebounds line last week.",
  "My Monday night ritual: one bet, one beer, no live betting.",
  "Down 3 units this week. Sticking to the plan, not chasing.",
  "First week on here. Where do people talk NFL props?",
  "Closing line moved 1.5 points our way on two of tonight's picks. That's the real scoreboard.",
  "Sunday 1pm window is too much. I'm picking two games and ignoring the rest.",
  "Unpopular opinion: rebounds overs are the softest market in basketball.",
  "Anybody tracking props vs game bets this month? Feels like the props are carrying.",
  "@{u} you were right about that total. I owe you one.",
];

const REPLIES = [
  "Agreed, been my experience too.",
  "Tailing. Let's ride.",
  "I'm fading this one, sorry 😅",
  "What book had that price?",
  "Same. Discipline > picks.",
  "This aged well.",
  "Respectfully, no.",
  "Bookmarking this.",
  "How many units?",
  "Pace is the whole story here imo.",
  "Had the same read, got scared off by the injury news.",
  "Love it. Sending to the group chat.",
];

const QUOTES = ["This is the way.", "Saving this for next season.", "Couldn't agree more. Singles only for me."];

const PARLAY_CAPTIONS = ["", "", "", "Sweating this one tonight 🙏", "Small stake, big dreams.", "Built off today's board. Tail or fade.", "Ride or die."];

const SPAM = [
  "Want guaranteed 90% winners? DM me for my VIP group, link in bio 💰💰",
  "Stop losing money. My VIP picks went 47-3 this month. DM for access.",
];

/* --------------------------------------------------------------------- main */

async function main() {
  const [admin] = await db.select().from(t.users).limit(1);
  if (!admin || admin.role !== "admin") die("no admin account — run `npm run db:seed:demo`, which seeds it first.");
  const [{ n: existing }] = await db.select({ n: count() }).from(t.picks);
  if (existing > 0) die("the database already has picks — run `npm run db:seed:demo`, which clears it first.");

  // What src/db/seed.ts leaves alone.
  await db.delete(t.reports);
  await db.delete(t.feedback);
  await db.delete(t.signupSurveys);
  await db.delete(t.waitlist);
  await db.delete(t.selections);
  await db.delete(t.lines);
  await db.delete(t.games);
  await db.delete(t.oddsSync);

  const adminId = admin.id;
  const audit: (typeof t.auditLog.$inferInsert)[] = [];
  const log = (createdAt: Date, actor: { id: string; email: string } | null, action: string, entity: string | null, entityId: string | null, meta: Record<string, unknown> | null) =>
    audit.push({ actorId: actor?.id ?? null, actorEmail: actor?.email ?? "grader", action, entity, entityId, meta, createdAt });
  const adminActor = { id: admin.id, email: admin.email };

  /* ------------------------------------------------------------ accounts */

  const password = process.env.SEED_PASSWORD;
  const passwordHash = password ? await bcrypt.hash(password, 12) : admin.passwordHash;
  const people: DemoUser[] = PEOPLE.map(([displayName, username, bio, band, level, days]) => ({
    id: randomUUID(),
    email: `${displayName.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
    username,
    displayName,
    bio,
    band,
    level,
    createdAt: new Date(now.getTime() - days * DAY - int(0, 20) * HOUR),
    suspended: username === "rayjack",
  }));
  const byName = (u: string) => people.find((p) => p.username === u)!;
  const ray = byName("rayjack");
  const suspendedAt = new Date(now.getTime() - 3 * DAY);

  // The admin predates everyone they invited.
  await db.update(t.users).set({ createdAt: new Date(now.getTime() - 90 * DAY), termsAcceptedAt: new Date(now.getTime() - 90 * DAY) }).where(eq(t.users.id, adminId));
  await db.insert(t.users).values(
    people.map((p) => ({
      id: p.id,
      email: p.email,
      username: p.username,
      displayName: p.displayName,
      bio: p.bio,
      passwordHash,
      monthlySpendBand: p.band,
      role: "user" as const,
      emailVerifiedAt: p.createdAt,
      termsAcceptedAt: p.createdAt,
      lastLoginAt: p.level > 0 ? new Date(now.getTime() - int(1, Math.round(72 * (1.2 - p.level))) * HOUR) : p.createdAt,
      suspendedAt: p.suspended ? suspendedAt : null,
      suspendedReason: p.suspended ? "Posting referral links to a paid tipster group." : null,
      suspendedBy: p.suspended ? adminId : null,
      createdAt: p.createdAt,
      updatedAt: p.createdAt,
    })),
  );

  const invitations: (typeof t.invitations.$inferInsert)[] = [];
  for (const p of people) {
    const id = randomUUID();
    const sentAt = new Date(p.createdAt.getTime() - int(2, 30) * HOUR);
    invitations.push({ id, email: p.email, tokenHash: hash(token()), status: "accepted", invitedBy: adminId, acceptedUserId: p.id, expiresAt: plus(sentAt, 7 * DAY), acceptedAt: p.createdAt, createdAt: sentAt, updatedAt: p.createdAt });
    log(sentAt, adminActor, "invite.sent", "invitation", id, { email: p.email });
    log(p.createdAt, { id: p.id, email: p.email }, "user.onboarded", "user", p.id, { invitationId: id, selfServe: false });
  }
  log(suspendedAt, adminActor, "user.suspended", "user", ray.id, { email: ray.email, reason: "Posting referral links to a paid tipster group." });

  /* -------------------------------------------------------------- waitlist */

  const WAITLIST: Array<[string, "landing" | "signup", "confirmed" | "unconfirmed" | "invited", number]> = [
    ["avery.cole", "landing", "invited", 21], ["jamie.fox", "landing", "invited", 19], ["casey.ng", "signup", "invited", 16],
    ["morgan.white", "landing", "confirmed", 15], ["riley.park", "signup", "confirmed", 14], ["drew.santos", "landing", "confirmed", 13],
    ["quinn.adams", "landing", "confirmed", 11], ["blake.murphy", "signup", "confirmed", 10], ["parker.hill", "landing", "confirmed", 9],
    ["reese.coleman", "landing", "confirmed", 7], ["skyler.diaz", "signup", "confirmed", 6], ["emerson.hart", "landing", "confirmed", 5],
    ["rowan.ellis", "landing", "unconfirmed", 4], ["finley.shaw", "signup", "unconfirmed", 3], ["harper.lane", "landing", "unconfirmed", 2],
    ["sage.bennett", "landing", "unconfirmed", 1],
  ];
  const waitRows: (typeof t.waitlist.$inferInsert)[] = [];
  const surveys: (typeof t.signupSurveys.$inferInsert)[] = [];
  const surveyFor = (email: string, fullName: string, source: string, createdAt: Date): typeof t.signupSurveys.$inferInsert => {
    const never = chance(0.1);
    return {
      email, fullName, is21: true, source, createdAt, updatedAt: createdAt,
      betFrequency: never ? "Never" : pickOne(["A few times per month", "A few times per week", "Daily/Almost Daily", "Depends on the season"]),
      experience: pickOne(["Beginner", "Intermediate", "Intermediate", "Experienced", "Expert"]),
      sports: sample(["NFL", "NBA", "NFL", "NBA", "College Sports", "UFC/MMA", "NHL"], int(1, 3)).filter((v, i, a) => a.indexOf(v) === i),
      sportsbooks: never ? [] : sample(["DraftKings", "FanDuel", "BetMGM", "Caesars"], int(1, 2)),
      betSize: never ? null : pickOne(["Under $10", "$10–$25", "$25–$50", "$50–$100", "$100–$250"]),
      decisionTools: never ? [] : sample(["Stats", "Social media", "Personal research", "Odds/analytics platforms", "Friends"], int(1, 3)),
      wants: pickOne([
        "Picks I can actually check against a record.",
        "Help with player props, I never know which lines are soft.",
        "A place to talk bets without the tout spam.",
        "Better bankroll discipline.",
      ]),
      willGiveFeedback: chance(0.8),
      willDoSurvey: chance(0.6),
    };
  };
  for (const [name, source, status, days] of WAITLIST) {
    const email = `${name}@example.com`;
    const createdAt = new Date(now.getTime() - days * DAY - int(0, 12) * HOUR);
    const confirmed = status !== "unconfirmed";
    waitRows.push({
      email, source, leaveToken: token(), createdAt,
      confirmedAt: confirmed ? plus(createdAt, int(5, 180) * MIN) : null,
      confirmTokenHash: confirmed ? null : hash(token()),
      confirmSentAt: plus(createdAt, MIN),
      invitedAt: status === "invited" ? new Date(now.getTime() - int(1, 4) * DAY) : null,
    });
    const fullName = name.split(".").map((s) => s[0].toUpperCase() + s.slice(1)).join(" ");
    if (source === "signup") surveys.push(surveyFor(email, fullName, "signup", createdAt));
    if (status === "invited") {
      const id = randomUUID();
      const sentAt = waitRows[waitRows.length - 1].invitedAt!;
      invitations.push({ id, email, tokenHash: hash(token()), status: "pending", invitedBy: adminId, expiresAt: plus(sentAt, 7 * DAY), createdAt: sentAt, updatedAt: sentAt });
      log(sentAt, adminActor, "invite.sent", "invitation", id, { email });
    }
  }
  for (const p of people.slice(0, 5)) surveys.push(surveyFor(p.email, p.displayName, "invite", p.createdAt));
  {
    const expiredAt = new Date(now.getTime() - 20 * DAY);
    const revokedAt = new Date(now.getTime() - 8 * DAY);
    const e = randomUUID();
    const r = randomUUID();
    invitations.push({ id: e, email: "taylor.brooks@example.com", tokenHash: hash(token()), status: "expired", invitedBy: adminId, expiresAt: plus(expiredAt, 7 * DAY), createdAt: expiredAt, updatedAt: plus(expiredAt, 7 * DAY) });
    invitations.push({ id: r, email: "wrong.address@example.com", tokenHash: hash(token()), status: "revoked", invitedBy: adminId, expiresAt: plus(revokedAt, 7 * DAY), createdAt: revokedAt, updatedAt: plus(revokedAt, HOUR) });
    log(expiredAt, adminActor, "invite.sent", "invitation", e, { email: "taylor.brooks@example.com" });
    log(revokedAt, adminActor, "invite.sent", "invitation", r, { email: "wrong.address@example.com" });
    log(plus(revokedAt, HOUR), adminActor, "invite.revoked", "invitation", r, { email: "wrong.address@example.com" });
  }
  await db.insert(t.invitations).values(invitations);
  await db.insert(t.waitlist).values(waitRows);
  await db.insert(t.signupSurveys).values(surveys);

  /* ------------------------------------------------------------------ feed */

  const games = buildGames(await loadPropSpecs());
  for (const g of games) gameById.set(g.id, g);

  /* ----------------------------------------------------------------- picks */

  type PickRow = typeof t.picks.$inferInsert & { id: string; slateDate: string; startsAt: Date; createdAt: Date };
  const picks: PickRow[] = [];
  const slates = new Map<string, typeof t.slates.$inferInsert>();
  const parlays: Array<typeof t.parlays.$inferInsert & { id: string; createdAt: Date; firstStart: Date; legs: SelectionRow[] }> = [];
  let voided = false;
  const scores = new Map<string, number>();

  for (let offset = -13; offset <= 1; offset++) {
    const date = addDays(today, offset);
    const day = games.filter((g) => g.date === date);
    if (day.length === 0) continue;
    const draft = offset === 1;
    const firstStart = new Date(Math.min(...day.map((g) => g.start.getTime())));
    const publishedAt = draft ? null : new Date(Math.min(firstStart.getTime() - int(150, 300) * MIN, now.getTime() - 30 * MIN));
    const madeAt = (i: number) => new Date((publishedAt ?? now).getTime() - (draft ? int(10, 90) : int(40, 160) - i * 3) * MIN);

    const made: PickDraft[] = [];

    // Game bets: one per game, best of the day first.
    for (const game of sample(day, Math.min(day.length, int(3, 6)))) {
      const market = pickOne(["spreads", "spreads", "spreads", "totals", "totals", "h2h"] as const);
      const sides = market === "totals" ? ["Over", "Under"] : [game.home, game.away];
      const point = (side: string) => (market === "totals" ? game.total : market === "spreads" ? (side === game.home ? game.spreadHome : -game.spreadHome) : null);
      const offers = sides.map((side) => bestLine(game, market, side, null, point(side))!);
      let line: LineRow;
      if (game.state === "final") {
        const want = chance(0.57) ? "won" : "lost";
        const hits = offers.filter((o) => grade(o).status === want);
        line = hits.length ? pickOne(hits) : pickOne(offers);
      } else line = pickOne(offers);
      const sel = select(line, adminId);
      const edge = Math.round((0.8 + rand() * 3.2) * 10) / 10;
      const team = line.outcome;
      const nick = team.split(" ").pop();
      const pt = line.point ?? 0;
      const projection =
        pt < 0 ? `${nick} by ${(-pt + edge).toFixed(1)}` : pt - edge > 0 ? `${nick} to lose by only ${(pt - edge).toFixed(1)}` : `${nick} to win outright by ${(edge - pt).toFixed(1)}`;
      const reasoning =
        market === "spreads"
          ? `SSA projects ${projection} against a number of ${pt > 0 ? "+" : ""}${pt}. ${pickOne(REASON_TAIL)}`
          : market === "totals"
            ? `SSA projects ${(line.outcome === "Over" ? game.total + edge * 1.5 : game.total - edge * 1.5).toFixed(1)} combined points against a total of ${game.total}. ${pickOne(REASON_TAIL)}`
            : `SSA gives ${team} a ${Math.min(88, Math.round(100 / americanToDecimal(line.price) + edge * 2))}% chance to win; the price implies ${Math.round(100 / americanToDecimal(line.price))}%. ${pickOne(REASON_TAIL)}`;
      made.push(pickFrom(sel, game, date, { units: pickOne([1, 1, 1.5, 2, 2, 3]), confidence: int(55, 79), evPct: edge * 1.6, reasoning }));
    }

    // Player props: one per player.
    const propTarget = int(2, 5);
    const propLines = day.flatMap((g) => g.lines.filter((l) => l.player && l.book === "draftkings" && (l.outcome === "Over" || l.outcome === "Yes")));
    const seenPlayers = new Set<string>();
    for (const base of shuffle(propLines)) {
      if (made.filter((m) => m.category === "prop").length >= propTarget || seenPlayers.has(base.player!)) continue;
      seenPlayers.add(base.player!);
      const game = gameById.get(base.gameId)!;
      const outcomes = base.marketKey === "player_anytime_td" ? ["Yes"] : chance(0.62) ? ["Over"] : ["Under"];
      const line = bestLine(game, base.marketKey, outcomes[0], base.player, base.point)!;
      if (game.state === "final") propValue(line, chance(0.55) ? "won" : "lost");
      const sel = select(line, adminId);
      const label = PROP_LABELS[line.marketKey] ?? line.marketKey;
      const edge = line.marketKey.includes("yds") ? int(6, 22) : line.marketKey === "player_threes" ? 0.4 + int(0, 6) / 10 : 0.8 + int(0, 30) / 10;
      const reasoning =
        line.marketKey === "player_anytime_td"
          ? `SSA has ${line.player} scoring in ${Math.round(100 / americanToDecimal(line.price) + int(4, 11))}% of simulations; the price implies ${Math.round(100 / americanToDecimal(line.price))}%.`
          : `SSA projects ${line.player} for ${(line.outcome === "Over" ? line.point! + edge : Math.max(0, line.point! - edge)).toFixed(1)} ${label.toLowerCase()} against a line of ${line.point}. ${pickOne(REASON_TAIL)}`;
      made.push(pickFrom(sel, game, date, { units: pickOne([0.5, 1, 1, 1.5]), confidence: int(52, 74), evPct: 1 + rand() * 6, reasoning }));
    }

    // One prop scratched before it started, to show a void.
    if (!voided && offset <= -5) {
      const prop = made.find((m) => m.category === "prop" && m.status !== "pending");
      if (prop) {
        voided = true;
        const sel = [...selections.values()].find((s) => s.id === prop.selectionId)!;
        sel.status = "void";
        sel.finalScore = null;
        sel.voidReason = "Ruled out before the game; the book voided the bet.";
        sel.settledBy = adminId;
        Object.assign(prop, { status: "void", finalScore: null, voidReason: sel.voidReason, settledBy: adminId });
      }
    }

    for (const category of ["game", "prop"] as const) {
      made
        .filter((m) => m.category === category)
        .sort((a, b) => scores.get(b.id)! - scores.get(a.id)!)
        .forEach((row, i) => {
          picks.push({ ...row, rank: i + 1, featured: i === 0 && chance(category === "game" ? 0.5 : 0.25), createdAt: madeAt(i) });
        });
    }
    const dayPicks = picks.filter((p) => p.slateDate === date);
    slates.set(date, {
      date,
      publishedAt,
      publishedBy: publishedAt ? adminId : null,
      note: chance(0.25) ? pickOne(["Light card today; we only play the numbers we like.", "Two games moved after the injury report. Prices below are the ones we took.", "Holiday slate: picks lock at each game's start as usual."]) : null,
      createdAt: new Date((publishedAt ?? now).getTime() - 3 * HOUR),
    });
    for (const p of dayPicks) {
      log(p.createdAt, adminActor, "pick.created", "pick", null, { slateDate: date, category: p.category, rank: p.rank, selectionId: p.selectionId, line: p.selection, price: p.price, book: p.book });
    }

    // Oobee's parlay of the day: the top game bets, one per game.
    const legs = dayPicks.filter((p) => p.category === "game").slice(0, int(2, 3));
    if (legs.length >= 2) {
      const id = randomUUID();
      const createdAt = new Date((publishedAt ?? now).getTime() - int(5, 30) * MIN);
      parlays.push({
        id, ownerId: null, slateDate: date, rank: 1, featured: chance(0.3),
        title: `${WEEKDAY[weekday(date)]} ${legs.length}-leg`,
        price: null, units: pickOne(["0.50", "1.00"]), confidence: int(26, 42), evPct: (3 + rand() * 6).toFixed(2),
        reasoning: `Our ${legs.length} strongest game bets on the board, one per game, so no leg leans on another.`,
        createdAt, updatedAt: createdAt,
        firstStart: new Date(Math.min(...legs.map((l) => l.startsAt.getTime()))),
        legs: legs.map((l) => [...selections.values()].find((s) => s.id === l.selectionId)!),
      });
      log(createdAt, adminActor, "parlay.created", "parlay", id, { slateDate: date, rank: 1, legs: legs.length });
    }
    if (publishedAt) {
      const gameCount = dayPicks.filter((p) => p.category === "game").length;
      const propCount = dayPicks.length - gameCount;
      log(publishedAt, adminActor, "slate.published", "slate", date, { pickCount: dayPicks.length, gameCount, propCount });
    }
  }

  type PickDraft = ReturnType<typeof pickFrom>;
  function pickFrom(sel: SelectionRow, game: Game, date: string, x: { units: number; confidence: number; evPct: number; reasoning: string }) {
    const l = sel.line;
    const id = randomUUID();
    scores.set(id, x.confidence + x.units * 3 + rand() * 5);
    return {
      id,
      slateDate: date,
      category: marketCategory(l.marketKey),
      sport: LEAGUE[game.league].sport,
      league: game.league,
      event: eventLabel({ awayTeam: game.away, homeTeam: game.home }),
      startsAt: game.start,
      market: marketEnum(l.marketKey),
      selection: lineLabel(l),
      price: l.price,
      book: l.bookTitle,
      units: x.units.toFixed(2),
      confidence: x.confidence,
      evPct: x.evPct.toFixed(2),
      reasoning: x.reasoning,
      status: sel.status,
      finalScore: sel.finalScore,
      settledAt: sel.settledAt,
      settledBy: sel.settledBy,
      voidReason: sel.voidReason,
      selectionId: sel.id,
      createdAt: now,
    };
  }

  /* ------------------------------------------------------ community parlays */

  const active = people.filter((p) => p.level > 0 && !p.suspended);
  const buildCommunity = (owner: DemoUser, pool: Game[], createdAt: Date) => {
    const chosen = sample(pool, int(2, Math.min(4, pool.length)));
    if (chosen.length < 2) return;
    const legs = chosen.map((game) => {
      const usable = game.lines.filter((l) => l.book === "draftkings");
      const propOffers = usable.filter((l) => l.player);
      const base = propOffers.length && chance(0.35) ? pickOne(propOffers) : pickOne(usable.filter((l) => !l.player));
      return select(bestLine(game, base.marketKey, base.outcome, base.player, base.point)!, adminId);
    });
    const firstStart = new Date(Math.min(...chosen.map((g) => g.start.getTime())));
    const id = randomUUID();
    parlays.push({
      id, ownerId: owner.id, slateDate: slateDateString(firstStart), rank: null, shared: chance(0.75), createdAt, updatedAt: createdAt, firstStart, legs,
    });
  };
  for (let offset = -13; offset <= 0; offset++) {
    const date = addDays(today, offset);
    const day = games.filter((g) => g.date === date);
    const firstStart = day.length ? new Date(Math.min(...day.map((g) => g.start.getTime()))) : null;
    if (!firstStart) continue;
    for (let i = 0; i < int(1, 3); i++) {
      const createdAt = between(new Date(firstStart.getTime() - int(60, 420) * MIN), new Date(firstStart.getTime() - 10 * MIN));
      const owners = active.filter((p) => p.createdAt < createdAt);
      if (owners.length) buildCommunity(pickOne(owners), day.filter((g) => g.start > createdAt), createdAt);
    }
  }
  const ahead = games.filter((g) => g.state === "upcoming" && g.league === "NFL" && g.date > today);
  for (let i = 0; i < 3 && ahead.length >= 2; i++) buildCommunity(pickOne(active), ahead, new Date(now.getTime() - int(10, 300) * MIN));

  // A day that only has community parlays still needs its slate row (unpublished, as the app makes it).
  for (const p of parlays) if (!slates.has(p.slateDate)) slates.set(p.slateDate, { date: p.slateDate, publishedAt: null, createdAt: p.createdAt });

  /* ------------------------------------------------------- feed inserts */

  for (const g of games) gameById.set(g.id, g);
  await insertChunks(t.games, games.map((g) => ({
    id: g.id, league: g.league, sportKey: LEAGUE[g.league].sportKey, homeTeam: g.home, awayTeam: g.away, commenceTime: g.start,
    completed: g.state === "final", homeScore: g.homeScore, awayScore: g.awayScore,
    scoresUpdatedAt: g.state === "upcoming" ? null : g.state === "final" ? plus(g.start, LEAGUE[g.league].length) : new Date(now.getTime() - 2 * MIN),
    propsSyncedAt: plus(g.start, -int(3, 20) * HOUR),
    syncedAt: g.state === "upcoming" ? new Date(now.getTime() - int(5, 40) * MIN) : plus(g.start, -10 * MIN),
  })));
  await insertChunks(t.lines, games.flatMap((g) => g.lines.map((l) => ({
    id: l.id, gameId: l.gameId, marketKey: l.marketKey, outcome: l.outcome, player: l.player,
    point: l.point === null ? null : l.point.toFixed(1), price: l.price, book: l.book, bookTitle: l.bookTitle,
    available: g.state === "upcoming",
    providerUpdatedAt: g.state === "upcoming" ? new Date(now.getTime() - int(5, 60) * MIN) : plus(g.start, -int(5, 30) * MIN),
    syncedAt: g.state === "upcoming" ? new Date(now.getTime() - int(5, 40) * MIN) : plus(g.start, -10 * MIN),
  }))));
  await insertChunks(t.selections, [...selections.values()].map((s) => ({
    id: s.id, gameId: s.line.gameId, marketKey: s.line.marketKey, outcome: s.line.outcome, player: s.line.player,
    point: s.line.point === null ? null : s.line.point.toFixed(1), price: s.line.price, book: s.line.book, bookTitle: s.line.bookTitle,
    status: s.status, finalScore: s.finalScore, voidReason: s.voidReason, settledAt: s.settledAt, settledBy: s.settledBy,
    createdAt: plus(gameById.get(s.line.gameId)!.start, -int(2, 8) * HOUR),
  })));
  for (const s of selections.values()) {
    if (s.status === "pending" || !s.settledAt) continue;
    const by = s.settledBy ? adminActor : null;
    log(s.settledAt, by, `selection.settled.${s.status}${by ? "" : ".auto"}`, "selection", s.id, { finalScore: s.finalScore, voidReason: s.voidReason });
  }
  await db.insert(t.slates).values([...slates.values()]);
  await insertChunks(t.picks, picks);
  await insertChunks(t.parlays, parlays.map((p) => ({
    id: p.id, ownerId: p.ownerId, slateDate: p.slateDate, rank: p.rank, featured: p.featured ?? false, title: p.title ?? null, price: p.price ?? null,
    units: p.units ?? null, confidence: p.confidence ?? null, evPct: p.evPct ?? null, reasoning: p.reasoning ?? null, shared: p.shared ?? false,
    createdAt: p.createdAt, updatedAt: p.createdAt,
  })));
  await insertChunks(t.parlaySelectionLegs, parlays.flatMap((p) => p.legs.map((s) => ({ parlayId: p.id, selectionId: s.id }))));

  /* ------------------------------------------------------------- follows */

  const pickFollows: (typeof t.pickFollows.$inferInsert)[] = [];
  const parlayFollows: (typeof t.parlayFollows.$inferInsert)[] = [];
  const activeDays = new Map<string, Set<string>>();
  const touch = (userId: string, when: Date) => {
    const set = activeDays.get(userId) ?? new Set<string>();
    set.add(slateDateString(when));
    activeDays.set(userId, set);
  };
  for (const p of picks) {
    const slate = slates.get(p.slateDate)!;
    if (!slate.publishedAt) continue;
    for (const u of active) {
      if (u.createdAt > slate.publishedAt || !chance(u.level * 0.42)) continue;
      if (slate.publishedAt.getTime() >= Math.min(p.startsAt.getTime(), now.getTime()) - 2 * MIN) continue;
      const createdAt = between(plus(slate.publishedAt, MIN), plus(p.startsAt, -MIN));
      pickFollows.push({ userId: u.id, pickId: p.id, createdAt });
      touch(u.id, createdAt);
    }
  }
  const play: Array<{ owner: string; actor: string; parlayId: string; at: Date }> = [];
  for (const par of parlays) {
    const slate = slates.get(par.slateDate);
    const open = par.ownerId === null ? (slate?.publishedAt ?? null) : par.shared ? par.createdAt : null;
    if (!open || open.getTime() >= Math.min(par.firstStart.getTime(), now.getTime()) - 2 * MIN) continue;
    for (const u of active) {
      if (u.id === par.ownerId || u.createdAt > open) continue;
      if (!chance(par.ownerId === null ? u.level * 0.3 : 0.14)) continue;
      const createdAt = between(plus(open, MIN), plus(par.firstStart, -MIN));
      parlayFollows.push({ userId: u.id, parlayId: par.id, createdAt });
      touch(u.id, createdAt);
      if (par.ownerId) play.push({ owner: par.ownerId, actor: u.id, parlayId: par.id, at: createdAt });
    }
  }
  await insertChunks(t.pickFollows, pickFollows);
  await insertChunks(t.parlayFollows, parlayFollows);

  /* -------------------------------------------------------------- social */

  const everyone = [...people.filter((p) => !p.suspended), { id: adminId, username: admin.username, createdAt: new Date(now.getTime() - 90 * DAY) } as DemoUser];
  const hannah = byName("hannah_lee");
  const blocked = (a: string, b: string) => (a === hannah.id && b === ray.id) || (a === ray.id && b === hannah.id);

  const userFollows: (typeof t.userFollows.$inferInsert)[] = [];
  for (const u of people.filter((p) => p.level > 0)) {
    const targets = sample(everyone.filter((o) => o.id !== u.id && !blocked(u.id, o.id)), int(3, 8));
    if (!targets.some((x) => x.id === adminId) && chance(0.6)) targets.push(everyone[everyone.length - 1]);
    for (const o of targets) userFollows.push({ followerId: u.id, followeeId: o.id, createdAt: between(plus(u.createdAt, HOUR), plus(u.createdAt, 10 * DAY)) });
  }
  await insertChunks(t.userFollows, userFollows);

  interface PostRow { id: string; authorId: string; parentId: string | null; quoteId: string | null; parlayId: string | null; body: string; createdAt: Date }
  const posts: PostRow[] = [];
  const posters = people.filter((p) => p.level > 0 && !p.suspended);

  for (const tpl of STATIC_POSTS) {
    const author = pickOne(posters);
    const createdAt = between(new Date(Math.max(author.createdAt.getTime() + HOUR, now.getTime() - 14 * DAY)), plus(now, -20 * MIN));
    const other = pickOne(posters.filter((p) => p.id !== author.id));
    posts.push({ id: randomUUID(), authorId: author.id, parentId: null, quoteId: null, parlayId: null, body: tpl.replace("{u}", other.username), createdAt });
  }
  // Results posts: about picks the author actually took.
  const settledFollows = pickFollows.filter((f) => {
    const p = picks.find((x) => x.id === f.pickId)!;
    return p.status !== "pending" && p.status !== "void" && p.settledAt! < now;
  });
  for (const f of sample(settledFollows, 14)) {
    const p = picks.find((x) => x.id === f.pickId)!;
    const odds = p.price > 0 ? `+${p.price}` : String(p.price);
    const body =
      p.status === "won"
        ? pickOne([`${p.selection} ✅ Tailed it at ${odds}.`, `Cashed ${p.selection}. Nice one, board.`, `${p.selection} never in doubt (it was in doubt).`])
        : p.status === "lost"
          ? pickOne([`${p.selection} ❌ That one stung.`, `Took ${p.selection} at ${odds}. On to the next.`, `${p.selection}... we go again tomorrow.`])
          : `${p.selection} pushed. Money back, no harm done.`;
    const createdAt = plus(p.settledAt!, int(5, 90) * MIN);
    if (createdAt < now) posts.push({ id: randomUUID(), authorId: f.userId, parentId: null, quoteId: null, parlayId: null, body, createdAt });
  }
  // Shared community parlays are posts too.
  for (const par of parlays) {
    if (!par.ownerId || !par.shared) continue;
    posts.push({ id: randomUUID(), authorId: par.ownerId, parentId: null, quoteId: null, parlayId: par.id, body: pickOne(PARLAY_CAPTIONS), createdAt: plus(par.createdAt, 5_000) });
  }
  // The admin's own posts, for notifications to land on.
  const todaySlate = slates.get(today);
  if (todaySlate?.publishedAt) {
    const n = picks.filter((p) => p.slateDate === today);
    posts.push({ id: randomUUID(), authorId: adminId, parentId: null, quoteId: null, parlayId: null, body: `Today's board is up: ${n.filter((p) => p.category === "game").length} game bets and ${n.filter((p) => p.category === "prop").length} player props. Picks lock at each game's start.`, createdAt: plus(todaySlate.publishedAt, 4 * MIN) });
  }
  posts.push({ id: randomUUID(), authorId: adminId, parentId: null, quoteId: null, parlayId: null, body: "Every pick on the board is graded against the final score, losses included. Tap \"I took this\" before kick-off and it counts on your own record too.", createdAt: new Date(now.getTime() - 9 * DAY) });
  // Ray's spam, before the suspension (the second was removed after a report).
  const spamPost: PostRow = { id: randomUUID(), authorId: ray.id, parentId: null, quoteId: null, parlayId: null, body: SPAM[0], createdAt: new Date(suspendedAt.getTime() - 20 * HOUR) };
  posts.push(spamPost);

  const topLevel = posts.filter((p) => !p.parentId && p.authorId !== ray.id);
  for (const parent of topLevel) {
    if (!chance(0.45)) continue;
    for (const author of sample(posters.filter((p) => p.id !== parent.authorId && !blocked(p.id, parent.authorId)), int(1, 3))) {
      const createdAt = plus(parent.createdAt, int(3, 300) * MIN);
      if (createdAt > now || createdAt < author.createdAt) continue;
      posts.push({ id: randomUUID(), authorId: author.id, parentId: parent.id, quoteId: null, parlayId: null, body: pickOne(REPLIES), createdAt });
    }
  }
  // A reply that got reported.
  const marcus = byName("marcus_r");
  const tbrooks = byName("tbrooks");
  const marcusPost = topLevel.find((p) => p.authorId === marcus.id) ?? topLevel[0];
  const rude: PostRow = { id: randomUUID(), authorId: tbrooks.id, parentId: marcusPost.id, quoteId: null, parlayId: null, body: "Imagine tailing that. Clown move.", createdAt: between(plus(marcusPost.createdAt, 10 * MIN), plus(marcusPost.createdAt, 6 * HOUR)) };
  posts.push(rude);
  for (const body of QUOTES) {
    const quoted = pickOne(topLevel.filter((p) => !p.parlayId && p.body));
    const author = pickOne(posters.filter((p) => p.id !== quoted.authorId));
    const createdAt = plus(quoted.createdAt, int(20, 600) * MIN);
    if (createdAt < now) posts.push({ id: randomUUID(), authorId: author.id, parentId: null, quoteId: quoted.id, parlayId: null, body, createdAt });
  }
  // Parents before replies, for the foreign key.
  posts.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  await insertChunks(t.posts, posts.map((p) => ({ id: p.id, authorId: p.authorId, parentId: p.parentId, quoteId: p.quoteId, parlayId: p.parlayId, body: p.body, createdAt: p.createdAt })));
  for (const p of posts) touch(p.authorId, p.createdAt);

  const likes: (typeof t.postLikes.$inferInsert)[] = [];
  const reposts: (typeof t.postReposts.$inferInsert)[] = [];
  const views: (typeof t.postViews.$inferInsert)[] = [];
  for (const post of posts) {
    const crowd = posters.filter((u) => u.id !== post.authorId && u.createdAt < post.createdAt && !blocked(u.id, post.authorId));
    const likers = sample(crowd, int(0, post.authorId === adminId ? 9 : 6));
    for (const u of likers) {
      const createdAt = plus(post.createdAt, int(1, 600) * MIN);
      if (createdAt < now) likes.push({ userId: u.id, postId: post.id, createdAt });
    }
    if (!post.parentId && chance(0.14)) {
      for (const u of sample(crowd, int(1, 2))) {
        const createdAt = plus(post.createdAt, int(10, 900) * MIN);
        if (createdAt < now) reposts.push({ userId: u.id, postId: post.id, createdAt });
      }
    }
    const viewers = new Set([...likers.map((u) => u.id), ...sample(crowd, int(2, 10)).map((u) => u.id)]);
    for (const id of viewers) views.push({ postId: post.id, userId: id, createdAt: between(post.createdAt, plus(post.createdAt, DAY)) });
  }
  await insertChunks(t.postLikes, likes);
  await insertChunks(t.postReposts, reposts);
  await insertChunks(t.postViews, views);
  for (const l of likes) touch(l.userId, l.createdAt!);

  /* -------------------------------------------------------- notifications */

  const notes = new Map<string, typeof t.notifications.$inferInsert>();
  const notify = (userId: string, actorId: string, kind: (typeof t.notificationKindEnum.enumValues)[number], when: Date, postId: string | null = null, parlayId: string | null = null) => {
    if (userId === actorId) return;
    const key = [userId, actorId, kind, postId, parlayId].join("|");
    if (notes.has(key)) return;
    notes.set(key, { userId, actorId, kind, postId, parlayId, createdAt: when, readAt: when < new Date(now.getTime() - 2 * DAY) ? plus(when, int(10, 600) * MIN) : null });
  };
  const postById = new Map(posts.map((p) => [p.id, p]));
  for (const l of likes) notify(postById.get(l.postId)!.authorId, l.userId, "like", l.createdAt!, l.postId);
  for (const r of reposts) notify(postById.get(r.postId)!.authorId, r.userId, "repost", r.createdAt!, r.postId);
  for (const p of posts) {
    if (p.parentId) notify(postById.get(p.parentId)!.authorId, p.authorId, "reply", p.createdAt, p.id);
    if (p.quoteId) notify(postById.get(p.quoteId)!.authorId, p.authorId, "quote", p.createdAt, p.id);
    for (const m of p.body.matchAll(/@([a-z0-9_]{3,20})/g)) {
      const target = everyone.find((e) => e.username === m[1]);
      if (target) notify(target.id, p.authorId, "mention", p.createdAt, p.id);
    }
  }
  for (const f of userFollows) notify(f.followeeId, f.followerId, "follow", f.createdAt!);
  for (const x of play) notify(x.owner, x.actor, "play", x.at, null, x.parlayId);
  await insertChunks(t.notifications, [...notes.values()]);

  /* ------------------------------------------------- moderation, feedback */

  const priya = byName("priya_n");
  await db.insert(t.userMutes).values({ userId: priya.id, mutedId: byName("dwalsh").id, createdAt: new Date(now.getTime() - 6 * DAY) });
  await db.insert(t.userBlocks).values({ blockerId: hannah.id, blockedId: ray.id, createdAt: new Date(suspendedAt.getTime() - 6 * HOUR) });

  await db.insert(t.reports).values([
    { reporterId: hannah.id, postId: null, targetUserId: ray.id, postBody: SPAM[1], reason: "scam", note: "Selling picks in the replies.", outcome: "removed", resolvedAt: suspendedAt, resolvedBy: adminId, createdAt: new Date(suspendedAt.getTime() - 9 * HOUR) },
    { reporterId: byName("dani_bets").id, postId: spamPost.id, targetUserId: ray.id, postBody: spamPost.body, reason: "spam", note: null, createdAt: new Date(suspendedAt.getTime() - 4 * HOUR) },
    { reporterId: marcus.id, postId: rude.id, targetUserId: tbrooks.id, postBody: rude.body, reason: "harassment", note: "Not the first time.", createdAt: past(plus(rude.createdAt, 40 * MIN)) },
    { reporterId: byName("kburke").id, postId: null, targetUserId: byName("miket").id, postBody: null, reason: "other", note: "Is this account pretending to be staff?", outcome: "dismissed", resolvedAt: new Date(now.getTime() - 5 * DAY), resolvedBy: adminId, createdAt: new Date(now.getTime() - 6 * DAY) },
  ]);

  const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
  const UA_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const fb = (u: string, kind: "bug" | "idea" | "other", body: string, pagePath: string, ua: string, daysAgo: number, resolved = false) => {
    const createdAt = new Date(now.getTime() - daysAgo * DAY - int(0, 600) * MIN);
    return { userId: byName(u).id, kind, body, pagePath, userAgent: ua, createdAt, resolvedAt: resolved ? plus(createdAt, int(2, 30) * HOUR) : null, resolvedBy: resolved ? adminId : null };
  };
  await db.insert(t.feedback).values([
    fb("dani_bets", "bug", "Switching from Player props back to Game bets jumps me to the top of the page.", "/picks?category=prop", UA_IPHONE, 1),
    fb("marcus_r", "idea", "Would love to see the closing line next to the price I took on My bets.", "/my-bets", UA_MAC, 3),
    fb("jkim_picks", "bug", "The builder let me add two legs from one game and only complained when I saved.", "/picks/new", UA_IPHONE, 9, true),
    fb("priya_n", "idea", "A units-won chart by month on Stats, please.", "/stats", UA_MAC, 5),
    fb("samalv", "other", "Just wanted to say the stats page is my favourite thing here.", "/stats", UA_IPHONE, 11, true),
    fb("lexi_g", "idea", "Let me filter Community to parlays people I follow have shared.", "/community", UA_MAC, 2),
  ]);

  /* ----------------------------------------------------- presence, audit */

  const dayRows: (typeof t.userActiveDays.$inferInsert)[] = [];
  for (const u of people) {
    const set = activeDays.get(u.id) ?? new Set<string>();
    for (let i = 0; i < 30; i++) {
      const d = addDays(today, -i);
      if (d >= slateDateString(u.createdAt) && chance(u.level * 0.5)) set.add(d);
    }
    if (u.suspended) for (const d of [...set]) if (d > slateDateString(suspendedAt)) set.delete(d);
    for (const d of set) if (d <= today) dayRows.push({ day: d, userId: u.id });
  }
  for (let i = 0; i < 30; i++) dayRows.push({ day: addDays(today, -i), userId: adminId });
  await insertChunks(t.userActiveDays, dayRows);
  await insertChunks(t.auditLog, audit.sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime()));

  /* ------------------------------------------------------------- summary */

  const settled = picks.filter((p) => p.status !== "pending");
  const won = settled.filter((p) => p.status === "won").length;
  const lost = settled.filter((p) => p.status === "lost").length;
  console.log(`[seed:demo] done: demo data for ${addDays(today, -13)} to ${addDays(today, 6)} (today is ${today}).`);
  console.log(`  ${people.length} testers (+ the admin), ${games.length} games, ${games.reduce((n, g) => n + g.lines.length, 0)} lines, ${selections.size} selections`);
  console.log(`  ${picks.length} picks (${won}-${lost} graded, ${picks.length - settled.length} open), ${parlays.filter((p) => !p.ownerId).length} Oobee parlays, ${parlays.filter((p) => p.ownerId).length} community parlays`);
  console.log(`  ${pickFollows.length} pick follows, ${parlayFollows.length} parlay follows, ${posts.length} posts, ${likes.length} likes, ${notes.size} notifications`);
  console.log(`  ${waitRows.length} on the waitlist, ${invitations.length} invites, 4 reports, 6 feedback, ${audit.length} audit entries`);
  console.log("");
  console.log(`  Testers sign in as e.g. ${people[0].email}, ${password ? "with SEED_PASSWORD" : "with the admin's password"}.`);
  console.log("  Run the dev server with ODDS_API_KEY= RESEND_API_KEY= while the demo is loaded (see the top of this file).");
  await client.end();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function insertChunks(table: any, rows: any[], size = 400) {
  for (let i = 0; i < rows.length; i += size) await db.insert(table).values(rows.slice(i, i + size));
}

main().catch(async (err) => {
  console.error("[seed:demo] failed:", err);
  await client.end();
  process.exit(1);
});
