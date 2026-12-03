"use client";

import * as React from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";
import { loadGamePropsAction } from "@/app/actions/odds";
import { LEAGUE_CONFIG, type FeedLeague, type GameOption, type LineOption, type PropGroup, type PropRow } from "@/lib/odds/markets";
import { SPORT_EMOJI } from "@/components/pick-card";
import { formatOdds, formatSlateDate } from "@/lib/i18n/format";
import { addDays, slateDateString } from "@/lib/slate-date";
import { LocalTime } from "@/components/local-time";
import { cn } from "@/lib/utils";

/**
 * The odds feed laid out the way a sportsbook does it, for choosing a bet:
 *
 *   [ Search teams                        ]
 *   Sun, Oct 19 · 11 games
 *   🏈 NFL                                   Sun 1:00 PM
 *                     Spread        Money         Total
 *   Dallas Cowboys    +3.5  -110    +145          O 47.5  -108
 *   Kansas City       -3.5  -110    -170          U 47.5  -112
 *   ▸ Player props
 *
 * Games are grouped by day and filtered as you type — every word has to match
 * a team (or the league), so "chiefs" and "kansas bills" both work. With more
 * than one league on offer, chips above the days narrow it to one. Every
 * price is a button; nothing here can be typed. Each one is the best price on
 * the consensus line (see lib/odds/board.ts), and its book is in the button's
 * label. Used by the admin pick composer and by the community parlay builder,
 * which differ only in what a click does.
 */

export interface PickerProps {
  games: GameOption[];
  /** Which markets to offer: game lines, player props, or both. */
  show: { lines: boolean; props: boolean };
  onPick: (option: LineOption, game: GameOption) => void;
  isSelected: (lineId: string) => boolean;
  /** A whole game can be greyed out (the slip already has a leg from it). */
  isGameBlocked?: (gameId: string) => boolean;
  /**
   * Where the search box sticks: "page" under the phone's top bar as the
   * page scrolls (the parlay builder); "box" at the top of a scrolling box
   * of its own (the admin composer's card).
   */
  stick?: "page" | "box";
}

/** Every word in the query, against the game's teams and league. */
function matches(game: GameOption, terms: string[]): boolean {
  const hay = `${game.awayTeam} ${game.homeTeam} ${game.league}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return formatSlateDate(date);
}

export function LinePicker({ games, show, onPick, isSelected, isGameBlocked, stick = "box" }: PickerProps) {
  const [query, setQuery] = React.useState("");
  const [league, setLeague] = React.useState<string | null>(null);

  if (games.length === 0) {
    return (
      <p className="rounded-2xl border border-border px-4 py-8 text-center text-sm text-fg-muted">
        No games to bet on right now — everything has started, or the books
        haven&apos;t posted lines yet.
      </p>
    );
  }

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // The chips: one per league that has games, in the order the games come.
  const leagues = [...new Set(games.map((g) => g.league))];
  // A chip whose games have all started drops out of the list; fall back to All.
  const only = league && leagues.includes(league) ? league : null;
  const inLeague = only ? games.filter((g) => g.league === only) : games;
  const shown = terms.length ? inLeague.filter((g) => matches(g, terms)) : inLeague;
  // Grouped by betting day (04:00 ET to 04:00 ET), in kick-off order.
  const days = new Map<string, GameOption[]>();
  for (const g of shown) {
    const d = slateDateString(new Date(g.commenceTime));
    days.set(d, [...(days.get(d) ?? []), g]);
  }
  const today = slateDateString();

  return (
    <div>
      <div
        className={cn(
          "sticky z-20 -mx-4 bg-black/80 px-4 py-2 backdrop-blur-xl",
          stick === "page"
            ? // Under the phone's top bar, riding up with it as it slides away (scroll-chrome.tsx).
              "top-[calc(3.5rem+1px+var(--spacing-safe-top)-var(--chrome-hide,0px))] sm:top-0"
            : "top-0 mx-0 bg-surface px-0",
        )}
      >
        <label className="relative block">
          <span className="sr-only">Search games</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search teams"
            autoComplete="off"
            enterKeyHint="search"
            className="h-11 w-full rounded-full border border-border bg-surface-2 pl-10 pr-10 text-[0.9375rem] text-fg placeholder:text-fg-subtle focus:border-brand focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-fg-subtle hover:bg-surface-3 hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </label>
        {leagues.length > 1 && (
          <div role="group" aria-label="League" className="flex gap-2 pt-2">
            {[null, ...leagues].map((l) => {
              const on = l === only;
              return (
                <button
                  key={l ?? "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setLeague(l)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors",
                    on ? "border-fg bg-fg text-black" : "border-border text-fg-muted hover:border-border-strong hover:text-fg",
                  )}
                >
                  {l && (
                    <span aria-hidden="true">{SPORT_EMOJI[LEAGUE_CONFIG[l as FeedLeague]?.sport ?? "football"]}</span>
                  )}
                  {l ?? "All"}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-fg-muted" role="status">
          {terms.length ? <>No games match &ldquo;{query.trim()}&rdquo;.</> : <>No {only} games to bet on right now.</>}
        </p>
      ) : (
        [...days].map(([date, list]) => (
          <section key={date} aria-label={dayLabel(date, today)} className="pt-3">
            <h3 className="px-1 pb-2 text-sm font-semibold text-fg">
              {dayLabel(date, today)}
              <span className="font-normal text-fg-subtle">
                {" "}
                · {list.length} game{list.length === 1 ? "" : "s"}
              </span>
            </h3>
            <div className="space-y-3">
              {list.map((g) => (
                <GameCard
                  key={g.id}
                  game={g}
                  show={show}
                  onPick={onPick}
                  isSelected={isSelected}
                  blocked={isGameBlocked?.(g.id) ?? false}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function GameCard({
  game,
  show,
  onPick,
  isSelected,
  blocked,
}: {
  game: GameOption;
  show: PickerProps["show"];
  onPick: PickerProps["onPick"];
  isSelected: PickerProps["isSelected"];
  blocked: boolean;
}) {
  const [propsOpen, setPropsOpen] = React.useState(false);
  const pick = (o: LineOption) => onPick(o, game);

  return (
    <article
      className={cn("overflow-hidden rounded-2xl border border-border", blocked && "opacity-60")}
      aria-label={`${game.awayTeam} at ${game.homeTeam}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs text-fg-subtle">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-fg-muted">
          <span aria-hidden="true">{SPORT_EMOJI[LEAGUE_CONFIG[game.league as FeedLeague]?.sport ?? "football"]}</span>
          {game.league}
          {/* The teams, beside the league: with game lines hidden (props only)
              nothing else on the card says which game it is. */}
          <span className="truncate font-normal text-fg-subtle">
            · {game.awayTeam} vs {game.homeTeam}
          </span>
        </span>
        <LocalTime at={game.commenceTime} format="kickoff" className="num shrink-0" />
      </div>

      {show.lines && (
        <div className="px-3 py-2">
          <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,3.75rem)] sm:grid-cols-[minmax(0,1fr)_repeat(3,4.5rem)] items-center gap-1.5 text-[0.6875rem] uppercase tracking-wider text-fg-subtle">
            <span />
            <span className="text-center">Spread</span>
            <span className="text-center">Money</span>
            <span className="text-center">Total</span>
          </div>
          {(["away", "home"] as const).map((side) => (
            <div
              key={side}
              className="mt-1.5 grid grid-cols-[minmax(0,1fr)_repeat(3,3.75rem)] sm:grid-cols-[minmax(0,1fr)_repeat(3,4.5rem)] items-center gap-1.5"
            >
              <span className="text-sm font-medium leading-tight text-fg">
                {side === "away" ? game.awayTeam : game.homeTeam}
              </span>
              <PriceButton
                option={game.spread[side]}
                top={game.spread[side]?.point !== null && game.spread[side] ? signed(game.spread[side]!.point!) : ""}
                onPick={pick}
                isSelected={isSelected}
                disabled={blocked}
              />
              <PriceButton option={game.moneyline[side]} top="" onPick={pick} isSelected={isSelected} disabled={blocked} />
              <PriceButton
                option={side === "away" ? game.total.over : game.total.under}
                top={(() => {
                  const o = side === "away" ? game.total.over : game.total.under;
                  return o ? `${side === "away" ? "O" : "U"} ${o.point}` : "";
                })()}
                onPick={pick}
                isSelected={isSelected}
                disabled={blocked}
              />
            </div>
          ))}
        </div>
      )}

      {show.props && (
        <>
          <button
            type="button"
            onClick={() => setPropsOpen((o) => !o)}
            aria-expanded={propsOpen}
            className="flex w-full items-center gap-1.5 border-t border-border px-3 py-2 text-left text-sm text-brand transition-colors hover:bg-surface-2"
          >
            <ChevronDown className={cn("size-4 transition-transform", propsOpen && "rotate-180")} aria-hidden="true" />
            Player props
          </button>
          {propsOpen && (
            <PropsPanel game={game} onPick={pick} isSelected={isSelected} disabled={blocked} />
          )}
        </>
      )}
    </article>
  );
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function PriceButton({
  option,
  top,
  onPick,
  isSelected,
  disabled,
}: {
  option: LineOption | null;
  top: string;
  onPick: (o: LineOption) => void;
  isSelected: (lineId: string) => boolean;
  disabled?: boolean;
}) {
  if (!option) {
    return (
      <span className="grid h-11 place-items-center rounded-xl border border-dashed border-border text-xs text-fg-subtle">
        —
      </span>
    );
  }
  const on = isSelected(option.lineId);
  return (
    <button
      type="button"
      onClick={() => onPick(option)}
      disabled={disabled && !on}
      aria-pressed={on}
      aria-label={`${option.label} ${formatOdds(option.price)} at ${option.bookTitle}`}
      title={`${formatOdds(option.price)} at ${option.bookTitle}`}
      className={cn(
        "flex h-11 flex-col items-center justify-center rounded-xl border text-xs leading-tight transition-colors",
        on
          ? "border-brand bg-brand/15 text-brand"
          : "border-border bg-surface-2 text-fg hover:border-brand/50",
        "disabled:cursor-not-allowed",
      )}
    >
      {top && <span className="num text-fg-muted">{top}</span>}
      <span className="num font-semibold">{formatOdds(option.price)}</span>
    </button>
  );
}

function PropsPanel({
  game,
  onPick,
  isSelected,
  disabled,
}: {
  game: GameOption;
  onPick: (o: LineOption) => void;
  isSelected: (lineId: string) => boolean;
  disabled: boolean;
}) {
  const [groups, setGroups] = React.useState<PropGroup[] | null>(null);
  const [market, setMarket] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    loadGamePropsAction(game.id)
      .then((g) => {
        if (!cancelled) {
          setGroups(g);
          setMarket(g[0]?.marketKey ?? null);
        }
      })
      .catch(() => !cancelled && setGroups([]));
    return () => {
      cancelled = true;
    };
  }, [game.id]);

  if (groups === null) {
    return (
      <p className="flex items-center gap-2 border-t border-border px-3 py-3 text-xs text-fg-subtle">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Loading props…
      </p>
    );
  }
  if (groups.length === 0) {
    return (
      <p className="border-t border-border px-3 py-3 text-xs text-fg-subtle">
        No player props posted for this game yet.
      </p>
    );
  }
  const group = groups.find((g) => g.marketKey === market) ?? groups[0];

  return (
    <div className="border-t border-border px-3 pb-3 pt-2">
      {/* The game, again, beside the props: a long list scrolls the card's header away. */}
      <p className="truncate pb-2 text-xs text-fg-subtle">
        <span className="font-medium text-fg-muted">
          {game.awayTeam} vs {game.homeTeam}
        </span>{" "}
        · <LocalTime at={game.commenceTime} format="kickoff" className="num" />
      </p>
      <div className="-mx-1 flex gap-1 overflow-x-auto pb-2" role="tablist" aria-label="Prop market">
        {groups.map((g) => (
          <button
            key={g.marketKey}
            type="button"
            role="tab"
            aria-selected={g.marketKey === group.marketKey}
            onClick={() => setMarket(g.marketKey)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
              g.marketKey === group.marketKey
                ? "border-brand/50 bg-brand/10 text-brand"
                : "border-border text-fg-muted hover:text-fg",
            )}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div className="max-h-80 space-y-1.5 overflow-y-auto">
        {group.rows.map((r) => (
          <PropLine key={`${group.marketKey}:${r.player}`} row={r} onPick={onPick} isSelected={isSelected} disabled={disabled} />
        ))}
      </div>
    </div>
  );
}

/**
 * One player's prop. Over/under rows with alternate lines get a wheel between
 * the name and the prices: scroll (or tap ▲/▼) through the yardages and both
 * buttons reprice to the best Over and Under at that number. It opens on the
 * main line, so a row nobody scrolls behaves exactly as before.
 */
function PropLine({
  row,
  onPick,
  isSelected,
  disabled,
}: {
  row: PropRow;
  onPick: (o: LineOption) => void;
  isSelected: (lineId: string) => boolean;
  disabled: boolean;
}) {
  const ladder = row.ladder;
  const mainPoint = row.over?.point ?? row.under?.point ?? null;
  // Open on whichever rung is already in the slip, else on the main line.
  const inSlip = ladder.findIndex(
    (r) => (r.over && isSelected(r.over.lineId)) || (r.under && isSelected(r.under.lineId)),
  );
  const initial = inSlip >= 0 ? inSlip : Math.max(0, ladder.findIndex((r) => r.point === mainPoint));
  const [index, setIndex] = React.useState(initial);

  if (row.yes) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_repeat(2,3.75rem)] sm:grid-cols-[minmax(0,1fr)_repeat(2,4.5rem)] items-center gap-1.5">
        <span className="text-sm leading-tight text-fg">{row.player}</span>
        <PriceButton option={row.yes} top="Yes" onPick={onPick} isSelected={isSelected} disabled={disabled} />
        <span />
      </div>
    );
  }

  const hasWheel = ladder.length > 1;
  const rung = hasWheel ? ladder[Math.min(index, ladder.length - 1)] : null;
  const over = rung ? rung.over : row.over;
  const under = rung ? rung.under : row.under;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_3.25rem_repeat(2,3.75rem)] sm:grid-cols-[minmax(0,1fr)_3.75rem_repeat(2,4.5rem)] items-center gap-1.5">
      <span className="text-sm leading-tight text-fg">{row.player}</span>
      {hasWheel ? (
        <LineWheel
          player={row.player}
          points={ladder.map((r) => r.point)}
          mainPoint={mainPoint}
          index={Math.min(index, ladder.length - 1)}
          onChange={setIndex}
        />
      ) : (
        <span />
      )}
      <PriceButton option={over} top={over ? `O ${over.point}` : ""} onPick={onPick} isSelected={isSelected} disabled={disabled} />
      <PriceButton option={under} top={under ? `U ${under.point}` : ""} onPick={onPick} isSelected={isSelected} disabled={disabled} />
    </div>
  );
}

const RUNG_PX = 44; // h-11

/**
 * A one-number-tall scroll-snap wheel. Scrolling settles on a rung and
 * reports it; ▲/▼ and the arrow keys step one rung. The main line is marked.
 */
function LineWheel({
  player,
  points,
  mainPoint,
  index,
  onChange,
}: {
  player: string;
  points: number[];
  mainPoint: number | null;
  index: number;
  onChange: (i: number) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const settle = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the wheel on `index` when it changes from outside a scroll (mount, ▲/▼, keys).
  React.useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / RUNG_PX) !== index) el.scrollTop = index * RUNG_PX;
  }, [index]);
  React.useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);

  const step = (d: number) => onChange(Math.min(points.length - 1, Math.max(0, index + d)));

  return (
    <div className="relative h-11 rounded-xl border border-border bg-surface-2">
      <div
        ref={ref}
        role="spinbutton"
        tabIndex={0}
        aria-label={`${player} line`}
        aria-valuenow={points[index]}
        aria-valuemin={points[0]}
        aria-valuemax={points[points.length - 1]}
        aria-valuetext={`${points[index]}${points[index] === mainPoint ? " (main line)" : ""}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (settle.current) clearTimeout(settle.current);
          settle.current = setTimeout(() => {
            const i = Math.min(points.length - 1, Math.max(0, Math.round(el.scrollTop / RUNG_PX)));
            if (i !== index) onChange(i);
          }, 80);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") {
            e.preventDefault();
            step(-1);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            step(1);
          }
        }}
        className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-xl [scrollbar-width:none] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand [&::-webkit-scrollbar]:hidden"
      >
        {points.map((p) => (
          <div key={p} className="flex h-11 snap-center flex-col items-center justify-center leading-tight">
            <span className="num text-sm font-semibold text-fg">{p}</span>
            {p === mainPoint && <span className="text-[0.5625rem] uppercase tracking-wider text-fg-subtle">main</span>}
          </div>
        ))}
      </div>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => step(-1)}
        disabled={index === 0}
        className="absolute inset-x-0 top-0 flex h-3 items-start justify-center text-[0.5rem] leading-3 text-fg-subtle hover:text-fg disabled:opacity-0"
      >
        ▲
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => step(1)}
        disabled={index === points.length - 1}
        className="absolute inset-x-0 bottom-0 flex h-3 items-end justify-center text-[0.5rem] leading-3 text-fg-subtle hover:text-fg disabled:opacity-0"
      >
        ▼
      </button>
    </div>
  );
}
