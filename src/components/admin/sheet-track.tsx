"use client";

import * as React from "react";
import { chanceAt, pointLabel, priceText, type Bet } from "@/components/admin/sheet-model";
import { cn } from "@/lib/utils";

/**
 * A bet's lines laid along one axis, how likely each is to land, shared by
 * every row and by the slider above them. Moving a line is moving along it, so
 * right is always safer, whichever way the numbers run.
 */

const LO = 10;
const HI = 95;
export const FLOOR_MIN = LO;
export const FLOOR_MAX = 90;
/** Where a chance sits on the axis, in percent of its width. */
export const along = (chance: number) => ((Math.min(HI, Math.max(LO, chance)) - LO) / (HI - LO)) * 100;

export function ChanceTrack({ bet: b, floor, onMove, className }: { bet: Bet; floor: number | null; onMove: (lineId: string) => void; className?: string }) {
  const { row } = b;
  const ref = React.useRef<HTMLDivElement>(null);
  const spots = row.ladder.map((r) => ({ r, chance: chanceAt(row, r) })).sort((a, c) => a.chance - c.chance);
  const live = spots.length > 1;
  const at = spots.findIndex((s) => s.r.lineId === b.rung?.lineId);

  const toX = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * 100;
    const near = spots.reduce((a, s) => (Math.abs(along(s.chance) - x) < Math.abs(along(a.chance) - x) ? s : a));
    if (near.r.lineId !== b.rung?.lineId) onMove(near.r.lineId);
  };

  return (
    <div
      ref={ref}
      {...(live && {
        role: "slider",
        tabIndex: 0,
        "aria-label": `Line for ${b.name}, ${row.market}`,
        "aria-valuemin": LO,
        "aria-valuemax": HI,
        "aria-valuenow": Math.round(b.chance ?? LO),
        "aria-valuetext": `${pointLabel(row, b.point)}, ${Math.round(b.chance ?? 0)}% at ${priceText(b.price)}`,
      })}
      // The row opens on a click; a drag on the track isn't one.
      onClick={(e) => live && e.stopPropagation()}
      onKeyDown={(e) => {
        const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!live || !by) return;
        e.preventDefault();
        e.stopPropagation();
        const next = spots[at + by];
        if (next) onMove(next.r.lineId);
      }}
      onPointerDown={(e) => {
        if (!live) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        toX(e.clientX);
      }}
      onPointerMove={(e) => live && e.currentTarget.hasPointerCapture(e.pointerId) && toX(e.clientX)}
      className={cn("relative h-10 touch-pan-y select-none rounded-md", live && "cursor-ew-resize", className)}
    >
      {floor !== null && <span className="absolute inset-y-0 w-px bg-brand/50" style={{ left: `${along(floor)}%` }} />}
      {live && (
        <span
          className="absolute top-1/2 h-px bg-fg-subtle/50"
          style={{ left: `${along(spots[0].chance)}%`, right: `${100 - along(spots[spots.length - 1].chance)}%` }}
        />
      )}
      {spots.map(({ r, chance }) =>
        r.lineId === b.rung?.lineId ? null : (
          <span
            key={r.lineId}
            title={`${pointLabel(row, r.point)}, ${Math.round(chance)}% at ${priceText(r.price)}`}
            className={cn("absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full", r.point === row.point ? "size-2.5 border-2 border-fg bg-black" : "size-1.5 bg-fg-subtle")}
            style={{ left: `${along(chance)}%` }}
          />
        ),
      )}
      {b.chance !== null && (
        <span
          className={cn(
            "num absolute top-1/2 grid h-6 min-w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md px-1.5 text-xs font-semibold transition-[left] duration-150 ease-out motion-reduce:transition-none",
            !b.rung ? "bg-surface-3 text-fg-muted" : b.moved ? "bg-brand text-black" : "bg-fg text-black",
          )}
          style={{ left: `${along(b.chance)}%` }}
        >
          {pointLabel(row, b.point) || "Win"}
        </span>
      )}
    </div>
  );
}

/** One floor for every bet at once. All the way left is off. */
export function FloorSlider({ floor, onChange, className }: { floor: number | null; onChange: (floor: number | null) => void; className?: string }) {
  const value = floor ?? FLOOR_MIN;
  return (
    <span className={cn("relative block h-6 rounded-md has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-brand", className)}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-3" />
      <span aria-hidden="true" className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-brand" style={{ width: `${along(value)}%` }} />
      <span
        aria-hidden="true"
        className={cn("absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black", floor === null ? "bg-fg-muted" : "bg-brand")}
        style={{ left: `${along(value)}%` }}
      />
      {/* The axis runs to 95 while the floor stops at 90, so the input is as wide as its share of it. */}
      <input
        type="range"
        min={FLOOR_MIN}
        max={FLOOR_MAX}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) <= FLOOR_MIN ? null : Number(e.target.value))}
        aria-label="Move every line to at least this chance"
        aria-valuetext={floor === null ? "Off, his own lines" : `At least ${floor}%`}
        className="absolute inset-y-0 -left-2 cursor-ew-resize opacity-0"
        style={{ width: `calc(${along(FLOOR_MAX)}% + 1rem)` }}
      />
    </span>
  );
}
