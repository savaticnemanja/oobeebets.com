/**
 * What the views of Kashi's sheets share: a bet with the numbers at its chosen
 * line worked out, and how those read, sort and add up.
 */
import type { SheetAdd } from "@/app/actions/sheets";
import { formatOdds } from "@/lib/i18n/format";
import { profitUnits } from "@/lib/settlement";
import { evPct, impliedPct, modelPctAt, startRung, type Rung } from "@/lib/sheets/odds";
import type { Change, SheetRow } from "@/lib/sheets/store";

/** A row with the numbers at its chosen line worked out. */
export interface Bet {
  row: SheetRow;
  rung: Rung | null;
  moved: boolean;
  point: number | null;
  price: number | null;
  /** What he thinks happens: the stat, the total, or how much the picked team wins by. */
  expects: number | null;
  /** What the price implies, the book's cut included. */
  book: number | null;
  model: number | null;
  /** The best estimate that it lands: the model's where there is one, else the price's. */
  chance: number | null;
  ev: number | null;
  name: string;
  game: string;
  /** Whether it can go on the board now. */
  ready: boolean;
}

export type NumKey = "strength" | "line" | "expects" | "chance" | "price" | "ev";
export type SortKey = NumKey | "name" | "game" | "market" | "side" | "result";

export const nick = (team: string) => (team === "Portland Trail Blazers" ? "Trail Blazers" : team.split(" ").pop()!);
export const isOverUnder = (outcome: string) => outcome === "Over" || outcome === "Under";
export const sideOf = (r: { outcome: string }) => (isOverUnder(r.outcome) ? r.outcome : nick(r.outcome));
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
export const RESULT = { won: "Won", lost: "Lost", push: "Push", void: "Void", pending: "Pending" } as const;
/** A settled bet's row: a green or red bar down its left edge and a faint wash, as the board's graded picks have, so a night scans as a column of results. */
export const EDGE: Record<string, string> = { won: "shadow-[inset_3px_0_0_var(--color-hit)]", lost: "shadow-[inset_3px_0_0_var(--color-miss)]" };
export const WASH: Record<string, string> = { won: "bg-hit/[0.07]", lost: "bg-miss/[0.07]" };

/** The model's chance at a rung: its own number where it gave one, else moved along with the odds. */
function modelAt(row: SheetRow, r: { point: number | null; price: number }, atSheet: number | null): number | null {
  if (r.point === row.point && row.prob !== null) return row.prob;
  return modelPctAt(row.prob, atSheet, r.price, r.point === null ? undefined : row.probAt?.[String(r.point)]);
}

/** The chance at any rung, on the same footing as Bet.chance. */
export function chanceAt(row: SheetRow, r: Rung): number {
  const atSheet = row.ladder.find((x) => x.point === row.point)?.price ?? row.price;
  return modelAt(row, r, atSheet) ?? impliedPct(r.price);
}

/**
 * The line for "at least this likely": his own when it already is, since going
 * to a harder one is nobody's idea of safer; else the best-paying that clears
 * it; else the likeliest there is.
 */
export function rungFor(row: SheetRow, floor: number): string | undefined {
  const all = row.ladder.map((r) => ({ r, c: chanceAt(row, r) }));
  if (all.length === 0) return undefined;
  const his = all.find((x) => x.r.point === row.point);
  if (his && his.c >= floor) return his.r.lineId;
  const clear = all.filter((x) => x.c >= floor).sort((a, b) => a.c - b.c)[0];
  return (clear ?? all.reduce((a, b) => (b.c > a.c ? b : a))).r.lineId;
}

export function work(row: SheetRow, chosen: string | undefined): Bet {
  const picked = chosen ? row.ladder.findIndex((r) => r.lineId === chosen) : -1;
  const at = picked >= 0 ? picked : startRung(row.ladder, row.point);
  const rung = at >= 0 ? row.ladder[at] : null;
  const point = rung ? rung.point : row.point;
  const price = rung ? rung.price : row.price;
  // The price at the sheet's own number, from the feed when it still hangs it.
  const atSheet = row.ladder.find((r) => r.point === row.point)?.price ?? row.price;
  const model = price === null ? null : modelAt(row, { point, price }, atSheet);
  const ou = isOverUnder(row.outcome);
  const implied = row.gap !== null && row.point !== null && ou ? Math.round((row.outcome === "Over" ? row.point + row.gap : row.point - row.gap) * 10) / 10 : null;
  return {
    row, rung, point, price, model,
    moved: rung !== null && rung.point !== row.point,
    expects: row.projection ?? implied,
    book: price === null ? null : impliedPct(price),
    chance: model ?? (price === null ? null : impliedPct(price)),
    ev: model === null || price === null ? null : evPct(model, price),
    name: row.player ?? (row.category === "game" && !ou ? row.outcome : `${nick(row.away)} @ ${nick(row.home)}`),
    game: `${nick(row.away)} @ ${nick(row.home)}`,
    ready: row.open && row.marketKey !== null && !row.board && rung !== null,
  };
}

export const NUM: Record<NumKey, { label: string; title: string; get: (b: Bet) => number | null }> = {
  strength: { label: "Strength", title: "How big a call this is next to all his others on the same market, 0 to 100. It says how sure he is, not how often he's right", get: (b) => b.row.strength },
  line: { label: "Line", title: "The number on his sheet", get: (b) => b.row.point },
  expects: { label: "He says", title: "What his model expects: the stat or total, or how much the picked team wins by. A percentage is his chance that the bet wins", get: (b) => b.expects ?? b.row.prob },
  chance: { label: "Chance", title: "How likely it is at the chosen line: his own figure where the sheet has one, else what the price implies", get: (b) => b.chance },
  price: { label: "Odds", title: "Best price now at the chosen line; on a night gone by, the price on his sheet", get: (b) => b.price },
  ev: { label: "EV", title: "Expected return at this price, from his chance", get: (b) => b.ev },
};

const RESULT_ORDER = ["won", "push", "lost"];
export const TEXT: Record<Exclude<SortKey, NumKey>, (b: Bet) => string | number> = {
  name: (b) => b.name,
  game: (b) => `${b.row.startsAt?.getTime() ?? 9e15} ${b.game} ${String(b.row.category === "game" ? 0 : 1)}${String(b.row.rank).padStart(3, "0")}`,
  market: (b) => b.row.market,
  side: (b) => sideOf(b.row),
  result: (b) => (b.row.result ? RESULT_ORDER.indexOf(b.row.result) : 9),
};
export const isNum = (k: SortKey): k is NumKey => k in NUM;

export const pointLabel = (r: { marketKey: string | null }, point: number | null) => (point === null ? "" : r.marketKey === "spreads" ? signed(point) : String(point));
export const priceText = (price: number | null) => (price === null ? "–" : formatOdds(price));

/** What he expects, as short as it goes: "8.6", "by 3.8", "67%". */
export function expectsText(b: { expects: number | null; row: { prob: number | null; marketKey: string | null } }): string {
  if (b.expects !== null) return b.row.marketKey === "spreads" ? (b.expects >= 0 ? `by ${b.expects}` : `lose by ${0 - b.expects}`) : String(b.expects);
  return b.row.prob === null ? "" : `${Math.round(b.row.prob)}%`;
}

const statWord = (market: string) => (market === "3-Pointers" ? "threes" : market.toLowerCase());

/** The bet as a phrase: "Over 6.5 rebounds", "-11.5 spread", "to win". */
export function phrase(b: Bet): string {
  const { row } = b;
  if (row.marketKey === "h2h") return "to win";
  if (row.marketKey === "player_anytime_td") return "to score a touchdown";
  if (row.marketKey === "spreads") return `${pointLabel(row, b.point)} spread`;
  return `${row.outcome} ${b.point ?? ""} ${statWord(row.market)}`;
}

export function changeText(c: Change, row: SheetRow): string {
  if (c.kind === "new") return "New";
  return c.kind === "flipped" ? `Was ${isOverUnder(c.from) ? c.from.toLowerCase() : nick(c.from)}` : `Was ${pointLabel(row, c.from)}`;
}

/** How a finished bet came out: "12 rebounds", "won by 7". */
export function resultText(r: { marketKey: string | null; market: string; resultValue: number | null }): string {
  if (r.resultValue === null) return "";
  if (r.marketKey === "h2h" || r.marketKey === "spreads") return r.resultValue === 0 ? "level" : `${r.resultValue > 0 ? "won" : "lost"} by ${Math.abs(r.resultValue)}`;
  return String(r.resultValue);
}

/** Wins, losses and units at a unit each, at his own line and price: how he did, not the board. */
export function tally(rows: Array<{ result: SheetRow["result"]; price: number | null }>) {
  const done = rows.filter((r) => r.result === "won" || r.result === "lost" || r.result === "push");
  const won = done.filter((r) => r.result === "won").length;
  const lost = done.filter((r) => r.result === "lost").length;
  return { won, lost, n: won + lost, net: done.reduce((n, r) => n + (r.price === null ? 0 : profitUnits(r.price, 1, r.result!)), 0) };
}

export const evFor = (b: Bet) => (b.ev === null ? null : Math.max(-100, Math.min(100, Math.round(b.ev * 10) / 10)));

export function toAdd(b: Bet, units: number): SheetAdd {
  return { sheetPickId: b.row.id, lineId: b.rung!.lineId, expectedPrice: b.rung!.price, units, confidence: b.model === null ? null : Math.round(b.model), evPct: evFor(b) };
}

/** ">60", "<-110", "4.5..7.5" or "60", which means at least 60. Null when it's none of those. */
export function rangeTest(text: string): ((n: number) => boolean) | null {
  const t = text.replace(/\s|%/g, "");
  const between = /^([+-]?[\d.]+)\.\.([+-]?[\d.]+)$/.exec(t);
  if (between) return (n) => n >= Number(between[1]) && n <= Number(between[2]);
  const one = /^([<>]?)([+-]?\d*\.?\d+)$/.exec(t);
  if (!one) return null;
  return one[1] === "<" ? (n) => n < Number(one[2]) : one[1] === ">" ? (n) => n > Number(one[2]) : (n) => n >= Number(one[2]);
}
