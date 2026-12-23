"use client";

import * as React from "react";
import Link from "next/link";
import { playerCallsAction } from "@/app/actions/sheets";
import { EDGE, RESULT, WASH, expectsText, isOverUnder, pointLabel, resultText, tally } from "@/components/admin/sheet-model";
import { formatSlateDate } from "@/lib/i18n/format";
import type { Call } from "@/lib/sheets/store";
import { cn } from "@/lib/utils";

const seen = new Map<string, Promise<Call[]>>();
function load(league: string, player: string): Promise<Call[]> {
  const key = `${league}|${player}`;
  const had = seen.get(key) ?? playerCallsAction(league, player);
  seen.set(key, had);
  // A failed load shouldn't be the answer for good.
  had.catch(() => seen.delete(key));
  return had;
}

const FIRST = 6;
const TONE: Record<string, string> = { won: "text-hit", lost: "text-miss" };

/**
 * What he has said about a player before: whether tonight's call is a habit or
 * a change of mind, and how those went. The same market first when one is given.
 */
export function PlayerCalls({ league, player, market, before }: { league: string; player: string; market?: string; /** Only nights before this one. */ before?: string }) {
  const [calls, setCalls] = React.useState<Call[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [all, setAll] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    load(league, player).then(
      (c) => live && setCalls(c),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [league, player]);

  if (failed) return <p className="text-xs text-fg-subtle">Couldn&rsquo;t load his earlier calls.</p>;
  if (!calls) return <p className="text-xs text-fg-subtle">Loading his earlier calls…</p>;
  const past = before ? calls.filter((c) => c.night < before) : calls;
  const same = market ? past.filter((c) => c.market === market) : past;
  const list = all ? past : same;
  if (past.length === 0) return <p className="text-xs text-fg-subtle">His first call on {player}.</p>;

  const unders = same.filter((c) => c.outcome === "Under").length;
  const t = tally(same);
  return (
    <div>
      <p className="text-xs text-fg-muted">
        {market && same.length > 0 && (
          <>
            {market}: {unders * 2 > same.length ? `under ${unders}` : `over ${same.length - unders}`} of {same.length} times{t.n > 0 && `, went ${t.won}–${t.lost}`}.
          </>
        )}
        {market && same.length === 0 && `Never on ${market.toLowerCase()} before.`}
      </p>
      {list.length > 0 && (
        <table className="mt-1.5 w-full text-xs">
          <thead className="text-fg-subtle">
            <tr>
              <th scope="col" className="h-7 pl-2 text-left font-medium">Night</th>
              <th scope="col" className="text-left font-medium">Call</th>
              <th scope="col" className="pr-2 text-right font-medium">He said</th>
              <th scope="col" className="text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, all ? undefined : FIRST).map((c, i) => (
              <tr key={i} className={cn("h-7 border-t border-border/60", c.result && WASH[c.result])}>
                <td className={cn("num whitespace-nowrap pl-2 pr-2 text-fg-subtle", c.result && EDGE[c.result])}>
                  <Link href={`/admin/sheets?night=${c.night}`} title={c.opponent} className="hover:text-fg hover:underline">
                    {formatSlateDate(c.night).replace(/^\w+, /, "")}
                  </Link>
                </td>
                <td className="num pr-2 text-fg">
                  {isOverUnder(c.outcome) ? `${c.outcome} ${pointLabel(c, c.point)}` : c.outcome}
                  {(all || !market) && <span className="text-fg-subtle"> {c.market.toLowerCase()}</span>}
                </td>
                <td className="num whitespace-nowrap pr-2 text-right text-fg-muted">{expectsText({ expects: c.expects, row: c })}</td>
                <td className={cn("num whitespace-nowrap text-right", (c.result && TONE[c.result]) || "text-fg-subtle")}>{c.result ? `${RESULT[c.result]} ${resultText(c)}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!all && past.length > Math.min(FIRST, same.length) && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-xs text-fg-muted underline underline-offset-2 hover:text-fg">
          All {past.length} of his calls on {player}
        </button>
      )}
    </div>
  );
}
