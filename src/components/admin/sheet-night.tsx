"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Check, ListFilter, Loader2, TriangleAlert, X } from "lucide-react";
import { Inspector } from "@/components/admin/sheet-inspector";
import { Lean, OddsButton, Stake, useAdd } from "@/components/admin/sheet-frame";
import { EDGE, NUM, RESULT, TEXT, WASH, changeText, chanceAt, expectsText, isNum, isOverUnder, phrase, pointLabel, priceText, rangeTest, resultText, rungFor, sideOf, signed, tally, toAdd, work, type Bet, type NumKey, type SortKey } from "@/components/admin/sheet-model";
import { GameSettle, RangeStats } from "@/components/admin/sheet-settle";
import { ChanceTrack, FloorSlider } from "@/components/admin/sheet-track";
import { useViewerZone } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { MAX_UNITS } from "@/lib/board";
import { formatDateTime, formatKickoff, formatSlateDate, formatSlateWeekday, formatUnits } from "@/lib/i18n/format";
import type { SheetNight as NightData, SheetRow } from "@/lib/sheets/store";
import { abbr } from "@/lib/sheets/teams";
import { cn } from "@/lib/utils";

/**
 * One night of his bets, strongest call first. While its games are still to
 * play, every row draws its lines on one axis of how likely they are, and the
 * slider over that column moves them all to a floor at once; once they're over,
 * the same rows say how he did. Nothing pops up: a bet opens beside the list.
 */

const subscribeWide = (f: () => void) => {
  const q = window.matchMedia("(min-width: 48rem)");
  q.addEventListener("change", f);
  return () => q.removeEventListener("change", f);
};
/** Below this a row can't hold its columns, so it stacks. */
const useWide = () => React.useSyncExternalStore(subscribeWide, () => window.matchMedia("(min-width: 48rem)").matches, () => true);

/** A busy night is several hundred bets; this many are drawn before asking. */
const PAGE = 120;

export function SheetNight({ data, today, feedOn }: { data: NightData; today: string; feedOn: boolean }) {
  const { rows } = data;
  /** Several nights at once, rather than one. */
  const range = data.from !== data.to;
  const playing = rows.some((r) => r.open);
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  // Over several nights the list reads best a game at a time, in order.
  const [sort, setSort] = React.useState<{ key: SortKey; desc: boolean }>(range ? { key: "game", desc: false } : { key: "strength", desc: true });
  const [filters, setFilters] = React.useState<Record<string, string>>({});
  const [kind, setKind] = React.useState<"all" | "game" | "prop">("all");
  const [game, setGame] = React.useState("");
  const [filtering, setFiltering] = React.useState(false);
  const [everything, setEverything] = React.useState(false);
  const [floor, setFloorTo] = React.useState<number | null>(null);
  const [marked, setMarked] = React.useState<Set<string>>(new Set());
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [units, setUnits] = React.useState(1);
  const { pending, add } = useAdd();
  const zone = useViewerZone();
  const wide = useWide();

  // A line moved by hand stays put; the rest follow the floor.
  const bets = React.useMemo(() => rows.map((r) => work(r, chosen[r.id] ?? (floor === null ? undefined : rungFor(r, floor)))), [rows, chosen, floor]);
  const nums = (["line", "expects", "strength", "chance", "price", "ev"] as NumKey[]).filter((k) => (k === "chance" ? playing : k === "line" || k === "price" || bets.some((b) => NUM[k].get(b) !== null)));
  const graded = bets.some((b) => b.row.result);
  function setFloor(to: number | null) {
    setFloorTo(to);
    setChosen({});
  }

  // Which bets, in what order. Left alone while one line is dragged, so the row
  // under the pointer doesn't jump away; the floor, a sort or a filter redo it.
  const order = React.useMemo(() => {
    const has = (hay: string, needle = "") => hay.toLowerCase().includes(needle.trim().toLowerCase());
    const list = bets.filter(
      (b) =>
        (kind === "all" || b.row.category === kind) &&
        (!game || (game.length === 3 && (game === "NBA" || game === "NFL") ? b.row.league === game : b.row.sheetId === game)) &&
        has(`${b.name} ${b.row.away} ${b.row.home}`, filters.name) &&
        (!filters.market || b.row.market === filters.market) &&
        has(sideOf(b.row), filters.side) &&
        nums.every((k) => {
          const test = filters[k] ? rangeTest(filters[k]) : null;
          const v = NUM[k].get(b);
          return !test || (v !== null && test(v));
        }),
    );
    const dir = sort.desc ? -1 : 1;
    const { key } = sort;
    // Ties, and bets without the number, fall back to his own order.
    const his = (a: Bet, b: Bet) => a.row.rank - b.row.rank;
    list.sort((a, b) => {
      const x = isNum(key) ? NUM[key].get(a) : TEXT[key](a);
      const y = isNum(key) ? NUM[key].get(b) : TEXT[key](b);
      if (x === null || y === null) return x === y ? his(a, b) : x === null ? 1 : -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir || his(a, b);
    });
    return list.map((b) => b.row.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above: not on `bets`
  }, [rows, floor, filters, kind, game, sort]);
  const byId = new Map(bets.map((b) => [b.row.id, b]));
  const listed = order.flatMap((id) => byId.get(id) ?? []);
  const shown = everything ? listed : listed.slice(0, PAGE);

  const taking = bets.filter((b) => marked.has(b.row.id) && b.ready);
  const ready = listed.filter((b) => b.ready);
  const allMarked = ready.length > 0 && ready.every((b) => marked.has(b.row.id));
  const mark = (id: string) =>
    setMarked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const open = byId.get(openId ?? "") ?? null;
  /** The game picked in the chips, whose settle panel shows when no bet is open. */
  const gameBets = game.length > 3 ? bets.filter((b) => b.row.sheetId === game) : [];
  const settleGame = (sheetId: string) => {
    setOpenId(null);
    setGame(sheetId);
  };
  const choose = (b: Bet, lineId: string) => setChosen((c) => ({ ...c, [b.row.id]: lineId }));
  /** Right is likelier, as on the track. */
  const move = (b: Bet, by: number) => {
    const line = [...b.row.ladder].sort((x, y) => chanceAt(b.row, x) - chanceAt(b.row, y));
    const next = line[line.findIndex((r) => r.lineId === b.rung?.lineId) + by];
    if (next) choose(b, next.lineId);
  };

  const onKey = React.useEffectEvent((e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || el.closest("input:not([type=checkbox]), select, textarea, [role=dialog]")) return;
    const at = shown.findIndex((b) => b.row.id === openId);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = shown[Math.max(0, Math.min(shown.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
      if (!next) return;
      e.preventDefault();
      setOpenId(next.row.id);
      requestAnimationFrame(() => {
        const row = document.getElementById(`bet-${next.row.id}`);
        row?.querySelector("button")?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
      });
    } else if (open && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      move(open, e.key === "ArrowLeft" ? -1 : 1);
    } else if (open?.ready && e.key === "Enter" && (el.closest(`#bet-${open.row.id}`) || !el.closest("button, a, summary"))) {
      e.preventDefault();
      if (!pending) add([toAdd(open, units)]);
    } else if (open?.ready && e.key === "x") {
      mark(open.row.id);
    } else if (e.key === "Escape") setOpenId(null);
  });
  React.useEffect(() => {
    const f = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const sortBy = (key: SortKey) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : isNum(key) && key !== "line" }));
  const arrow = (key: SortKey) => sort.key === key && (sort.desc ? <ArrowDown className="size-3" aria-hidden="true" /> : <ArrowUp className="size-3" aria-hidden="true" />);
  const aria = (key: SortKey) => (sort.key === key ? (sort.desc ? "descending" : "ascending") : "none");
  const head = (key: SortKey, label: string, title?: string, right = false) => (
    <th key={key} scope="col" aria-sort={aria(key)} className={cn("h-9 px-2 align-bottom font-medium", right ? "text-right" : "text-left")}>
      <button type="button" title={title} onClick={() => sortBy(key)} className={cn("inline-flex h-7 items-center gap-1 whitespace-nowrap hover:text-fg", sort.key === key && "text-fg")}>
        {label}
        {arrow(key)}
      </button>
    </th>
  );
  const box = (key: string, label: string, right = false) => {
    const number = isNum(key as SortKey);
    const wrong = Boolean(filters[key]) && number && !rangeTest(filters[key]);
    return (
      <input
        value={filters[key] ?? ""}
        onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value }))}
        aria-label={`Filter ${label}`}
        aria-invalid={wrong}
        placeholder={number ? ">" : "Find"}
        title={number ? "Like >60, <5.5 or 4.5..7.5" : undefined}
        className={cn("h-7 w-full min-w-11 rounded-md border bg-black px-2 text-xs text-fg placeholder:text-fg-subtle", right && "num text-right", wrong ? "border-miss" : filters[key] ? "border-brand/60" : "border-border")}
      />
    );
  };
  const cellBox = (key: string, label: string, right = false) => (
    <td key={key} className="px-1 pb-1.5">
      {box(key, label, right)}
    </td>
  );
  const markets = [...new Set(bets.filter((b) => kind === "all" || b.row.category === kind).map((b) => b.row.market))].sort();
  const marketBox = (
    <select aria-label="Filter market" value={filters.market ?? ""} onChange={(e) => setFilters((f) => ({ ...f, market: e.target.value }))} className={cn("h-7 w-full rounded-md border bg-black px-1 text-xs text-fg", filters.market ? "border-brand/60" : "border-border")}>
      <option value="">Any</option>
      {markets.map((m) => (
        <option key={m}>{m}</option>
      ))}
    </select>
  );
  const active = Object.values(filters).some(Boolean) || game !== "";
  const floorHead = (
    <div className="pb-1">
      <span className="flex h-7 items-center justify-between gap-2 whitespace-nowrap">
        <button type="button" title={NUM.chance.title} onClick={() => sortBy("chance")} className={cn("inline-flex items-center gap-1 hover:text-fg", (sort.key === "chance" || floor !== null) && "text-fg")}>
          {floor === null ? (
            "Chance"
          ) : (
            <>
              At least <span className="num font-semibold text-brand">{floor}%</span>
            </>
          )}
          {arrow("chance")}
        </button>
        {floor !== null || Object.keys(chosen).length > 0 ? (
          <button type="button" onClick={() => setFloor(null)} className="text-fg-muted underline underline-offset-2 hover:text-fg">
            His lines
          </button>
        ) : (
          <span>Drag for safer lines</span>
        )}
      </span>
      {/* As far in as each row's figure, so the thumb stands over the line it draws. */}
      <FloorSlider floor={floor} onChange={setFloor} className="mr-11" />
    </div>
  );

  const grouped = sort.key === "game";
  const columns = 3 + nums.length + (playing ? 1 : 0) + (graded ? 1 : 0);

  return (
    <div>
      <RangeStats rows={rows} from={data.from} to={data.to} />
      <Headline data={data} bets={bets} today={today} zone={zone} feedOn={feedOn} />
      <Games rows={rows} zone={zone} range={range} value={game} onPick={(g) => setGame((was) => (was === g ? "" : g))} />

      <div className="mt-4 grid items-start gap-6 min-[90rem]:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label="Bets" className="min-w-0">
          <div className="mb-1 flex items-center gap-3 whitespace-nowrap text-sm sm:gap-4">
            {(["all", "game", "prop"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  setFilters((f) => ({ ...f, market: "" }));
                }}
                className={cn("py-1 transition-colors", kind === k ? "font-medium text-fg" : "text-fg-subtle hover:text-fg")}
              >
                {{ all: "All", game: "Game bets", prop: "Player props" }[k]} <span className="num text-xs text-fg-subtle">{k === "all" ? bets.length : bets.filter((b) => b.row.category === k).length}</span>
              </button>
            ))}
            <button type="button" aria-pressed={filtering} onClick={() => setFiltering(!filtering)} className={cn("inline-flex items-center gap-1.5 text-xs", filtering || active ? "text-brand" : "text-fg-muted hover:text-fg")}>
              <ListFilter className="size-3.5" aria-hidden="true" /> <span className="max-sm:sr-only">Filter columns</span>
            </button>
            {active && (
              <span className="ml-auto flex items-center gap-3 text-xs text-fg-subtle">
                <span className="num max-sm:hidden">{listed.length} listed</span>
                <button
                  type="button"
                  onClick={() => {
                    setFilters({});
                    setGame("");
                  }}
                  className="inline-flex items-center gap-1 text-fg-muted hover:text-fg"
                >
                  <X className="size-3" aria-hidden="true" /> Clear
                </button>
              </span>
            )}
          </div>

          {!wide && filtering && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-border py-3 text-xs text-fg-muted">
              <label className="col-span-2 flex items-center gap-2">
                <span className="w-16 shrink-0">Sort</span>
                <select
                  value={`${sort.key}:${sort.desc}`}
                  onChange={(e) => {
                    const [key, desc] = e.target.value.split(":");
                    setSort({ key: key as SortKey, desc: desc === "true" });
                  }}
                  className="h-7 w-full rounded-md border border-border bg-black px-1 text-xs text-fg"
                >
                  <option value="game:false">By game</option>
                  <option value="name:false">By name</option>
                  <option value="market:false">By market</option>
                  {nums.map((k) => (
                    <option key={k} value={`${k}:true`}>
                      {NUM[k].label}, highest first
                    </option>
                  ))}
                </select>
              </label>
              {[{ key: "name", label: "Bet", node: box("name", "bet or team") }, { key: "market", label: "Market", node: marketBox }, { key: "side", label: "Side", node: box("side", "side") }, ...nums.map((k) => ({ key: k, label: NUM[k].label, node: box(k, NUM[k].label) }))].map((f) => (
                <div key={f.key} className="flex items-center gap-2">
                  <span className="w-16 shrink-0">{f.label}</span>
                  {f.node}
                </div>
              ))}
            </div>
          )}
          {!wide && playing && <div className="sticky top-[calc(3.5rem+1px)] z-20 -mx-4 border-b border-border bg-black px-4 pt-1 text-xs text-fg-subtle sm:-mx-6 sm:px-6">{floorHead}</div>}

          {!wide ? (
            <Stack bets={shown} grouped={grouped} range={range} zone={zone} floor={floor} openId={openId} marked={marked} onMark={mark} onOpen={setOpenId} onMove={choose} onSettle={settleGame} />
          ) : (
            <div className="relative border-b border-border max-[90rem]:overflow-x-auto">
              <table className="w-full min-w-[46rem] text-[0.8125rem] min-[90rem]:min-w-0">
                <thead className="z-20 bg-black text-xs text-fg-subtle shadow-[0_1px_0_var(--color-border)] min-[90rem]:sticky min-[90rem]:top-0">
                  <tr>
                    {playing && (
                      <th scope="col" className="w-7 pb-2.5 pl-2 align-bottom">
                        <input type="checkbox" aria-label="Choose every bet listed" checked={allMarked} disabled={ready.length === 0} onChange={() => setMarked(allMarked ? new Set() : new Set(ready.map((b) => b.row.id)))} className="block size-3.5 accent-brand" />
                      </th>
                    )}
                    {head("name", "Bet")}
                    {head("market", "Market")}
                    {head("side", "Side")}
                    {nums.map((k) =>
                      k === "chance" ? (
                        <th key={k} scope="col" aria-sort={aria(k)} className="w-[16rem] pl-6 pr-1 align-bottom font-medium">
                          {floorHead}
                        </th>
                      ) : (
                        head(k, NUM[k].label, NUM[k].title, k !== "strength")
                      ),
                    )}
                    {graded && head("result", "Result", undefined, true)}
                  </tr>
                  {filtering && (
                    <tr>
                      {playing && <td />}
                      {cellBox("name", "bet or team")}
                      <td className="px-1 pb-1.5">{marketBox}</td>
                      {cellBox("side", "side")}
                      {nums.map((k) => cellBox(k, NUM[k].label, k !== "strength"))}
                      {graded && <td />}
                    </tr>
                  )}
                </thead>
                <tbody>
                  {shown.map((b, i) => (
                    <React.Fragment key={b.row.id}>
                      {grouped && b.row.sheetId !== shown[i - 1]?.row.sheetId && (
                        <tr>
                          <th scope="colgroup" colSpan={columns} className="px-2 pb-1.5 pt-5 text-left font-semibold text-fg">
                            <span className="flex items-center gap-2">
                              <span>
                                {b.row.away} <span className="font-normal text-fg-subtle">at</span> {b.row.home}
                                <span className="ml-2 font-normal text-fg-subtle">{gameWhen(b.row, range, zone)}</span>
                              </span>
                              <GameTally rows={shown.filter((x) => x.row.sheetId === b.row.sheetId).map((x) => x.row)} />
                              <button type="button" onClick={() => settleGame(b.row.sheetId)} className={cn("ml-auto rounded-md px-2 py-0.5 text-xs font-medium", game === b.row.sheetId && !open ? "bg-fg text-black" : "text-fg-muted hover:bg-surface-2 hover:text-fg")}>
                                Settle game
                              </button>
                            </span>
                          </th>
                        </tr>
                      )}
                      <Row
                        bet={b}
                        nums={nums}
                        playing={playing}
                        graded={graded}
                        grouped={grouped}
                        floor={floor}
                        on={b.row.id === openId}
                        marked={marked.has(b.row.id)}
                        onMark={() => mark(b.row.id)}
                        onOpen={() => setOpenId(b.row.id === openId ? null : b.row.id)}
                        onMove={(id) => choose(b, id)}
                      />
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {listed.length === 0 && <p className="py-12 text-center text-sm text-fg-muted">Nothing matches. Loosen a filter.</p>}
          {listed.length > shown.length && (
            <button type="button" onClick={() => setEverything(true)} className="w-full py-4 text-sm text-fg-muted transition-colors hover:text-fg">
              Show the other {listed.length - shown.length}
            </button>
          )}

          {taking.length > 0 && !(open && !wide) && (
            <div className={cn("sticky bottom-4 z-30 mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-surface-3 p-3 pl-4 shadow-[0_12px_32px_rgba(0,0,0,0.7)]", open && "md:max-[90rem]:mr-72")}>
              <p className="mr-auto text-sm font-medium text-fg">
                {taking.length} chosen
                <button type="button" onClick={() => setMarked(new Set())} className="ml-3 text-xs font-normal text-fg-muted underline underline-offset-2 hover:text-fg">
                  Clear
                </button>
              </p>
              <div className="w-60">
                <Stake value={units} onChange={setUnits} label="Units each" max={MAX_UNITS.prop} />
              </div>
              <Button disabled={pending || !(units > 0)} onClick={() => add(taking.map((b) => toAdd(b, units)), () => setMarked(new Set()))}>
                {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
                Put {taking.length} on the board
              </Button>
            </div>
          )}
        </section>

        <aside
          aria-label={open ? "Chosen bet" : gameBets.length ? "Settle game" : "By market"}
          className={cn(
            "min-[90rem]:sticky min-[90rem]:top-6 min-[90rem]:max-h-[calc(100dvh-3rem)] min-[90rem]:overflow-y-auto",
            // With no room beside the list it slides over: from the right on a laptop, from below on a phone.
            (open || gameBets.length > 0) && "max-[90rem]:fixed max-[90rem]:z-40 max-[90rem]:overflow-y-auto max-[90rem]:border-border-strong max-[90rem]:bg-surface-2 max-[90rem]:p-4",
            (open || gameBets.length > 0) && "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[75dvh] max-md:border-t max-md:pb-6",
            (open || gameBets.length > 0) && "md:max-[90rem]:inset-y-0 md:max-[90rem]:right-0 md:max-[90rem]:w-80 md:max-[90rem]:border-l md:max-[90rem]:pt-6",
          )}
        >
          {open ? (
            <Inspector key={open.row.id} bet={open} night={open.row.night} units={units} setUnits={setUnits} pending={pending} zone={zone} onClose={() => setOpenId(null)} onMove={(id) => choose(open, id)} onAdd={(extra) => add([{ ...toAdd(open, units), ...extra }])} />
          ) : gameBets.length > 0 ? (
            <GameSettle key={game} bets={gameBets} onClose={() => setGame("")} />
          ) : (
            <Markets bets={bets} market={filters.market ?? ""} onPick={(m) => setFilters((f) => ({ ...f, market: f.market === m ? "" : m }))} />
          )}
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- above the list */

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function Headline({ data, bets, today, zone, feedOn }: { data: NightData; bets: Bet[]; today: string; zone: string | undefined; feedOn: boolean }) {
  const { night, rows, sheets, from, to } = data;
  const range = from !== to;
  const latest = sheets.filter((s) => s.latest);
  const again = latest.filter((s) => s.version > 1);
  const changed = (kind: string) => rows.filter((r) => r.change?.kind === kind).length;
  const gone = latest.reduce((n, s) => n + s.dropped.length, 0);
  const t = tally(rows);
  const onBoard = bets.filter((b) => b.row.board).length;
  const nfl = latest.filter((s) => s.league === "NFL").length;
  const posted = latest.length ? new Date(Math.max(...latest.map((s) => s.postedAt.getTime()))) : null;
  const upcoming = latest.filter((s) => s.gameId && rows.some((r) => r.sheetId === s.id && r.open));
  const parts = [
    again.length > 0 && `Posted again for ${count(again.length, "game")}: ${[`${changed("new")} new`, changed("flipped") > 0 && `${changed("flipped")} flipped`, changed("line") > 0 && `${changed("line")} at another line`, gone > 0 && `${gone} gone`].filter(Boolean).join(", ")}.`,
    onBoard > 0 && `${count(onBoard, "bet")} on the board.`,
    t.n > 0 ? `He went ${t.won}–${t.lost}, ${formatUnits(t.net)} at a unit each.` : to < today && "No results yet.",
  ].filter(Boolean);
  return (
    <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">
          {range ? (
            <>
              {formatSlateDate(from).replace(/^\w+, /, "")} to {formatSlateDate(to).replace(/^\w+, /, "")}
              <span className="num text-fg-muted">, {count(new Set(rows.map((r) => r.night)).size, "night")}</span>
            </>
          ) : (
            <>
              {formatSlateWeekday(night)}, {formatSlateDate(night).replace(/^\w+, /, "")}
              {night === today && <span className="text-fg-muted">, tonight</span>}
            </>
          )}
        </h2>
        <p className="num mt-0.5 max-w-[75ch] text-sm text-fg-muted">
          {count(rows.length, "bet")} on {count(latest.length, "game")}
          {nfl > 0 && nfl < latest.length && `, ${latest.length - nfl} NBA and ${nfl} NFL`}
          {posted && (range ? `. Last posted ${formatDateTime(posted, { timeZone: zone })}` : `. Posted ${formatDateTime(posted, { timeZone: zone })}`)}. {parts.join(" ")}
        </p>
      </div>
      {feedOn && upcoming.length > 0 && <OddsButton missing={upcoming.filter((s) => !s.oddsLoaded).map((s) => s.gameId!)} all={upcoming.map((s) => s.gameId!)} />}
    </div>
  );
}

/** The night's games as a scoreboard writes them, each one a filter. */
/** More games than this and they're a list to pick from, not chips. */
const CHIPS = 24;

function Games({ rows, zone, range, value, onPick }: { rows: SheetRow[]; zone: string | undefined; range: boolean; value: string; onPick: (g: string) => void }) {
  const games = [...new Map(rows.map((r) => [r.sheetId, r])).values()].sort((a, b) => a.night.localeCompare(b.night) || (a.startsAt?.getTime() ?? 0) - (b.startsAt?.getTime() ?? 0));
  if (games.length < 2) return null;
  const leagues = [...new Set(games.map((g) => g.league))];
  const label = (g: SheetRow) => `${range ? `${formatSlateDate(g.night).replace(/^\w+, /, "")}: ` : ""}${abbr(g.league, g.away)} @ ${abbr(g.league, g.home)}`;
  const chip = (key: string, label: React.ReactNode, n: number, title?: string) => (
    <button key={key} type="button" aria-pressed={value === key} title={title} onClick={() => onPick(key)} className={cn("num flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors", value === key ? "bg-fg font-semibold text-black" : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg")}>
      {label}
      <span className={value === key ? "font-normal" : "text-fg-subtle"}>{n}</span>
    </button>
  );
  const many = games.length > CHIPS;
  return (
    <div role="group" aria-label="Game" className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
      {leagues.length > 1 && leagues.map((l) => chip(l, `All ${l}`, rows.filter((r) => r.league === l).length))}
      {many ? (
        <select aria-label={`One of ${games.length} games`} value={value.length > 3 ? value : ""} onChange={(e) => onPick(e.target.value || value)} className={cn("num h-7 max-w-full rounded-md border bg-black px-2 text-xs text-fg", value.length > 3 ? "border-brand/60" : "border-border")}>
          <option value="">Any of {games.length} games</option>
          {games.map((g) => (
            <option key={g.sheetId} value={g.sheetId}>
              {label(g)} ({rows.filter((r) => r.sheetId === g.sheetId).length})
            </option>
          ))}
        </select>
      ) : (
        games.map((g) => chip(g.sheetId, label(g), rows.filter((r) => r.sheetId === g.sheetId).length, `${g.away} at ${g.home}${g.startsAt ? `, ${formatKickoff(g.startsAt, { timeZone: zone })}` : ""}`))
      )}
    </div>
  );
}

/* --------------------------------------------------------------------- rows */

/** When a game is: its start, and over a range its date too. */
function gameWhen(row: SheetRow, range: boolean, zone: string | undefined): string {
  const date = formatSlateDate(row.night).replace(/^\w+, /, "");
  if (!row.startsAt) return range ? date : "";
  return range ? `${date}, ${formatKickoff(row.startsAt, { timeZone: zone }).replace(/^\w+,? /, "")}` : formatKickoff(row.startsAt, { timeZone: zone });
}

/** A game's settled bets as W–L in the result colours, beside its name. */
function GameTally({ rows }: { rows: SheetRow[] }) {
  const t = tally(rows);
  const open = rows.filter((r) => !r.result && !r.open).length;
  if (t.n === 0 && open === 0) return null;
  return (
    <span className="num text-xs font-normal">
      {t.n > 0 && (
        <>
          <span className="text-hit">{t.won}</span>
          <span className="text-fg-subtle">–</span>
          <span className="text-miss">{t.lost}</span>
        </>
      )}
      {open > 0 && <span className="text-pending">{t.n > 0 ? ", " : ""}{open} to settle</span>}
    </span>
  );
}

const TONE: Record<string, string> = { won: "text-hit", lost: "text-miss" };

/** What a row says beside its name: done already, a warning, or changed since he first posted it. */
function Tags({ bet: b }: { bet: Bet }) {
  const { row } = b;
  return (
    <>
      {row.board && <Check className="size-3.5 shrink-0 text-brand" aria-label={`On the board: ${row.board.selection}`} />}
      {row.check && <TriangleAlert className="size-3.5 shrink-0 text-pending" aria-label={row.check} />}
      {row.change && <span className={cn("shrink-0 text-xs font-normal", row.change.kind === "flipped" ? "text-pending" : "text-fg-subtle")}>{changeText(row.change, row)}</span>}
    </>
  );
}

function StrengthBar({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="h-1 w-9 overflow-hidden rounded-full bg-surface-3">
        <span className={cn("block h-full rounded-full", value >= 90 ? "bg-fg" : "bg-fg-subtle")} style={{ width: `${value}%` }} />
      </span>
      <span className={cn("num w-6 text-right", value >= 90 && "font-semibold text-fg")}>{value}</span>
    </span>
  );
}

/** The track and its figure, or why there isn't one to move. */
function Chance({ bet: b, floor, onMove }: { bet: Bet; floor: number | null; onMove: (lineId: string) => void }) {
  if (b.row.ladder.length === 0) return <span className="text-xs text-fg-subtle">{!b.row.marketKey ? "Not in the odds feed" : b.row.open ? "No price yet" : b.row.gameId ? "Started" : "No game found"}</span>;
  const short = floor !== null && b.chance !== null && b.chance < floor;
  return (
    <span className="flex items-center gap-3">
      <ChanceTrack bet={b} floor={floor} onMove={onMove} className="flex-1" />
      <span className={cn("num w-8 shrink-0 text-right text-[0.8125rem]", short ? "text-pending" : "text-fg")} title={b.model === null ? "What the price implies" : "His chance"}>
        {Math.round(b.chance ?? 0)}%
      </span>
    </span>
  );
}

function Outcome({ row }: { row: SheetRow }) {
  if (!row.result) return <span className="text-fg-subtle">–</span>;
  return (
    <span className={cn("num", TONE[row.result] ?? "text-fg-muted")}>
      <span className="font-medium">{RESULT[row.result]}</span> <span className="text-fg-muted">{resultText(row)}</span>
    </span>
  );
}

function Row({ bet: b, nums, playing, graded, grouped, floor, on, marked, onMark, onOpen, onMove }: { bet: Bet; nums: NumKey[]; playing: boolean; graded: boolean; grouped: boolean; floor: number | null; on: boolean; marked: boolean; onMark: () => void; onOpen: () => void; onMove: (lineId: string) => void }) {
  const { row } = b;
  const cell: Record<NumKey, React.ReactNode> = {
    line: pointLabel(row, row.point),
    expects: <span className="text-fg">{expectsText({ expects: b.expects, row })}</span>,
    strength: <StrengthBar value={row.strength} />,
    chance: <Chance bet={b} floor={floor} onMove={onMove} />,
    price: (
      <span className="text-fg" title={b.rung?.book ?? "On his sheet"}>
        {priceText(b.price)}
      </span>
    ),
    ev: b.ev === null ? "" : <span className={b.ev > 0 ? "text-hit" : "text-miss"}>{signed(Math.round(b.ev))}%</span>,
  };
  return (
    <tr id={`bet-${row.id}`} onClick={onOpen} className={cn("h-10 cursor-pointer scroll-mb-4 scroll-mt-24 border-t border-border/60", on ? "bg-brand/12" : cn(row.result && WASH[row.result], "hover:bg-surface-2"))}>
      {playing && (
        <td className={cn("pl-2", row.result && EDGE[row.result])} onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" aria-label={`Choose ${b.name}, ${phrase(b)}`} checked={marked && b.ready} disabled={!b.ready} onChange={onMark} className="block size-3.5 accent-brand disabled:opacity-25" />
        </td>
      )}
      <td className={cn("px-2", !playing && row.result && EDGE[row.result])}>
        <button type="button" aria-expanded={on} className="flex items-center gap-2 whitespace-nowrap text-left font-medium text-fg">
          {b.name}
          {!grouped && b.name !== b.game && !playing && <span className="text-xs font-normal text-fg-subtle">{b.game}</span>}
          <Tags bet={b} />
        </button>
      </td>
      <td className="whitespace-nowrap px-2 text-fg-muted">{row.market}</td>
      {/* A team bet's side is its name, already said. */}
      <td className="whitespace-nowrap px-2 text-fg-muted">{isOverUnder(row.outcome) ? row.outcome : ""}</td>
      {nums.map((k) => (
        <td key={k} className={cn("num whitespace-nowrap text-fg-muted", k === "chance" ? "pl-6 pr-1" : k === "strength" ? "px-2" : "px-2 text-right")}>
          {cell[k]}
        </td>
      ))}
      {graded && (
        <td className="whitespace-nowrap px-2 text-right">
          <Outcome row={row} />
        </td>
      )}
    </tr>
  );
}

/** The same list on a phone: name and price on one line, the track full width under it. */
function Stack({ bets, grouped, range, zone, floor, openId, marked, onMark, onOpen, onMove, onSettle }: { bets: Bet[]; grouped: boolean; range: boolean; zone: string | undefined; floor: number | null; openId: string | null; marked: Set<string>; onMark: (id: string) => void; onOpen: (id: string) => void; onMove: (b: Bet, lineId: string) => void; onSettle: (sheetId: string) => void }) {
  return (
    <ul className="border-b border-border">
      {bets.map((b, i) => {
        const { row } = b;
        const says = expectsText({ expects: b.expects, row });
        return (
          <li key={row.id}>
            {grouped && row.sheetId !== bets[i - 1]?.row.sheetId && (
              <h3 className="flex items-center gap-2 pb-2 pt-6 text-sm font-semibold text-fg">
                <span>
                  {b.game} <span className="font-normal text-fg-subtle">{gameWhen(row, range, zone)}</span>
                </span>
                <GameTally rows={bets.filter((x) => x.row.sheetId === row.sheetId).map((x) => x.row)} />
                <button type="button" onClick={() => onSettle(row.sheetId)} className="ml-auto rounded-md px-2 py-0.5 text-xs font-medium text-fg-muted hover:bg-surface-2 hover:text-fg">
                  Settle
                </button>
              </h3>
            )}
            <div className={cn("-mx-2 border-t border-border/60 px-2 py-2.5", openId === row.id ? "bg-brand/12" : row.result && WASH[row.result], row.result && EDGE[row.result])}>
              <div className="flex items-start gap-3">
                {row.open && <input type="checkbox" aria-label={`Choose ${b.name}, ${phrase(b)}`} checked={marked.has(row.id) && b.ready} disabled={!b.ready} onChange={() => onMark(row.id)} className="mt-0.5 size-5 accent-brand disabled:opacity-25" />}
                <button type="button" onClick={() => onOpen(row.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-2 text-sm font-medium text-fg">
                    <span className="truncate">{b.name}</span>
                    <Tags bet={b} />
                  </span>
                  <span className="num block truncate text-xs text-fg-muted">
                    {phrase(b)}
                    {says && <span className="text-fg-subtle">, he says {says}</span>}
                    {row.strength !== null && <span className="text-fg-subtle">, strength {row.strength}</span>}
                  </span>
                </button>
                <span className="num text-right text-sm text-fg">
                  {priceText(b.price)}
                  <span className="block text-xs text-fg-subtle">{row.result ? <Outcome row={row} /> : b.rung?.book}</span>
                </span>
              </div>
              {row.open && <Chance bet={b} floor={floor} onMove={(id) => onMove(b, id)} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** With nothing open, the panel is the night by market; each is also its filter. */
function Markets({ bets, market, onPick }: { bets: Bet[]; market: string; onPick: (m: string) => void }) {
  const rows = [...new Set(bets.map((b) => b.row.market))].map((m) => ({ m, list: bets.filter((b) => b.row.market === m) })).sort((a, b) => b.list.length - a.list.length);
  const graded = tally(bets.map((b) => b.row)).n > 0;
  return (
    <div className="text-sm">
      <h2 className="font-semibold text-fg">By market</h2>
      <table className="mt-2 w-full">
        <thead className="text-xs text-fg-subtle">
          <tr className="border-b border-border">
            <th scope="col" className="h-8 text-left font-medium">Market</th>
            <th scope="col" className="text-right font-medium">Bets</th>
            <th scope="col" className="pl-3 text-center font-medium">{graded ? "Went" : "Under, over"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ m, list }) => {
            const t = tally(list.map((b) => b.row));
            return (
              <tr key={m} className="h-8 border-b border-border/60">
                <td>
                  <button type="button" aria-pressed={market === m} onClick={() => onPick(m)} className={cn("whitespace-nowrap hover:text-brand", market === m ? "text-brand" : "text-fg")}>
                    {m}
                  </button>
                </td>
                <td className="num text-right text-fg-muted">{list.length}</td>
                <td className="pl-3 text-right">
                  {graded ? <span className="num text-fg-muted">{t.n ? `${t.won}–${t.lost}` : ""}</span> : <Lean overs={list.filter((b) => b.row.outcome === "Over").length} unders={list.filter((b) => b.row.outcome === "Under").length} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-fg-subtle">Open a bet for his case, every line and his earlier calls. Pick a market to see only that.</p>
    </div>
  );
}
