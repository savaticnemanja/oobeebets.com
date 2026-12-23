"use client";

import * as React from "react";
import { Check, Loader2, TriangleAlert, X } from "lucide-react";
import { PlayerCalls } from "@/components/admin/sheet-calls";
import { BOOK_SHORT, Stake } from "@/components/admin/sheet-frame";
import { SettleBet } from "@/components/admin/sheet-settle";
import { RESULT, chanceAt, evFor, expectsText, phrase, pointLabel, priceText, resultText, type Bet } from "@/components/admin/sheet-model";
import { Button } from "@/components/ui/button";
import { MAX_UNITS } from "@/lib/board";
import { formatKickoff } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** One bet in full: his case for it, every line on offer, and what he's said about the player before. */
export function Inspector({
  bet: b,
  night,
  units,
  setUnits,
  pending,
  zone,
  onClose,
  onMove,
  onAdd,
}: {
  bet: Bet;
  night: string;
  units: number;
  setUnits: (n: number) => void;
  pending: boolean;
  zone: string | undefined;
  onClose: () => void;
  onMove: (lineId: string) => void;
  onAdd: (extra: { confidence: number | null; evPct: number | null; reasoning: string | null }) => void;
}) {
  const [note, setNote] = React.useState("");
  const [conf, setConf] = React.useState<string | null>(null);
  const [ev, setEv] = React.useState<string | null>(null);
  const { row } = b;
  const confidence = conf ?? (b.model === null ? "" : String(Math.round(b.model)));
  const value = ev ?? (evFor(b)?.toString() ?? "");
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  const says = expectsText({ expects: b.expects, row });

  return (
    <div className="text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-tight tracking-tight text-fg">{b.name}</h2>
          <p className="mt-0.5 text-fg-muted">{phrase(b)}</p>
          <p className="mt-0.5 text-xs text-fg-subtle">
            {b.game}
            {row.startsAt && `, ${formatKickoff(row.startsAt, { timeZone: zone })}`}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-3 hover:text-fg">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {(says || row.strength !== null) && (
        <dl className="mt-4 flex gap-6 border-t border-border pt-3">
          {row.point !== null && says && (
            <div>
              <dt className="text-xs text-fg-subtle">His line</dt>
              <dd className="num text-lg font-semibold text-fg">{pointLabel(row, row.point)}</dd>
            </div>
          )}
          {says && (
            <div>
              <dt className="text-xs text-fg-subtle">He says</dt>
              <dd className="num text-lg font-semibold text-fg">{says}</dd>
            </div>
          )}
          {row.strength !== null && (
            <div>
              <dt className="text-xs text-fg-subtle">Strength</dt>
              <dd className="num text-lg font-semibold text-fg">{row.strength}</dd>
            </div>
          )}
        </dl>
      )}
      <p className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
        {row.strength !== null && <>A bigger call than {row.strength}% of his on {row.market.toLowerCase()}. </>}
        {ordinal(row.rank)} of {row.of} {row.category === "prop" ? "props" : "game bets"} on this sheet.
        {row.change?.kind === "new" && " New when he posted it again."}
        {row.change?.kind === "flipped" && <span className="text-pending"> He had the other side ({row.change.from.toLowerCase()}) before he posted it again.</span>}
        {row.change?.kind === "line" && ` The line was ${pointLabel(row, row.change.from)} when he first posted it.`}
        {b.model !== null && b.book !== null && ` He gives it ${Math.round(b.model)}%, the price ${Math.round(b.book)}%.`}
      </p>
      {row.check && (
        <p className="mt-3 flex gap-2 text-xs leading-relaxed text-pending">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {row.check}
        </p>
      )}

      {row.ladder.length > 0 && (
        <div role="radiogroup" aria-label="Line" className="mt-4 border-y border-border py-1">
          {row.ladder.map((r) => {
            const on = r.lineId === b.rung?.lineId;
            const chance = chanceAt(row, r);
            const guess = b.model !== null && r.point !== row.point && row.probAt?.[String(r.point)] === undefined;
            return (
              <button
                key={r.lineId}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onMove(r.lineId)}
                className={cn("grid h-8 w-full grid-cols-[2.75rem_minmax(0,1fr)_2.75rem_3.25rem_2.25rem] items-center gap-2 rounded-md px-2 text-left", on ? "bg-brand text-black" : "text-fg-muted hover:bg-surface-3 hover:text-fg")}
              >
                <span className="num font-semibold">{pointLabel(row, r.point) || "Win"}</span>
                <span className="relative h-1.5">
                  <span className={cn("absolute inset-y-0 left-0 rounded-full", on ? "bg-black/70" : "bg-fg-subtle/50")} style={{ width: `${chance}%` }} />
                </span>
                <span className="num text-right text-xs" title={guess ? "Estimated from the odds: his sheet has no figure at this line" : undefined}>
                  {guess && "~"}
                  {Math.round(chance)}%
                </span>
                <span className="num text-right">{priceText(r.price)}</span>
                <span className="text-xs opacity-75">{r.point === row.point ? "his" : (BOOK_SHORT[r.book] ?? r.book)}</span>
              </button>
            );
          })}
        </div>
      )}

      {row.board ? (
        <p className="mt-4 flex items-center gap-2 text-brand">
          <Check className="size-4 shrink-0" aria-hidden="true" /> On the board: {row.board.selection} {priceText(row.board.price)}
        </p>
      ) : row.result ? (
        <p className={cn("mt-4 font-medium", row.result === "won" ? "text-hit" : row.result === "lost" ? "text-miss" : "text-fg-muted")}>
          {RESULT[row.result]}: {resultText(row)}
          {row.price !== null && <span className="font-normal text-fg-muted"> at {priceText(row.price)}</span>}
        </p>
      ) : b.ready ? (
        <div className="mt-4 space-y-3">
          <Stake value={units} onChange={setUnits} max={MAX_UNITS[row.category]} />
          <div className="flex items-center gap-4 text-xs text-fg-muted">
            {(
              [
                ["Confidence", confidence, setConf],
                ["EV", value, setEv],
              ] as const
            ).map(([label, v, set]) => (
              <label key={label} className="flex items-center gap-2">
                {label}
                <input type="number" value={v} onChange={(e) => set(e.target.value)} placeholder="–" className="num h-7 w-14 border-b border-border-strong bg-transparent text-right text-sm text-fg placeholder:text-fg-subtle" />%
              </label>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={note ? 3 : 1} maxLength={1000} aria-label="Reasoning shown on the card" placeholder="Why this one? Shown on the card" className="block w-full resize-none border-b border-border-strong bg-transparent py-1.5 text-sm text-fg placeholder:text-fg-subtle" />
          <Button className="w-full" disabled={pending || !(units > 0)} onClick={() => onAdd({ confidence: num(confidence), evPct: num(value), reasoning: note.trim() || null })}>
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
            Put on the board, {units}u at {priceText(b.price)}
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-xs text-fg-muted">{!row.marketKey ? "The odds feed doesn't carry this stat, so it can't go on the board." : row.open ? "The books have no price for this yet." : "No result yet."}</p>
      )}

      {/* Once it's started: before then there's nothing to settle. */}
      {!row.open && <SettleBet row={row} />}

      {row.player && (
        <section className="mt-5 border-t border-border pt-3">
          <h3 className="mb-1 text-sm font-semibold text-fg">Earlier calls</h3>
          <PlayerCalls key={`${row.league}|${row.player}`} league={row.league} player={row.player} market={row.market} before={night} />
        </section>
      )}
      <p className="mt-4 text-xs leading-relaxed text-fg-subtle">
        On the sheet: <span className="text-fg-muted">{row.raw}</span>
      </p>
      {b.ready && <p className="mt-3 text-xs text-fg-subtle max-[90rem]:hidden">Up and down for the next bet, left and right to move the line, X to choose several, Enter to add.</p>}
    </div>
  );
}
