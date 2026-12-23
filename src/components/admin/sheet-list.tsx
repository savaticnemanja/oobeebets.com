"use client";

import * as React from "react";
import { ChevronRight, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSheetAction } from "@/app/actions/sheets";
import { Panel } from "@/components/admin/kit";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SheetInfo } from "@/lib/sheets/store";

/** The sheets behind the table, each openable to the text exactly as Kashi sent it. */
export function SheetList({ sheets }: { sheets: SheetInfo[] }) {
  const unread = sheets.reduce((n, s) => n + s.unparsed.length, 0);
  return (
    <Panel
      id="sheet-files"
      className="mt-8"
      title="The sheets themselves"
      description={unread ? `${unread} line${unread === 1 ? "" : "s"} couldn't be read; open the marked sheets to see them.` : "Open one to read it as it was sent."}
      bodyClassName="px-0 pb-0"
    >
      <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto border-t border-border">
        {sheets.map((s) => (
          <SheetItem key={s.id} sheet={s} />
        ))}
      </ul>
    </Panel>
  );
}

function SheetItem({ sheet: s }: { sheet: SheetInfo }) {
  const [sure, setSure] = React.useState(false);
  const [pending, start] = React.useTransition();
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-90" aria-hidden="true" />
          <span className="font-medium text-fg">
            {s.away} @ {s.home}
          </span>
          {s.version > 1 && <Badge>v{s.version}</Badge>}
          {!s.latest && <Badge variant="outline">Replaced</Badge>}
          {s.unparsed.length > 0 && <Badge variant="pending">{s.unparsed.length} unread</Badge>}
          {!s.gameId && <Badge variant="outline">No game found</Badge>}
          <span className="ml-auto text-xs text-fg-subtle">
            {s.picks} picks · posted <LocalTime at={s.postedAt} format="datetime" />
          </span>
        </summary>
        <div className="space-y-3 px-5 pb-4 pl-12">
          {s.unparsed.length > 0 && (
            <div className="rounded-lg border border-pending/30 bg-pending-dim px-3 py-2 text-xs text-pending">
              Not in the table, because these lines aren&rsquo;t in a wording we know:
              <ul className="mt-1 font-mono">
                {s.unparsed.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          {s.dropped.length > 0 && (
            <div className="text-xs text-fg-muted">
              On the version before, and left out of this one:
              <ul className="mt-1 text-fg-subtle">
                {s.dropped.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          <pre className="overflow-x-auto rounded-lg border border-border bg-black p-3 text-xs leading-relaxed text-fg-muted">{s.raw}</pre>
          <Button
            variant={sure ? "danger" : "ghost"}
            size="sm"
            disabled={pending}
            onBlur={() => setSure(false)}
            onClick={() => {
              if (!sure) {
                setSure(true);
                return;
              }
              start(async () => {
                const r = await deleteSheetAction(s.id);
                if (r.ok) toast.success(r.message);
                else toast.error(r.error);
              });
            }}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
            {sure ? "Press again to remove" : "Remove sheet"}
          </Button>
        </div>
      </details>
    </li>
  );
}
