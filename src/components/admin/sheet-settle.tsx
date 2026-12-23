"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { settleSheetGameAction, settleSheetPicksAction } from "@/app/actions/sheets";
import { Kpi, KpiGrid } from "@/components/admin/kit";
import { RESULT, type Bet } from "@/components/admin/sheet-model";
import { Button } from "@/components/ui/button";
import { formatSlateDate, formatUnits } from "@/lib/i18n/format";
import { profitUnits } from "@/lib/settlement";
import type { SheetRow } from "@/lib/sheets/store";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ cards */

type Settled = "won" | "lost" | "push";
const isSettled = (r: SheetRow["result"]): r is Settled => r === "won" || r === "lost" || r === "push";

function sum(rows: SheetRow[]) {
  const done = rows.filter((r) => isSettled(r.result));
  const won = done.filter((r) => r.result === "won").length;
  const lost = done.filter((r) => r.result === "lost").length;
  const push = done.length - won - lost;
  // A unit on each at the price on his sheet; a bet without one counts in the record but not the money.
  const priced = done.filter((r) => r.price !== null);
  const net = priced.reduce((n, r) => n + profitUnits(r.price!, 1, r.result!), 0);
  return { won, lost, push, n: won + lost, net, staked: priced.length, rate: won + lost ? (won / (won + lost)) * 100 : null };
}

const pct = (v: number | null) => (v === null ? "–" : `${v.toFixed(1)}%`);
const tone = (net: number, n: number) => (n === 0 ? "neutral" : net > 0 ? "hit" : net < 0 ? "miss" : "neutral");
/** Fewer settled bets than this and a market's record says nothing. */
const MIN_FOR_BEST = 10;

/** How the days shown went, in tiles: the record, the money, each kind of bet, the best market, and what's left to settle. */
export function RangeStats({ rows, from, to }: { rows: SheetRow[]; from: string; to: string }) {
  const all = sum(rows);
  const games = sum(rows.filter((r) => r.category === "game"));
  const props = sum(rows.filter((r) => r.category === "prop"));
  const markets = [...new Set(rows.map((r) => r.market))]
    .map((m) => ({ m, t: sum(rows.filter((r) => r.market === m)) }))
    .filter((x) => x.t.n >= MIN_FOR_BEST)
    .sort((a, b) => b.t.net - a.t.net);
  const best = markets[0];
  const voided = rows.filter((r) => r.result === "void").length;
  const toPlay = rows.filter((r) => !r.result && r.open).length;
  const unsettled = rows.filter((r) => !r.result && !r.open).length;
  const days = from === to ? formatSlateDate(from) : `${formatSlateDate(from).replace(/^\w+, /, "")} to ${formatSlateDate(to).replace(/^\w+, /, "")}`;
  return (
    <section aria-label={`How ${days} went`} className="mt-4">
      <KpiGrid className="sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Record" value={<span className="num">{all.n ? `${all.won}–${all.lost}` : "–"}</span>} sub={<span className="num">{all.n ? `${pct(all.rate)} won${all.push ? `, ${all.push} push` : ""}` : "Nothing settled"}</span>} />
        <Kpi
          label="Units at 1u each"
          tone={tone(all.net, all.staked)}
          value={<span className="num">{all.staked ? formatUnits(all.net) : "–"}</span>}
          sub={<span className="num">{all.staked ? `ROI ${pct((all.net / all.staked) * 100)} on ${all.staked.toLocaleString("en-US")}` : "No priced results"}</span>}
        />
        <Kpi label="Game bets" tone={tone(games.net, games.staked)} value={<span className="num">{games.n ? `${games.won}–${games.lost}` : "–"}</span>} sub={<span className="num">{games.n ? `${pct(games.rate)}, ${formatUnits(games.net)}` : "None settled"}</span>} />
        <Kpi label="Player props" tone={tone(props.net, props.staked)} value={<span className="num">{props.n ? `${props.won}–${props.lost}` : "–"}</span>} sub={<span className="num">{props.n ? `${pct(props.rate)}, ${formatUnits(props.net)}` : "None settled"}</span>} />
        <Kpi
          label="Best market"
          tone={best ? tone(best.t.net, best.t.staked) : "neutral"}
          value={<span className="block truncate text-xl">{best ? best.m : "–"}</span>}
          sub={<span className="num">{best ? `${best.t.won}–${best.t.lost}, ${formatUnits(best.t.net)}` : `Needs ${MIN_FOR_BEST} settled on one`}</span>}
        />
        <Kpi
          label="Left to settle"
          tone={unsettled > 0 ? "brand" : "neutral"}
          value={<span className="num">{unsettled.toLocaleString("en-US")}</span>}
          sub={<span className="num">{[`${rows.length.toLocaleString("en-US")} bets`, voided > 0 && `${voided} void`, toPlay > 0 && `${toPlay} still to play`].filter(Boolean).join(", ")}</span>}
        />
      </KpiGrid>
    </section>
  );
}

/* --------------------------------------------------------------- settling */

type Outcome = "won" | "lost" | "push" | "void";
const OUTCOMES: Outcome[] = ["won", "lost", "push", "void"];
const COLOUR: Record<Outcome, string> = {
  won: "hover:border-hit/60 hover:text-hit aria-pressed:border-hit aria-pressed:bg-hit/15 aria-pressed:text-hit",
  lost: "hover:border-miss/60 hover:text-miss aria-pressed:border-miss aria-pressed:bg-miss/15 aria-pressed:text-miss",
  push: "hover:border-fg-subtle hover:text-fg aria-pressed:border-fg-muted aria-pressed:bg-surface-3 aria-pressed:text-fg",
  void: "hover:border-fg-subtle hover:text-fg aria-pressed:border-fg-muted aria-pressed:bg-surface-3 aria-pressed:text-fg",
};

function useSettle() {
  const [pending, start] = React.useTransition();
  const run = (action: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>, done?: () => void) =>
    start(async () => {
      const r = await action();
      if (r.ok) {
        toast.success(r.message);
        done?.();
      } else toast.error(r.error);
    });
  return { pending, run };
}

/** Won, lost, push or void for one bet, by hand, and back to unsettled. */
export function SettleBet({ row }: { row: SheetRow }) {
  const { pending, run } = useSettle();
  return (
    <div className="mt-4 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-fg-muted">Settle by hand</h3>
        {row.result && (
          <button type="button" disabled={pending} onClick={() => run(() => settleSheetPicksAction([row.id], null))} className="text-xs text-fg-subtle underline underline-offset-2 hover:text-fg">
            Reopen
          </button>
        )}
      </div>
      <div role="group" aria-label="Result" className="mt-2 grid grid-cols-4 gap-1.5">
        {OUTCOMES.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={row.result === o}
            disabled={pending || row.result === o}
            onClick={() => run(() => settleSheetPicksAction([row.id], o))}
            className={cn("h-8 rounded-md border border-border text-xs font-medium text-fg-muted transition-colors disabled:cursor-default", COLOUR[o])}
          >
            {RESULT[o]}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * One game, settled from this page: its final score grades the spreads, totals
 * and moneylines, and its props can be marked all at once (a player who sat
 * out is void, as at the books).
 */
export function GameSettle({ bets, onClose }: { bets: Bet[]; onClose: () => void }) {
  const { pending, run } = useSettle();
  const row = bets[0].row;
  const [away, setAway] = React.useState("");
  const [home, setHome] = React.useState("");
  const gameBets = bets.filter((b) => b.row.category === "game");
  const props = bets.filter((b) => b.row.category === "prop");
  const openProps = props.filter((b) => !b.row.result);
  const t = sum(bets.map((b) => b.row));
  const whole = (v: string) => /^\d{1,3}$/.test(v.trim());
  const score = "num h-9 w-16 rounded-md border border-border bg-black px-2 text-right text-sm text-fg";

  return (
    <div className="text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-tight tracking-tight text-fg">
            {row.away} <span className="font-normal text-fg-subtle">at</span> {row.home}
          </h2>
          <p className="num mt-0.5 text-xs text-fg-subtle">
            {formatSlateDate(row.night)}, {bets.length} bets{t.n > 0 && `, went ${t.won}–${t.lost}, ${formatUnits(t.net)}`}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-3 hover:text-fg">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <form
        className="mt-4 border-t border-border pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => settleSheetGameAction(row.sheetId, Number(away), Number(home)));
        }}
      >
        <h3 className="text-xs font-medium text-fg-muted">Final score</h3>
        <p className="mt-0.5 text-xs text-fg-subtle">Settles the {gameBets.length} spread, total and moneyline bets on this game{gameBets.some((b) => b.row.result) ? ", again where they already are" : ""}.</p>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
          <label htmlFor="score-away" className="truncate text-fg">{row.away}</label>
          <input id="score-away" inputMode="numeric" value={away} onChange={(e) => setAway(e.target.value)} placeholder="0" className={score} />
          <label htmlFor="score-home" className="truncate text-fg">{row.home}</label>
          <input id="score-home" inputMode="numeric" value={home} onChange={(e) => setHome(e.target.value)} placeholder="0" className={score} />
        </div>
        <Button type="submit" size="sm" className="mt-3 w-full" disabled={pending || gameBets.length === 0 || !whole(away) || !whole(home)}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Settle {gameBets.length} game bet{gameBets.length === 1 ? "" : "s"}
        </Button>
      </form>

      {props.length > 0 && (
        <div className="mt-5 border-t border-border pt-3">
          <h3 className="text-xs font-medium text-fg-muted">Player props</h3>
          <p className="mt-0.5 text-xs text-fg-subtle">
            {openProps.length ? `${openProps.length} of ${props.length} not settled. Mark them all at once, or open a bet to settle it alone.` : `All ${props.length} settled. Open a bet to change one.`}
          </p>
          {openProps.length > 0 && (
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {OUTCOMES.map((o) => (
                <button key={o} type="button" disabled={pending} onClick={() => run(() => settleSheetPicksAction(openProps.map((b) => b.row.id), o))} className={cn("h-8 rounded-md border border-border text-xs font-medium text-fg-muted transition-colors", COLOUR[o])}>
                  All {RESULT[o].toLowerCase()}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-border pt-3">
        <button type="button" disabled={pending || !bets.some((b) => b.row.result)} onClick={() => run(() => settleSheetPicksAction(bets.filter((b) => b.row.result).map((b) => b.row.id), null))} className="text-xs text-fg-subtle underline underline-offset-2 hover:text-fg disabled:no-underline disabled:opacity-40">
          Reopen every bet on this game
        </button>
      </div>
    </div>
  );
}
