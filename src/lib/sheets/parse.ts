/**
 * Reads the slates Kashi's model posts: one text file per game, a matchup
 * line, then sections of picks. The wording has changed three times, and old
 * files are still worth loading, so all three are read:
 *
 *   A  James Cook (BUF) rushing yards O/U 86.5 -> UNDER P=67% EDGE=+14.6% -110
 *   B  Kirk Cousins passing yards 257.6 vs 236.5 Over -111 EDGE=21.1
 *   C  Corey Kiner rushing yards over 18.5 -109 edge 7.5
 *
 * `edge` does not mean the same thing in each. In A it is percentage points
 * over the price, beside a model probability. In C it reads as the gap between
 * projection and line, in the stat's own units; B carries the projection
 * itself, so the gap is worked out rather than taken from an edge whose unit
 * drifted. `gap` below is that one number, and null wherever it isn't known.
 *
 * A line no rule matches is kept in `unparsed` and shown to the admin, never
 * dropped: that is how a fourth wording gets noticed. The format meant to
 * replace all three, a plain table, is in ./structured. No database, no network,
 * so scripts/verify.mjs checks it directly.
 */
import type { PickCategory } from "@/db/schema";
import type { FeedLeague } from "@/lib/odds/markets";
import { impliedPct } from "./odds";
import { isStructured, parseStructured } from "./structured";
import { resolveTeam } from "./teams";

/** "S" is the structured format; the letters are the text wordings above. */
export type SheetFormat = "A" | "B" | "C" | "S";

export interface ParsedPick {
  category: PickCategory;
  /** The odds feed's market, or null for a stat it doesn't carry (turnovers). */
  marketKey: string | null;
  /** What it's called on the sheet: "rushing yards", "Moneyline". */
  stat: string;
  player: string | null;
  /** The feed's outcome: "Over", "Under" or the team's full name. */
  outcome: string;
  point: number | null;
  price: number | null;
  /** Model probability that this side lands, 0-100. Format A only. */
  prob: number | null;
  /** The model's chance at other lines, 0-100 by line. Structured sheets only. */
  probAt: Record<string, number> | null;
  /** The sheet's own edge figure, exactly as written. */
  edge: number | null;
  projection: number | null;
  /** How far the projection clears the line, in the stat's units; positive is good. */
  gap: number | null;
  section: string | null;
  raw: string;
  /** Something about this line was a judgement call; the admin should read `raw`. */
  check: string | null;
}

export interface ParsedSheet {
  league: FeedLeague;
  away: string;
  home: string;
  /** "7:10 PM ET", as written. The sheets carry no date. */
  startLabel: string | null;
  /** The slate day the game is on. Structured sheets only. */
  gameDate: string | null;
  model: string | null;
  format: SheetFormat;
  picks: ParsedPick[];
  projections: string[];
  script: string[];
  unparsed: string[];
  raw: string;
}

const STAT_MARKET: Record<string, string | null> = {
  "three point field goals made": "player_threes",
  "three point field goals": "player_threes",
  "passing yards": "player_pass_yds",
  "passing tds": "player_pass_tds",
  "passing attempts": null,
  "passing completions": "player_pass_completions",
  "passing interceptions": null,
  "rushing yards": "player_rush_yds",
  "rushing tds": null,
  "rushing attempts": "player_rush_attempts",
  "receiving yards": "player_reception_yds",
  "receiving tds": null,
  receptions: "player_receptions",
  interceptions: null,
  points: "player_points",
  rebounds: "player_rebounds",
  assists: "player_assists",
  steals: "player_steals",
  blocks: "player_blocks",
  turnovers: null,
};

const N = String.raw`[+-]?\d+(?:\.\d+)?`;
const ODDS = String.raw`[+-]?\d{3,}`;
const STATS = Object.keys(STAT_MARKET)
  .sort((a, b) => b.length - a.length)
  .join("|");
const PLAYER = String.raw`(?<name>.+?)(?: \((?<team>[A-Z]{2,4})\))? (?<stat>${STATS})`;

const EDGE = String.raw`(?:EDGE=|edge )(?<edge>${N})`;

type Kind = "prop" | "total" | "spread" | "moneyline" | "margin" | "projection";

/** A model tally some late-November sheets carry, "1358/2324". Internal, so read past. */
const TALLY = String.raw`(?:\d+/\d+ )?`;

/** First match wins, so the specific shapes come before the loose ones. */
const RULES: ReadonlyArray<readonly [Kind, RegExp]> = (
  [
    ["prop", `${PLAYER} O/U (?<line>${N}) -> (?<side>over|under) P=(?<prob>${N})% EDGE=(?<edge>${N})% (?<odds>${ODDS})`],
    ["prop", `${PLAYER} (?<proj>${N}) vs (?<line>${N}) (?<side>over|under) (?<odds>${ODDS}) ${TALLY}EDGE=(?<edge>${N})`],
    ["prop", `${PLAYER} (?<side>over|under) (?<line>${N}) (?<odds>${ODDS}) ${TALLY}${EDGE}`],
    ["total", `Pick: (?<side>over|under) (?<line>${N}) P=(?<prob>${N})% EDGE=(?<edge>${N})% (?<odds>${ODDS})`],
    ["spread", `Pick: (?<name>.+?) (?<line>${N}) -> .+? to cover, P=(?<prob>${N})% EDGE=(?<edge>${N})% (?<odds>${ODDS})`],
    ["moneyline", `Pick: (?<name>.+?) P=(?<prob>${N})% EDGE=(?<edge>${N})% (?<odds>${ODDS})`],
    ["total", `total(?: scored)? (?<proj>${N}) vs (?<line>${N}) (?<side>over|under) (?<odds>${ODDS}) ${TALLY}EDGE=(?<edge>${N})`],
    ["total", `total(?: scored)? (?<side>over|under) (?<line>${N}) (?<odds>${ODDS}) ${TALLY}${EDGE}`],
    // "result" is the moneyline; its two numbers are the model's internals (Kashi, 9 Dec).
    ["moneyline", `(?<name>.+?) result ${N} vs ${N} (?<side>over|under) (?<odds>${ODDS}) ${TALLY}EDGE=(?<edge>${N})`],
    ["margin", `(?<name>.+?) margin (?<proj>${N}) vs (?<line>${N}) (?<side>over|under) (?<odds>${ODDS}) ${TALLY}EDGE=(?<edge>${N})`],
    ["margin", `(?<name>.+?) (?:margin|spread) (?<side>over|under) (?<line>${N}) (?<odds>${ODDS}) ${TALLY}${EDGE}`],
    ["margin", `(?<name>.+?) spread (?<proj>${N}) vs (?<line>${N}) (?<odds>${ODDS}) ${TALLY}EDGE=(?<edge>${N})`],
    // Before the bare moneyline, which would read "Chiefs -3.5 -110" as a team called "Chiefs -3.5".
    ["spread", `(?<name>.+?)(?: spread)? (?<line>[+-]\\d{1,2}(?:\\.\\d+)?) (?<odds>${ODDS}) edge (?<edge>${N})`],
    ["moneyline", `(?<name>.+?) (?:win|moneyline) (?<odds>${ODDS}) ${TALLY}${EDGE}`],
    ["moneyline", `(?<name>.+?) (?<odds>[+-]\\d{3,}) edge (?<edge>${N})`],
    ["projection", `(?:(?<total>total|spread)|(?:spread )?(?<name>.+?)) ${N}`],
  ] as Array<[Kind, string]>
).map(([kind, source]) => [kind, new RegExp(`^${source}$`, "i")] as const);

const MATCHUP = /^(.+?) @ (.+?)(?:\s{2,}(\d{1,2}:\d\d ?[AP]M(?: \w+)?))?$/i;

const num = (s: string | undefined) => (s === undefined ? null : Number(s));
const title = (side: string) => (side.toLowerCase() === "over" ? "Over" : "Under");
const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

function formatOf(text: string): SheetFormat {
  if (text.includes("O/U") || text.includes("STANDARD OVER/UNDER") || /P=\d/.test(text)) return "A";
  return / EDGE=/.test(text) ? "B" : "C";
}

/**
 * How big a call this is, for ranking against his others on the same market in
 * the same format; the kinds never mix (see `strength` in ./store). Where he
 * gives a probability, its edge over the price; else the gap to his projection.
 * On a player's stat the gap is set against how much such a number swings from
 * night to night, which grows with the square root of its size: half a steal
 * is a lot, half a point is nothing, and a line of 0.5 doesn't beat everything
 * just by being small. Game totals and spreads all swing alike, so there it's
 * the points themselves.
 */
export function sizeOf(p: ParsedPick): number | null {
  if (p.prob !== null && p.price !== null) return round2(p.prob - impliedPct(p.price));
  if (p.gap === null || p.point === null) return null;
  if (p.category === "game") return p.gap;
  const said = p.outcome === "Over" ? p.point + p.gap : p.point - p.gap;
  const middle = (p.point + Math.max(0, said)) / 2;
  return middle > 0 ? round2((10 * p.gap) / Math.sqrt(middle)) : null;
}

/** The gap between projection and line on the picked side. */
function gapFor(format: SheetFormat, side: "Over" | "Under", projection: number | null, point: number, edge: number | null): number | null {
  if (projection !== null) return round1(side === "Over" ? projection - point : point - projection);
  // Without a projection on the line the edge is the gap itself: no under on
  // any such sheet claims more than its whole line.
  return format === "A" ? null : edge;
}

function toPick(kind: Kind, g: Record<string, string | undefined>, ctx: { league: FeedLeague; away: string; home: string; format: SheetFormat; section: string | null; raw: string }): ParsedPick | null {
  const { league, away, home, format, section, raw } = ctx;
  const price = num(g.odds);
  const line = num(g.line);
  const projection = num(g.proj);
  const edge = num(g.edge);
  const base = { price, prob: num(g.prob), probAt: null, edge, projection, section, raw, check: null as string | null };

  if (kind === "prop") {
    const stat = g.stat!.toLowerCase();
    const outcome = title(g.side!);
    return {
      ...base,
      category: "prop",
      marketKey: STAT_MARKET[stat] ?? null,
      stat: stat === "three point field goals made" || stat === "three point field goals" ? "3-pointers" : stat,
      player: g.name!.trim(),
      outcome,
      point: line,
      gap: gapFor(format, outcome, projection, line!, edge),
    };
  }
  if (kind === "total") {
    const outcome = title(g.side!);
    return { ...base, category: "game", marketKey: "totals", stat: "Total", player: null, outcome, point: line, gap: gapFor(format, outcome, projection, line!, edge) };
  }

  // Everything else is about a team, which has to be one of the two playing.
  const team = resolveTeam(league, g.name!);
  if (team !== away && team !== home) return null;
  const other = team === away ? home : away;

  if (kind === "moneyline") {
    // "result ... Under" can only mean the other side, but no note says so.
    const under = g.side?.toLowerCase() === "under";
    return {
      ...base, category: "game", marketKey: "h2h", stat: "Moneyline", player: null, outcome: team, point: null, projection: null, gap: null,
      check: under ? "The sheet says Under on this team's result. Check which side it means." : null,
    };
  }
  if (kind === "margin") {
    const over = g.side?.toLowerCase() !== "under";
    const spread = { ...base, category: "game" as const, marketKey: "spreads", stat: "Spread", player: null, outcome: over ? team : other };
    if (projection !== null) {
      // "Celtics spread 16.3 vs 12.5": both numbers are how much that team wins
      // by, his and the market's, so the bet is Celtics -12.5. All 31 of these
      // agree with the moneyline on the same sheet.
      return { ...spread, point: 0 - (over ? line! : 0 - line!), projection: over ? projection : 0 - projection, gap: round1(over ? projection - line! : line! - projection) };
    }
    // "Chiefs margin over -10.5" is the handicap itself, Chiefs -10.5, and
    // under is the other team's side of it; all 92 agree with the moneyline.
    // The edge doesn't: from 10 Dec 2026 it grows two points for each point of
    // spread, which is what margin minus handicap gives where it should be plus.
    // So it's no measure of the bet, and what it says read properly is noted.
    const worth = round1(edge! + 2 * (over ? line! : 0 - line!));
    return {
      ...spread, point: over ? line! : 0 - line!, projection: null, gap: null,
      check: `The edge on his spreads looks counted with the handicap's sign flipped. Read the usual way, ${worth >= 0 ? `this one is worth ${worth} points` : `the other side is better, by ${0 - worth} points`}.`,
    };
  }
  return { ...base, category: "game", marketKey: "spreads", stat: "Spread", player: null, outcome: team, point: line, projection: null, gap: format === "C" ? edge : null };
}

/** NBA or NFL: from the file name or header, else whichever league has both teams, else the stats named. */
function leagueOf(hint: string, away: string, home: string, text: string): FeedLeague | null {
  const named = /\b(NFL|NBA)\b/i.exec(hint)?.[1]?.toUpperCase() as FeedLeague | undefined;
  if (named) return named;
  const fits = (["NFL", "NBA"] as const).filter((l) => resolveTeam(l, away) && resolveTeam(l, home));
  if (fits.length === 1) return fits[0];
  if (/\b(passing|rushing|receiving|receptions)\b/i.test(text)) return "NFL";
  return /\b(rebounds|assists|three point)\b/i.test(text) ? "NBA" : null;
}

/** "oobeebets NBA slate CLE at CHA.txt" → its teams. */
function fromFileName(name: string): { away: string; home: string } | null {
  const m = /\bslate\s+(.+?)\s+at\s+(.+?)(?:\s+txt)?(?:\.txt)?$/i.exec(name.replace(/_/g, " ").trim());
  return m ? { away: m[1], home: m[2] } : null;
}

export interface ParseResult {
  sheets: ParsedSheet[];
  /** Why a block of text gave no sheet, in words for the admin. */
  errors: string[];
  /** When the model ran, if the file says. */
  generatedAt?: Date;
}

/** Every slate in one file or paste: several can be pasted one after another. */
export function parseSheets(text: string, fileName = ""): ParseResult {
  if (isStructured(text)) return parseStructured(text, fileName);
  const blocks: Array<{ header: RegExpExecArray | null; preamble: string[]; lines: string[] }> = [];
  let preamble: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n")) {
    const s = line.trim();
    const m = MATCHUP.exec(s);
    if (m) {
      blocks.push({ header: m, preamble, lines: [] });
      preamble = [];
    } else if (/^OOBEE BETS/i.test(s)) preamble = [s];
    else if (blocks.length) blocks[blocks.length - 1].lines.push(line);
    else if (s) preamble.push(line);
  }
  // No matchup line at all: the file name has to say who's playing.
  if (blocks.length === 0) blocks.push({ header: null, preamble: [], lines: preamble });

  const sheets: ParsedSheet[] = [];
  const errors: string[] = [];
  const named = fromFileName(fileName);
  for (const b of blocks) {
    const body = b.lines.join("\n");
    if (!b.header && !body.trim()) {
      errors.push(`${fileName || "The paste"} is empty.`);
      continue;
    }
    const teams = blocks.length === 1 && named ? named : b.header ? { away: b.header[1], home: b.header[2] } : null;
    if (!teams) {
      errors.push(`${fileName || "The paste"} has no matchup line (like "CLE @ CHA   7:00 PM ET").`);
      continue;
    }
    const league = leagueOf(`${fileName} ${b.preamble.join(" ")}`, teams.away, teams.home, body);
    const away = league && resolveTeam(league, teams.away);
    const home = league && resolveTeam(league, teams.home);
    if (!league || !away || !home) {
      errors.push(`Couldn't tell which NFL or NBA game "${teams.away} @ ${teams.home}" is.`);
      continue;
    }

    const format = formatOf(body);
    const sheet: ParsedSheet = {
      league, away, home, format,
      startLabel: b.header?.[3] ?? null,
      gameDate: null,
      model: null,
      picks: [], projections: [], script: [], unparsed: [],
      raw: [b.header?.[0], body].filter(Boolean).join("\n").trimEnd(),
    };
    let section: string | null = null;
    for (const line of b.lines) {
      const s = line.trim();
      if (!s || s === "(none)" || /^[=\-_*]+$/.test(s)) continue;
      const indented = /^\s/.test(line);
      const found = RULES.map(([kind, re]) => ({ kind, m: re.exec(s) })).find((x) => x.m);
      // "<something> 5" is only a projection when it names a team or the total;
      // otherwise it's a wording we don't know, and has to be seen.
      const of = found?.kind === "projection" ? found.m!.groups! : null;
      const hit = of && !of.total && ![away, home].includes(resolveTeam(league, of.name) ?? "") ? undefined : found;
      // Picks sit indented under a heading; a paste can lose that, so an
      // unindented line only counts as a heading when it isn't a pick.
      if (!indented && (!hit || hit.kind === "projection")) {
        section = s.replace(/:$/, "");
        continue;
      }
      if (section?.toUpperCase() === "GAME SCRIPT") {
        sheet.script.push(s);
        continue;
      }
      if (hit?.kind === "projection") {
        sheet.projections.push(s);
        continue;
      }
      const pick = hit?.m ? toPick(hit.kind, hit.m.groups ?? {}, { league, away, home, format, section, raw: s }) : null;
      if (pick && (pick.price === null || Math.abs(pick.price) >= 100)) sheet.picks.push(pick);
      else sheet.unparsed.push(s);
    }
    sheets.push(sheet);
  }
  return { sheets, errors };
}
