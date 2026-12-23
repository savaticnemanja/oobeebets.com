/**
 * The format Kashi's model should send: one table, one row per bet, for as
 * many games as it likes. The same fields as CSV columns or JSON keys; written
 * up for him in docs/kashi/FORMAT.md, so keep the two in step.
 *
 * It exists because the text slates can't say three things the page needs: the
 * game's date, how likely the model thinks a bet is, and how likely it is at
 * another number. It's checked strictly and as a whole: a wrong value names its
 * row and nothing is loaded, rather than half a night going in quietly wrong.
 * No database, no network, so scripts/verify.mjs checks it directly.
 */
import { z } from "zod";
import type { FeedLeague } from "@/lib/odds/markets";
import { isValidSlateDate } from "@/lib/slate-date";
import type { ParsedPick, ParsedSheet, ParseResult } from "./parse";
import { resolveTeam } from "./teams";

/** What each market is called in the format, and in the odds feed. */
export const SHEET_MARKETS: Record<string, { key: string; stat: string; league?: FeedLeague }> = {
  moneyline: { key: "h2h", stat: "Moneyline" },
  spread: { key: "spreads", stat: "Spread" },
  total: { key: "totals", stat: "Total" },
  points: { key: "player_points", stat: "points", league: "NBA" },
  rebounds: { key: "player_rebounds", stat: "rebounds", league: "NBA" },
  assists: { key: "player_assists", stat: "assists", league: "NBA" },
  threes: { key: "player_threes", stat: "3-pointers", league: "NBA" },
  steals: { key: "player_steals", stat: "steals", league: "NBA" },
  blocks: { key: "player_blocks", stat: "blocks", league: "NBA" },
  points_rebounds_assists: { key: "player_points_rebounds_assists", stat: "pts + reb + ast", league: "NBA" },
  points_rebounds: { key: "player_points_rebounds", stat: "pts + reb", league: "NBA" },
  points_assists: { key: "player_points_assists", stat: "pts + ast", league: "NBA" },
  rebounds_assists: { key: "player_rebounds_assists", stat: "reb + ast", league: "NBA" },
  passing_yards: { key: "player_pass_yds", stat: "passing yards", league: "NFL" },
  passing_tds: { key: "player_pass_tds", stat: "passing tds", league: "NFL" },
  completions: { key: "player_pass_completions", stat: "completions", league: "NFL" },
  rushing_yards: { key: "player_rush_yds", stat: "rushing yards", league: "NFL" },
  carries: { key: "player_rush_attempts", stat: "carries", league: "NFL" },
  receptions: { key: "player_receptions", stat: "receptions", league: "NFL" },
  receiving_yards: { key: "player_reception_yds", stat: "receiving yards", league: "NFL" },
  kicking_points: { key: "player_kicking_points", stat: "kicking points", league: "NFL" },
  anytime_td: { key: "player_anytime_td", stat: "anytime td", league: "NFL" },
};
const GAME_LINES = ["moneyline", "spread", "total"];
export const MAX_BETS = 1500;

const chance = z.number().gt(0, "is a chance between 0 and 1, like 0.61").lt(1, "is a chance between 0 and 1: 0.61, not 61");

/** One bet. Every rule here is one a person can fix from its message alone. */
export const sheetBetSchema = z
  .strictObject({
    date: z.string().refine(isValidSlateDate, "is the game's day in New York, like 2026-12-23").describe("The game's day in New York, YYYY-MM-DD"),
    league: z.enum(["NBA", "NFL"]),
    away: z.string().min(1).describe('Full name, nickname or abbreviation: "New York Knicks", "Knicks", "NYK"'),
    home: z.string().min(1),
    market: z.enum(Object.keys(SHEET_MARKETS) as [string, ...string[]]),
    player: z.string().trim().min(1).max(80).nullish().describe("Props only"),
    side: z.string().min(1).describe('"over" or "under"; the team for a moneyline or spread; "yes" for anytime_td'),
    line: z.number().min(-200).max(1000).multipleOf(0.5, "moves in halves").nullish().describe("Not for a moneyline or anytime_td. A spread is the picked team's own, like -4.5"),
    odds: z
      .number()
      .int("is American odds, a whole number like -115")
      .refine((n) => Math.abs(n) >= 100 && Math.abs(n) <= 20_000, "is American odds, like -115 or +130")
      .describe("American odds the model priced it at"),
    projection: z.number().nullish().describe("What the model expects: the stat, the game's total points, or the picked team's margin (negative if it loses)"),
    probability: chance.nullish().describe("The model's chance this bet wins, 0 to 1"),
    alternates: z.record(z.string().regex(/^[+-]?\d+(\.5|\.0)?$/, "are keyed by line, like 5.5"), chance).nullish().describe('The model\'s chance for the same side at other lines: {"5.5": 0.78, "7.5": 0.44}'),
    note: z.string().max(500).nullish(),
  })
  .superRefine((b, ctx) => {
    const say = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const m = SHEET_MARKETS[b.market];
    if (!m) return;
    const side = b.side.toLowerCase();
    if (m.league && m.league !== b.league) say("market", `"${b.market}" isn't an ${b.league} market`);
    const away = resolveTeam(b.league, b.away);
    const home = resolveTeam(b.league, b.home);
    if (!away) say("away", `"${b.away}" isn't an ${b.league} team`);
    if (!home) say("home", `"${b.home}" isn't an ${b.league} team`);
    if (away && away === home) say("home", "is the same team as away");
    if (GAME_LINES.includes(b.market) ? b.player : !b.player) say("player", b.player ? "is only for props" : "is missing");
    if (b.market === "moneyline" || b.market === "spread") {
      const team = resolveTeam(b.league, b.side);
      if (!team || (team !== away && team !== home)) say("side", `"${b.side}" has to be one of the two teams`);
    } else if (b.market === "anytime_td") {
      if (side !== "yes") say("side", 'is "yes" for anytime_td');
    } else if (side !== "over" && side !== "under") say("side", `is "over" or "under", not "${b.side}"`);
    const lineless = b.market === "moneyline" || b.market === "anytime_td";
    if (lineless && b.line != null) say("line", `is left empty for ${b.market}`);
    if (lineless && b.alternates) say("alternates", `are left empty for ${b.market}`);
    if (!lineless && b.line == null) say("line", "is missing");
    if (!lineless && b.market !== "spread" && b.line != null && b.line < 0) say("line", "can't be below zero");
    // A likelier line has to be the easier one, or the numbers belong to the other side.
    const points = Object.entries(b.alternates ?? {}).map(([l, p]) => [Number(l), p] as const);
    if (b.line != null && b.probability != null) points.push([b.line, b.probability]);
    points.sort((a, c) => a[0] - c[0]);
    const up = side !== "over";
    // Only worth saying once the side and the chances themselves are right.
    const sound = points.every(([, p]) => p > 0 && p < 1) && (b.market === "spread" || side === "over" || side === "under");
    if (sound && points.some(([l, p], i) => i > 0 && l !== points[i - 1][0] && (up ? p < points[i - 1][1] : p > points[i - 1][1]))) {
      say("alternates", up ? `should rise as the line rises for ${b.side}` : "should fall as the line rises for an over");
    }
  });

export type SheetBet = z.input<typeof sheetBetSchema>;

/** Column order for CSV; also every field a row may have. */
export const SHEET_COLUMNS = Object.keys(sheetBetSchema.shape) as (keyof SheetBet)[];

export const sheetPushSchema = z.strictObject({
  model: z.string().max(80).nullish().describe("Which model or run this is, so two can be told apart"),
  generatedAt: z.iso.datetime({ offset: true }).nullish().describe("When the model ran, ISO 8601. The newest one for a game is the one used"),
  bets: z.array(sheetBetSchema).min(1, "There are no bets in it").max(MAX_BETS),
});

/** zod's issues as "Row 14: line is missing", in the order someone would fix them. */
export function explainIssues(issues: readonly z.core.$ZodIssue[], rowName: (i: number) => string): string[] {
  const said = new Map<string, string[]>();
  for (const [where, what] of issues.map((issue): [string, string] => {
    const [list, at, ...field] = issue.path;
    if (list !== "bets" || typeof at !== "number") return [issue.path.join(".") || "The sheet", issue.message];
    if (issue.code === "unrecognized_keys") return [rowName(at), `there's no field called ${issue.keys.map((k) => `"${k}"`).join(", ")}`];
    return [rowName(at), `${field.length ? `${field.map(String).join(" ")} ` : ""}${issue.code === "invalid_type" || issue.code === "invalid_value" ? `isn't right (${issue.message.replace(/^Invalid \w+: /, "")})` : issue.message}`];
  })) {
    said.set(what, [...(said.get(what) ?? []), where]);
  }
  // A misspelt column is one mistake, however many rows have it.
  return [...said].map(([what, where]) => `${where.length > 2 ? `${where[0]} and ${where.length - 1} more` : where.join(" and ")}: ${what}`);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function toPick(b: z.output<typeof sheetBetSchema>): ParsedPick {
  const m = SHEET_MARKETS[b.market];
  const prop = !GAME_LINES.includes(b.market);
  const team = b.market === "moneyline" || b.market === "spread" ? resolveTeam(b.league, b.side)! : null;
  const outcome = team ?? b.side[0].toUpperCase() + b.side.slice(1).toLowerCase();
  const line = b.line ?? null;
  const projection = b.projection ?? null;
  const gap = projection === null || line === null ? null : round2(team ? projection + line : outcome === "Over" ? projection - line : line - projection);
  return {
    category: prop ? "prop" : "game",
    marketKey: m.key,
    stat: m.stat,
    player: b.player ?? null,
    outcome,
    point: line,
    price: b.odds,
    prob: b.probability == null ? null : round2(b.probability * 100),
    probAt: b.alternates ? Object.fromEntries(Object.entries(b.alternates).map(([l, p]) => [String(Number(l)), round2(p * 100)])) : null,
    edge: null,
    projection,
    gap,
    section: null,
    raw: [b.player ?? "", b.market.replace(/_/g, " "), b.side, line, b.odds > 0 ? `+${b.odds}` : b.odds, projection === null ? "" : `projected ${projection}`, b.probability == null ? "" : `${round2(b.probability * 100)}%`, b.note ?? ""]
      .filter((x) => x !== null && x !== "")
      .join(" "),
    check: null,
  };
}

/** Bets already checked, as one sheet per game. */
export function betsToSheets(push: z.output<typeof sheetPushSchema>): ParsedSheet[] {
  const games = new Map<string, ParsedSheet & { rows: z.output<typeof sheetBetSchema>[] }>();
  for (const b of push.bets) {
    const away = resolveTeam(b.league, b.away)!;
    const home = resolveTeam(b.league, b.home)!;
    const key = `${b.date}|${b.league}|${away}|${home}`;
    const s = games.get(key) ?? {
      league: b.league, away, home, gameDate: b.date, model: push.model ?? null, startLabel: null, format: "S" as const,
      picks: [], projections: [], script: [], unparsed: [], raw: "", rows: [],
    };
    s.rows.push(b);
    s.picks.push(toPick(b));
    games.set(key, s);
  }
  return [...games.values()].map(({ rows, ...s }) => ({ ...s, raw: toCsv(rows) }));
}

/* ------------------------------------------------------------------- CSV */

const cell = (v: unknown) => {
  const s = v == null ? "" : typeof v === "object" ? Object.entries(v).map(([k, p]) => `${k}:${p}`).join(" ") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(bets: SheetBet[]): string {
  return [SHEET_COLUMNS.join(","), ...bets.map((b) => SHEET_COLUMNS.map((c) => cell(b[c])).join(","))].join("\n");
}

/** Rows of cells, quotes and all. Tabs too: that's what a copy from a spreadsheet pastes as. */
function cells(text: string): string[][] {
  const sep = text.split("\n", 1)[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') row[row.length - 1] += text[++i];
      else if (c === '"') quoted = false;
      else row[row.length - 1] += c;
    } else if (c === '"' && row[row.length - 1] === "") quoted = true;
    else if (c === sep) row.push("");
    else if (c === "\n") rows.push([""]);
    else row[row.length - 1] += c;
  }
  return rows.map((r) => r.map((x) => x.trim()));
}

const NUMBERS = new Set(["line", "odds", "projection", "probability"]);

function fromCsv(text: string): unknown[] {
  const [head, ...rows] = cells(text);
  const names = head.map((h) => h.toLowerCase());
  return rows.filter((r) => r.some(Boolean)).map((r) =>
    Object.fromEntries(
      names.flatMap((name, i): Array<[string, unknown]> => {
        const v = r[i] ?? "";
        if (v === "" || name === "") return [];
        // Left as text when it isn't a number, so the check can say so.
        if (NUMBERS.has(name)) return [[name, Number.isFinite(Number(v)) ? Number(v) : v]];
        if (name === "alternates") return [[name, Object.fromEntries(v.split(/[\s;]+/).filter(Boolean).map((p) => [p.split(":")[0], Number(p.split(":")[1])]))]];
        if (name === "league") return [[name, v.toUpperCase()]];
        if (name === "market") return [[name, v.toLowerCase().replace(/[\s-]+/g, "_")]];
        return [[name, v]];
      }),
    ),
  );
}

/** Whether a file is this format rather than one of the text slates. */
export function isStructured(text: string): boolean {
  const s = text.trimStart();
  if (/^[[{]/.test(s)) return true;
  const head = s.split("\n", 1)[0].toLowerCase().split(/[,\t]/).map((h) => h.trim().replace(/^"|"$/g, ""));
  return head.includes("market") && head.includes("side");
}

/** Reads a CSV or JSON file. Any bad row stops the whole file, with every problem listed. */
export function parseStructured(text: string, name = ""): ParseResult {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const what = name || "The sheet";
  let body: unknown;
  const json = /^[[{]/.test(src);
  if (json) {
    try {
      body = JSON.parse(src);
    } catch {
      return { sheets: [], errors: [`${what} isn't valid JSON.`] };
    }
    if (Array.isArray(body)) body = { bets: body };
  } else body = { bets: fromCsv(src) };
  const parsed = sheetPushSchema.safeParse(body);
  if (!parsed.success) {
    const all = explainIssues(parsed.error.issues, (i) => (json ? `Bet ${i + 1}` : `Row ${i + 2}`));
    return { sheets: [], errors: [`${what} wasn't loaded: ${all.length} thing${all.length === 1 ? "" : "s"} to fix.`, ...all.slice(0, 20), ...(all.length > 20 ? [`…and ${all.length - 20} more.`] : [])] };
  }
  const generatedAt = parsed.data.generatedAt ? new Date(parsed.data.generatedAt) : undefined;
  return { sheets: betsToSheets(parsed.data), errors: [], generatedAt };
}
