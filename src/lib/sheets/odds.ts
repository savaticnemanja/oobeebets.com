/**
 * What moving a sheet's line does to its chances. Pure maths, shared by the
 * table in the browser and scripts/verify.mjs.
 */
import { americanToDecimal } from "@/lib/settlement";

/** One number the books hang for a bet, at its best price. */
export interface Rung {
  lineId: string;
  point: number | null;
  price: number;
  book: string;
}

/** The chance a price implies, 0-100, the book's cut included. */
export function impliedPct(price: number): number {
  return 100 / americanToDecimal(price);
}

const logit = (pct: number) => Math.log(pct / (100 - pct));
const unlogit = (x: number) => 100 / (1 + Math.exp(-x));

/**
 * The model's chance at another number. The sheet only gives it at its own
 * line, so the books' prices supply the shape: however much likelier they make
 * the new number, the model's chance moves by the same amount in log-odds,
 * keeping its disagreement with the market. An estimate, and labelled as one;
 * null when the sheet carries no probability to move.
 */
export function modelPctAt(prob: number | null, sheetPrice: number | null, price: number, exact?: number): number | null {
  // The model's own number at this line beats any estimate of it.
  if (exact !== undefined) return exact;
  if (prob === null || prob <= 0 || prob >= 100) return null;
  if (sheetPrice === null) return null;
  return unlogit(logit(prob) + logit(impliedPct(price)) - logit(impliedPct(sheetPrice)));
}

/** Expected return per unit staked, in percent. */
export function evPct(chancePct: number, price: number): number {
  return chancePct * americanToDecimal(price) - 100;
}

/** The gap to the projection after moving the line: an over gains what the line drops. */
export function gapAt(gap: number | null, outcome: string, from: number | null, to: number | null): number | null {
  if (gap === null || from === null || to === null) return gap;
  const moved = outcome === "Under" ? to - from : outcome === "Over" ? from - to : to - from;
  return Math.round((gap + moved) * 10) / 10;
}

/** The rung at the sheet's number, else the nearest one offered. */
export function startRung(ladder: Rung[], point: number | null): number {
  let best = -1;
  for (let i = 0; i < ladder.length; i++) {
    const d = Math.abs((ladder[i].point ?? 0) - (point ?? 0));
    if (best < 0 || d < Math.abs((ladder[best].point ?? 0) - (point ?? 0))) best = i;
  }
  return best;
}
