"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addSheetPicksAction, fetchSheetResultsAction, loadSheetOddsAction, type SheetAdd } from "@/app/actions/sheets";
import { SheetImport } from "@/components/admin/sheet-import";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSlateDate, formatUnits } from "@/lib/i18n/format";
import type { Night } from "@/lib/sheets/store";
import { addDays } from "@/lib/slate-date";
import { cn } from "@/lib/utils";

/** The title, the two ways in, and every night he has posted as one strip to pick from. */
export function SheetsHeader({ nights, night, from, today, demo }: { nights: Night[]; /** Null on the track record. */ night: string | null; /** The first night shown, before `night` over a range. */ from: string | null; today: string; demo: boolean }) {
  const tab = "rounded-md px-3 py-1.5 text-xs font-medium transition-colors";
  return (
    <header>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="text-xl font-semibold tracking-tight">Kashi&rsquo;s sheets</h1>
        {demo && <Badge variant="pending">Made-up odds</Badge>}
        <div className="ml-auto flex items-center gap-2 max-sm:ml-0 max-sm:w-full">
          <nav aria-label="View" className="flex rounded-lg bg-surface-2 p-0.5 max-sm:mr-auto">
            <Link href="/admin/sheets" aria-current={night ? "page" : undefined} className={cn(tab, night ? "bg-fg text-black" : "text-fg-muted hover:text-fg")}>
              Nights
            </Link>
            <Link href="/admin/sheets?view=record" aria-current={night ? undefined : "page"} className={cn(tab, night ? "text-fg-muted hover:text-fg" : "bg-fg text-black")}>
              Track record
            </Link>
          </nav>
          <SheetImport />
        </div>
      </div>
      {nights.length > 0 && <NightStrip nights={nights} current={night} from={from ?? night} today={today} />}
      {nights.length > 0 && night && <RangePicker key={`${from ?? night}:${night}`} nights={nights} from={from ?? night} to={night} today={today} />}
    </header>
  );
}

/** Six weeks and a bit: what fits across the page with a bar still wide enough to press. */
const SPAN = 45;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * One bar a day, as tall as the night was busy, so a gap or a pile-up in what
 * he sends is seen at a glance. Under a night with results, a tick says whether
 * his lines made money.
 */
function NightStrip({ nights, current, from, today }: { nights: Night[]; current: string | null; from: string | null; today: string }) {
  const router = useRouter();
  const last = [nights[nights.length - 1].night, today].sort().pop()!;
  // Open on the latest stretch, or the one around an older night.
  const [end, setEnd] = React.useState(() => (current && current <= addDays(last, -SPAN) ? addDays(current, Math.floor(SPAN / 2)) : last));
  const box = React.useRef<HTMLDivElement>(null);
  const days = Array.from({ length: SPAN }, (_, i) => addDays(end, i - SPAN + 1));
  const by = new Map(nights.map((n) => [n.night, n]));
  const most = Math.max(...nights.map((n) => n.nba + n.nfl));
  const older = nights[0].night < days[0];
  const newer = last > end;

  // On a phone the strip scrolls; start where the night is.
  React.useEffect(() => {
    const el = box.current;
    const on = el?.querySelector<HTMLElement>("[aria-current]");
    if (el) el.scrollLeft += on ? on.getBoundingClientRect().left - el.getBoundingClientRect().left - el.clientWidth / 2 : el.scrollWidth;
  }, [current, end]);

  const step = (by: number, label: string, Icon: typeof ChevronLeft, show: boolean) =>
    show && (
      <button type="button" aria-label={label} onClick={() => setEnd((e) => [addDays(e, by), last].sort()[0])} className="grid h-9 w-6 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg">
        <Icon className="size-4" aria-hidden="true" />
      </button>
    );

  return (
    <nav aria-label="Night" className="mt-3 flex items-start gap-1">
      {step(-SPAN + 7, "Earlier nights", ChevronLeft, older)}
      <div ref={box} className="relative min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
        <ol className="flex min-w-[56rem]">
          {days.map((d, i) => {
            const n = by.get(d);
            const on = current !== null && from !== null && d >= from && d <= current;
            const day = Number(d.slice(8));
            const bets = n ? n.nba + n.nfl : 0;
            return (
              <li key={d} className="relative flex-1 pb-4">
                {n ? (
                  <Link
                    href={`/admin/sheets?night=${d}`}
                    // Shift-click stretches what's shown out to this night.
                    onClick={(e) => {
                      if (!e.shiftKey || !current) return;
                      e.preventDefault();
                      const ends = [d, from ?? current, current].sort();
                      router.push(`/admin/sheets?from=${ends[0]}&to=${ends[2]}`);
                    }}
                    aria-current={on ? "page" : undefined}
                    aria-label={`${formatSlateDate(d)}, ${bets} bets on ${n.games} games`}
                    title={`${formatSlateDate(d)}: ${bets} bets on ${n.games} games${n.won + n.lost ? `, went ${n.won}–${n.lost}, ${formatUnits(n.net)}` : ""}`}
                    className="group block rounded-md outline-offset-0"
                  >
                    <span className="flex h-9 items-end px-[3px]">
                      <span
                        className={cn("w-full rounded-t-[3px] transition-colors", on ? "bg-brand" : n.open > 0 ? "bg-fg" : "bg-fg-subtle/45 group-hover:bg-fg-muted")}
                        style={{ height: `${Math.max(12, Math.sqrt(bets / most) * 100)}%` }}
                      />
                    </span>
                    <span className={cn("mx-[3px] block h-[3px]", n.won + n.lost === 0 ? "bg-border" : n.net > 0 ? "bg-hit" : n.net < 0 ? "bg-miss" : "bg-fg-subtle")} />
                    <span className={cn("num mt-1 block text-center text-xs", on ? "font-semibold text-brand" : "text-fg-muted group-hover:text-fg")}>{day}</span>
                  </Link>
                ) : (
                  <span className="block pt-9">
                    <span className="mx-[3px] block h-[3px]" />
                    <span className="num mt-1 block text-center text-xs text-fg-subtle/60">{day}</span>
                  </span>
                )}
                {(i === 0 || day === 1) && !(i === 0 && day > 26) && <span className="absolute bottom-0 left-[3px] text-xs text-fg-subtle">{MONTH[Number(d.slice(5, 7)) - 1]}</span>}
              </li>
            );
          })}
        </ol>
      </div>
      {step(SPAN - 7, "Later nights", ChevronRight, newer)}
    </nav>
  );
}

/** Ranges from the last night he posted for (or today, once that's past). */
const PRESETS = [
  { days: 1, label: "Last night" },
  { days: 3, label: "3 days" },
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
] as const;

/**
 * Which nights to show, as two dates or a preset. One night is still a link of
 * its own (?night=), so the strip and the old links keep working.
 */
function RangePicker({ nights, from, to, today }: { nights: Night[]; from: string; to: string; today: string }) {
  const router = useRouter();
  const first = nights[0].night;
  const latest = nights[nights.length - 1].night;
  const end = latest < today ? latest : today;
  const [a, setA] = React.useState(from);
  const [b, setB] = React.useState(to);
  const href = (x: string, y: string) => (x === y ? `/admin/sheets?night=${x}` : `/admin/sheets?from=${x}&to=${y}`);
  const go = (x: string, y: string) => {
    if (!x || !y) return;
    const [lo, hi] = [x, y].sort();
    router.push(href(lo, hi));
  };
  const chip = (key: string, label: string, x: string, y: string) => {
    const on = x === from && y === to;
    return (
      <Link key={key} href={href(x, y)} aria-current={on ? "true" : undefined} className={cn("flex h-7 shrink-0 items-center rounded-md px-2.5 text-xs transition-colors", on ? "bg-fg font-semibold text-black" : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg")}>
        {label}
      </Link>
    );
  };
  const input = "num h-8 rounded-md border border-border bg-black px-2 text-xs text-fg [color-scheme:dark]";
  return (
    <form
      aria-label="Dates"
      className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        go(a, b);
      }}
    >
      <label className="flex items-center gap-1.5 text-xs text-fg-subtle">
        From
        <input type="date" value={a} min={first} max={latest} onChange={(e) => setA(e.target.value)} className={input} />
      </label>
      <label className="flex items-center gap-1.5 text-xs text-fg-subtle">
        to
        <input type="date" value={b} min={first} max={latest} onChange={(e) => setB(e.target.value)} className={input} />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={!a || !b || (a === from && b === to)}>
        Show
      </Button>
      <div role="group" aria-label="Quick ranges" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {PRESETS.map((p) => chip(String(p.days), p.label, [addDays(end, 1 - p.days), first].sort().pop()!, end))}
        {chip("all", "All", [first, addDays(latest, -91)].sort().pop()!, latest)}
      </div>
      {from === to && <span className="text-xs text-fg-subtle max-lg:hidden">Shift-click a night above to make a range.</span>}
    </form>
  );
}

/** Runs an action that answers with a message, and says what it said. */
function useTold() {
  const [pending, start] = React.useTransition();
  const run = (action: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await action();
      if (r.ok) toast.success(r.message);
      else toast.error(r.error);
    });
  return { pending, run };
}

/** Fetches the alternate lines for a night. `missing` games have none yet; with none missing it's a refresh. */
export function OddsButton({ missing, all }: { missing: string[]; all: string[] }) {
  const { pending, run } = useTold();
  const ids = [...new Set(missing.length ? missing : all)].slice(0, 20);
  if (ids.length === 0) return null;
  return (
    <Button size="sm" variant={missing.length ? "default" : "outline"} disabled={pending} title={`Up to ${ids.length * 19} odds credits`} onClick={() => run(() => loadSheetOddsAction(ids))}>
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
      {missing.length ? `Get lines for ${ids.length} game${ids.length === 1 ? "" : "s"}` : "Refresh lines"}
    </Button>
  );
}

export function ResultsButton({ waiting }: { waiting: number }) {
  const { pending, run } = useTold();
  return (
    <Button size="sm" disabled={pending} title="One stats request a player, fifty at a time" onClick={() => run(fetchSheetResultsAction)}>
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
      Get results ({waiting} players)
    </Button>
  );
}

export function useAdd() {
  const [pending, start] = React.useTransition();
  const add = (items: SheetAdd[], done?: () => void) =>
    start(async () => {
      const r = await addSheetPicksAction(items);
      if (r.ok) {
        toast.success(r.message);
        done?.();
      }
      for (const e of r.failed.slice(0, 4)) toast.error(e);
      if (!r.ok && r.failed.length === 0) toast.error(r.error);
    });
  return { pending, add };
}

const STAKES = [0.5, 1, 1.5, 2, 3];

/** Units as one row of the stakes actually used, with room to type another. */
export function Stake({ value, onChange, label = "Units", max }: { value: number; onChange: (n: number) => void; label?: string; max: number }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-lg border border-border-strong">
      {STAKES.map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={value === n}
          onClick={() => onChange(n)}
          className={cn("num h-9 min-w-9 flex-1 border-r border-border text-sm transition-colors", value === n ? "bg-fg font-semibold text-black" : "text-fg-muted hover:bg-surface-3 hover:text-fg")}
        >
          {n}
        </button>
      ))}
      <input
        type="number"
        min={0.1}
        max={max}
        step={0.1}
        aria-label={`${label}, another amount`}
        placeholder="…"
        value={STAKES.includes(value) || Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.value === "" ? 1 : Number(e.target.value))}
        className="num h-9 w-12 bg-transparent text-center text-sm text-fg placeholder:text-fg-subtle"
      />
    </div>
  );
}

/** Which way he goes: unders to the left of the middle, overs to the right, as shares of the whole. */
export function Lean({ overs, unders, className }: { overs: number; unders: number; className?: string }) {
  const all = overs + unders;
  if (all === 0) return null;
  const o = Math.round((overs / all) * 100);
  return (
    <span className={cn("flex items-center gap-2", className)} title={`${unders} under, ${overs} over`}>
      <span className="num w-9 text-right text-xs text-fg-muted">{100 - o}%</span>
      <span aria-hidden="true" className="flex h-1.5 min-w-10 flex-1 gap-px overflow-hidden rounded-full">
        <span className="bg-fg-muted" style={{ width: `${100 - o}%` }} />
        <span className="bg-surface-3" style={{ width: `${o}%` }} />
      </span>
      <span className="num w-9 text-xs text-fg-muted">{o}%</span>
    </span>
  );
}

export const BOOK_SHORT: Record<string, string> = { DraftKings: "DK", FanDuel: "FD", BetMGM: "MGM", Caesars: "CZR" };
