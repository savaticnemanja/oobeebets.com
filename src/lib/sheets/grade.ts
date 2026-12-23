/** How a sheet's bet came out, at the sheet's own line. Pure: the looking-up is in ./store. */
import type { PickStatus } from "@/db/schema";
import { gradeProp } from "@/lib/odds/props";

/** NBA props, by the box-score stats that add up to them. NFL ones are graded by lib/odds/props. */
const NBA_STATS: Record<string, readonly string[]> = {
  player_points: ["pts"],
  player_rebounds: ["reb"],
  player_assists: ["ast"],
  player_threes: ["fg3m"],
  player_steals: ["stl"],
  player_blocks: ["blk"],
};

export function gradeSheetProp(
  bet: { marketKey: string; outcome: string; point: number | null },
  stats: Record<string, number>,
): { status: Exclude<PickStatus, "pending">; value: number } | null {
  const keys = NBA_STATS[bet.marketKey];
  if (!keys) return gradeProp(bet, stats);
  if (bet.point === null || keys.some((k) => stats[k] === undefined)) return null;
  const value = keys.reduce((n, k) => n + stats[k], 0);
  const margin = bet.outcome === "Over" ? value - bet.point : bet.point - value;
  return { status: margin > 0 ? "won" : margin < 0 ? "lost" : "push", value };
}
