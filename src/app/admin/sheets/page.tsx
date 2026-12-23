import type { Metadata } from "next";
import { after } from "next/server";
import { Sheet as SheetIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/auth";
import { UPCOMING_DAYS } from "@/lib/odds/board";
import { ensureUpcomingOdds, getFeedStatus } from "@/lib/odds/sync";
import { gradeSheetsSoon, resultsState } from "@/lib/sheets/results";
import { MAX_RANGE_DAYS, getNights, getSheetNight, getSheetRecord } from "@/lib/sheets/store";
import { addDays, slateDateString } from "@/lib/slate-date";
import { Empty } from "@/components/admin/kit";
import { FeedNotice } from "@/components/admin/pick-composer";
import { SheetsHeader } from "@/components/admin/sheet-frame";
import { SheetList } from "@/components/admin/sheet-list";
import { SheetNight } from "@/components/admin/sheet-night";
import { SheetRecord, type RecordScope } from "@/components/admin/sheet-record";

export const metadata: Metadata = { title: "Kashi's sheets" };

export const dynamic = "force-dynamic";

/**
 * Kashi's model output, two ways. A night: every bet on his sheets for it,
 * beside what the books offer, to move a line and put it on the board. And the
 * track record: every night added up, to know how far to trust him.
 */
export default async function AdminSheetsPage({ searchParams }: { searchParams: Promise<{ night?: string; from?: string; to?: string; view?: string; league?: string; days?: string; q?: string }> }) {
  await requireAdminPage();
  const params = await searchParams;
  const today = slateDateString();
  // Game lines for the week, refreshed only when stale, and any results that have come in.
  after(() => Promise.allSettled([ensureUpcomingOdds(UPCOMING_DAYS), gradeSheetsSoon()]));

  if (params.view === "record") {
    const scope: RecordScope = {
      league: params.league === "NBA" || params.league === "NFL" ? params.league : undefined,
      days: ["30", "14", "7"].includes(params.days ?? "") ? Number(params.days) : undefined,
      q: params.q?.trim().slice(0, 80) || undefined,
    };
    const [nights, record, results] = await Promise.all([getNights(), getSheetRecord({ league: scope.league, days: scope.days, search: scope.q }), resultsState()]);
    return (
      <div>
        <SheetsHeader nights={nights} night={null} from={null} today={today} demo={false} />
        {nights.length === 0 ? <None /> : <SheetRecord data={record} scope={scope} results={results} />}
      </div>
    );
  }

  const range = rangeOf(params.from, params.to);
  const [data, feed] = await Promise.all([getSheetNight(params.night, range), getFeedStatus()]);
  const playing = data.rows.some((r) => r.open);
  return (
    <div>
      <SheetsHeader nights={data.nights} night={data.night} from={data.from} today={today} demo={data.demoOdds} />
      {data.nights.length === 0 ? (
        <None />
      ) : (
        <>
          {playing && !data.demoOdds && (
            <div className="mt-5">
              <FeedNotice feed={feed} />
            </div>
          )}
          {/* Keyed by the days shown, so filters and moved lines don't carry over to other bets. */}
          <SheetNight key={`${data.from}:${data.to}`} data={data} today={today} feedOn={feed.configured} />
          {data.from === data.to && <SheetList sheets={data.sheets} />}
        </>
      )}
    </div>
  );
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `from` and `to` as a range of nights, in order and at most MAX_RANGE_DAYS long; either alone is that one night. */
function rangeOf(from?: string, to?: string): { from: string; to: string } | undefined {
  const a = from && DAY.test(from) && !Number.isNaN(Date.parse(from)) ? from : null;
  const b = to && DAY.test(to) && !Number.isNaN(Date.parse(to)) ? to : null;
  if (!a && !b) return undefined;
  const [lo, hi] = [a ?? b!, b ?? a!].sort();
  return { from: [lo, addDays(hi, -(MAX_RANGE_DAYS - 1))].sort().pop()!, to: hi };
}

function None() {
  return (
    <div className="mt-6">
      <Empty icon={SheetIcon} title="No sheets yet">
        Add one of Kashi&rsquo;s files, or have Claude or his model send them with an API key.
      </Empty>
    </div>
  );
}
