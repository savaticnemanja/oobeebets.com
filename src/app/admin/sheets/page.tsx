import type { Metadata } from "next";
import { after } from "next/server";
import { Sheet as SheetIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/auth";
import { UPCOMING_DAYS } from "@/lib/odds/board";
import { ensureUpcomingOdds, getFeedStatus } from "@/lib/odds/sync";
import { gradeSheetsSoon, resultsState } from "@/lib/sheets/results";
import { getNights, getSheetNight, getSheetRecord } from "@/lib/sheets/store";
import { slateDateString } from "@/lib/slate-date";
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
export default async function AdminSheetsPage({ searchParams }: { searchParams: Promise<{ night?: string; view?: string; league?: string; days?: string; q?: string }> }) {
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
        <SheetsHeader nights={nights} night={null} today={today} demo={false} />
        {nights.length === 0 ? <None /> : <SheetRecord data={record} scope={scope} results={results} />}
      </div>
    );
  }

  const [data, feed] = await Promise.all([getSheetNight(params.night), getFeedStatus()]);
  const playing = data.rows.some((r) => r.open);
  return (
    <div>
      <SheetsHeader nights={data.nights} night={data.night} today={today} demo={data.demoOdds} />
      {data.nights.length === 0 ? (
        <None />
      ) : (
        <>
          {playing && !data.demoOdds && (
            <div className="mt-5">
              <FeedNotice feed={feed} />
            </div>
          )}
          {/* Keyed by night, so filters and moved lines don't carry over to another one's bets. */}
          <SheetNight key={data.night} data={data} today={today} feedOn={feed.configured} />
          <SheetList sheets={data.sheets} />
        </>
      )}
    </div>
  );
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
