"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, TriangleAlert } from "lucide-react";
import { PlayerCalls } from "@/components/admin/sheet-calls";
import { Lean, ResultsButton } from "@/components/admin/sheet-frame";
import { formatSlateDate, formatUnits } from "@/lib/i18n/format";
import { MIN_SAMPLE_FOR_RATE } from "@/lib/settlement";
import type { ResultsState } from "@/lib/sheets/results";
import type { PlayerRecord, SheetRecord as RecordData, Tally } from "@/lib/sheets/store";
import { cn } from "@/lib/utils";

/**
 * Every night added up: which way he leans, on what, whether his bigger calls
 * do better than his smaller ones, and whom he keeps coming back to.
 */

export interface RecordScope {
  league?: "NBA" | "NFL";
  days?: number;
  q?: string;
}

const href = (s: RecordScope) => {
  const p = new URLSearchParams({ view: "record" });
  if (s.league) p.set("league", s.league);
  if (s.days) p.set("days", String(s.days));
  if (s.q) p.set("q", s.q);
  return `/admin/sheets?${p}`;
};
const n = (x: number) => x.toLocaleString("en-US");
const rate = (t: Tally) => (t.won + t.lost ? (t.won / (t.won + t.lost)) * 100 : null);
const QUARTERS = ["Smallest quarter", "Second quarter", "Third quarter", "Biggest quarter"];

export function SheetRecord({ data, scope, results }: { data: RecordData; scope: RecordScope; results: ResultsState }) {
  const { total, markets, quarters, players } = data;
  const graded = total.won + total.lost;
  const flagged = markets.find((m) => m.flagged > 0);
  const choice = (label: string, s: RecordScope, on: boolean) => (
    <Link key={label} href={href(s)} scroll={false} aria-current={on ? "true" : undefined} className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", on ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
      {label}
    </Link>
  );
  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{scope.days ? `The last ${scope.days} days` : "Everything so far"}</h2>
          <p className="num mt-0.5 max-w-[75ch] text-sm text-fg-muted">
            {n(total.bets)} bets on {n(total.games)} games{total.first && !scope.days && ` since ${formatSlateDate(total.first).replace(/^\w+, /, "")}`}
            {total.overs + total.unders > 0 && `, ${Math.round((total.unders / (total.overs + total.unders)) * 100)}% of the over-unders on the under`}.{" "}
            {graded > 0 && (
              <>
                He went <span className="text-fg">{`${n(total.won)}–${n(total.lost)}`}</span> ({rate(total)!.toFixed(1)}%), <span className={total.net > 0 ? "text-hit" : "text-miss"}>{formatUnits(total.net)}</span> at a unit each.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <nav aria-label="League" className="flex">
            {choice("Both", { ...scope, league: undefined }, !scope.league)}
            {(["NBA", "NFL"] as const).map((l) => choice(l, { ...scope, league: l }, scope.league === l))}
          </nav>
          <nav aria-label="Period" className="flex">
            {choice("All", { ...scope, days: undefined }, !scope.days)}
            {[30, 14, 7].map((d) => choice(`${d} days`, { ...scope, days: d }, scope.days === d))}
          </nav>
        </div>
      </div>

      {(graded === 0 || results.waiting > 0) && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-surface-2 px-4 py-3 text-sm text-fg-muted">
          <p className="mr-auto max-w-[70ch]">
            {results.configured
              ? graded === 0
                ? "No results on file yet, so this can't say how often he's right. They come from the players' game logs."
                : `${n(graded)} bets have results. The rest need more game logs.`
              : "How often he's right comes from the players' game logs, and the stats feed has no key. Add it and every past night can be graded."}
          </p>
          {results.configured ? (
            results.waiting > 0 && <ResultsButton waiting={results.waiting} />
          ) : (
            <Link href="/admin/data-feeds" className="text-brand underline underline-offset-2">
              Data feeds
            </Link>
          )}
        </div>
      )}

      <div className="mt-8 grid items-start gap-x-10 gap-y-10 min-[90rem]:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="by-market" className="min-w-0">
          <h3 id="by-market" className="text-base font-semibold tracking-tight">By market</h3>
          <div className="relative mt-2 overflow-x-auto">
            <table className="w-full min-w-[38rem] text-sm">
              <thead className="text-xs text-fg-subtle">
                <tr className="border-b border-border">
                  <th scope="col" className="h-9 pr-3 text-left font-medium">Market</th>
                  <th scope="col" className="px-3 text-right font-medium">Bets</th>
                  <th scope="col" className="w-52 px-3 text-center font-medium">Under, over</th>
                  <th scope="col" className="px-3 text-right font-medium" title="The middle gap between his number and the line, as a share of the line">Usual gap</th>
                  <th scope="col" className="px-3 text-right font-medium" title="The average chance his prices imply: what he has to beat">Price says</th>
                  {graded > 0 && (
                    <>
                      <th scope="col" className="px-3 text-right font-medium">Went</th>
                      <th scope="col" className="px-3 text-right font-medium">Right</th>
                      <th scope="col" className="pl-3 text-right font-medium">Units</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {markets.map((m) => (
                  <tr key={m.market} className="h-10 border-b border-border/60">
                    <td className="whitespace-nowrap pr-3 font-medium text-fg">
                      <span className="flex items-center gap-1.5">
                        {m.market}
                        {m.flagged > 0 && <TriangleAlert className="size-3.5 text-pending" aria-label="Some of these carry a warning, explained below" />}
                      </span>
                    </td>
                    <td className="num px-3 text-right text-fg-muted">{n(m.bets)}</td>
                    <td className="px-3">
                      <Lean overs={m.overs} unders={m.unders} />
                    </td>
                    <td className="num px-3 text-right text-fg-muted">{m.gap === null ? "" : `${Math.round(m.gap)}%`}</td>
                    <td className="num px-3 text-right text-fg-muted">{Math.round(m.implied)}%</td>
                    {graded > 0 && <Went t={m} />}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {flagged && (
            <p className="mt-3 flex max-w-[75ch] gap-2 text-xs leading-relaxed text-pending">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {n(flagged.flagged)} spread bets carry a warning. His edge on them grows about two points for every point of spread, which is what a flipped handicap sign would do, and it puts him on the favorite nearly every time. Ask him to check it.
            </p>
          )}
        </section>

        <section aria-labelledby="by-size">
          <h3 id="by-size" className="text-base font-semibold tracking-tight">Do bigger calls do better?</h3>
          {quarters.length === 0 ? (
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">
              Strength ranks each bet against his others on the same market. Once results are in, this shows whether his strongest calls win more often than his weakest, which is what decides if strength is worth sorting by.
            </p>
          ) : (
            <table className="mt-2 w-full text-sm">
              <thead className="sr-only">
                <tr>
                  <th scope="col">Strength</th>
                  <th scope="col">Right</th>
                  <th scope="col">Units</th>
                </tr>
              </thead>
              <tbody>
                {[...quarters].reverse().map((q) => {
                  const r = rate(q) ?? 0;
                  return (
                    <tr key={q.from} className="border-b border-border/60">
                      <td className="py-2.5 pr-3">
                        <span className="flex justify-between text-fg">
                          {QUARTERS[q.from / 25]}
                          <span className="num text-fg-muted">
                            {n(q.won)}–{n(q.lost)}
                          </span>
                        </span>
                        <span aria-hidden="true" className="relative mt-1.5 block h-1.5 rounded-full bg-surface-3">
                          <span className="absolute inset-y-0 left-0 rounded-full bg-fg-muted" style={{ width: `${r}%` }} />
                          <span className="absolute -inset-y-0.5 left-1/2 w-px bg-fg" />
                        </span>
                      </td>
                      <td className="num w-14 text-right align-top text-fg max-sm:pt-2.5 sm:pt-2.5">{q.won + q.lost < MIN_SAMPLE_FOR_RATE ? "few" : `${r.toFixed(0)}%`}</td>
                      <td className={cn("num w-20 pt-2.5 text-right align-top", q.net > 0 ? "text-hit" : "text-miss")}>{formatUnits(q.net)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <Players players={players} scope={scope} graded={graded > 0} />
    </div>
  );
}

/** W–L, how often, and units; too few to be a rate says so instead of a number that looks like one. */
function Went({ t }: { t: Tally }) {
  const all = t.won + t.lost;
  return (
    <>
      <td className="num whitespace-nowrap px-3 text-right text-fg-muted">{all ? `${n(t.won)}–${n(t.lost)}` : ""}</td>
      <td className="num px-3 text-right text-fg" title={all && all < MIN_SAMPLE_FOR_RATE ? "Too few to be a rate" : undefined}>{all === 0 ? "" : all < MIN_SAMPLE_FOR_RATE ? "few" : `${rate(t)!.toFixed(0)}%`}</td>
      <td className={cn("num whitespace-nowrap pl-3 text-right", t.net > 0 ? "text-hit" : t.net < 0 ? "text-miss" : "text-fg-muted")}>{all ? formatUnits(t.net) : ""}</td>
    </>
  );
}

function Players({ players, scope, graded }: { players: PlayerRecord[]; scope: RecordScope; graded: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <section aria-labelledby="players" className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="players" className="text-base font-semibold tracking-tight">{scope.q ? `Players matching “${scope.q}”` : "Players he calls most"}</h3>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(href({ ...scope, q: String(new FormData(e.currentTarget).get("q") ?? "").trim() || undefined }), { scroll: false });
          }}
          className="relative"
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input key={scope.q ?? ""} type="search" name="q" defaultValue={scope.q} placeholder="Find a player" aria-label="Find a player" className="h-8 w-56 rounded-md border border-border bg-black pl-8 pr-2 text-sm text-fg placeholder:text-fg-subtle" />
        </form>
      </div>
      {players.length === 0 ? (
        <p className="py-10 text-center text-sm text-fg-muted">He hasn&rsquo;t called anyone by that name{scope.days || scope.league ? " in this stretch" : ""}.</p>
      ) : (
        <ul className="mt-2 border-t border-border">
          {players.map((p) => {
            const id = `${p.league}|${p.player}`;
            const on = open === id;
            const r = p.won + p.lost;
            return (
              <li key={id} className="border-b border-border/60">
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : id)} className="grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 text-left text-sm hover:bg-surface-2 md:grid-cols-[1rem_13rem_4rem_minmax(0,1fr)_12rem_7rem]">
                  <ChevronRight className={cn("size-4 text-fg-subtle transition-transform", on && "rotate-90")} aria-hidden="true" />
                  <span className="truncate font-medium text-fg">
                    {p.player} <span className="font-normal text-fg-subtle">{p.league}</span>
                  </span>
                  <span className="num text-right text-fg-muted">{p.bets} bets</span>
                  <span className="truncate text-fg-muted max-md:hidden">
                    Mostly {p.market.toLowerCase()}, {p.calls} times
                  </span>
                  <span className="max-md:hidden">
                    <Lean overs={p.overs} unders={p.calls - p.overs} />
                  </span>
                  <span className="num text-right text-xs text-fg-subtle max-md:hidden">{graded && r > 0 ? `${p.won}–${p.lost}, ${formatUnits(p.net)}` : `last ${formatSlateDate(p.last).replace(/^\w+, /, "")}`}</span>
                </button>
                {on && (
                  <div className="max-w-xl pb-4 pl-7">
                    <PlayerCalls league={p.league} player={p.player} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
