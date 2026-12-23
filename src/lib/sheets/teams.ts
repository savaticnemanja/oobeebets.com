/**
 * Team names as Kashi's sheets write them ("CLE", "LA Clippers", "Spurs"),
 * resolved to the full names the odds feed uses. No database, no network.
 */
import type { FeedLeague } from "@/lib/odds/markets";
import { NFL_TEAM_ABBR } from "@/lib/odds/props";

const NBA: Record<string, readonly string[]> = {
  "Atlanta Hawks": ["ATL"],
  "Boston Celtics": ["BOS"],
  "Brooklyn Nets": ["BKN", "BRK"],
  "Charlotte Hornets": ["CHA", "CHO"],
  "Chicago Bulls": ["CHI"],
  "Cleveland Cavaliers": ["CLE", "Cavs"],
  "Dallas Mavericks": ["DAL", "Mavs"],
  "Denver Nuggets": ["DEN"],
  "Detroit Pistons": ["DET"],
  "Golden State Warriors": ["GSW", "GS"],
  "Houston Rockets": ["HOU"],
  "Indiana Pacers": ["IND"],
  "Los Angeles Clippers": ["LAC", "LA Clippers"],
  "Los Angeles Lakers": ["LAL", "LA Lakers"],
  "Memphis Grizzlies": ["MEM"],
  "Miami Heat": ["MIA"],
  "Milwaukee Bucks": ["MIL"],
  "Minnesota Timberwolves": ["MIN", "Wolves"],
  "New Orleans Pelicans": ["NOP", "NO"],
  "New York Knicks": ["NYK", "NY"],
  "Oklahoma City Thunder": ["OKC"],
  "Orlando Magic": ["ORL"],
  "Philadelphia 76ers": ["PHI", "Sixers"],
  "Phoenix Suns": ["PHX", "PHO"],
  "Portland Trail Blazers": ["POR", "Trail Blazers"],
  "Sacramento Kings": ["SAC"],
  "San Antonio Spurs": ["SAS", "SA"],
  "Toronto Raptors": ["TOR"],
  "Utah Jazz": ["UTA", "UTAH"],
  "Washington Wizards": ["WAS", "WSH"],
};

const NFL_EXTRA: Record<string, readonly string[]> = {
  "Jacksonville Jaguars": ["JAC"],
  "Los Angeles Chargers": ["LA Chargers"],
  "Los Angeles Rams": ["LA", "LA Rams"],
  "Washington Commanders": ["WAS"],
};

function index(teams: Array<[string, readonly string[]]>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [full, aliases] of teams) {
    for (const a of [full, full.split(" ").pop()!, ...aliases]) map.set(a.toLowerCase(), full);
  }
  return map;
}

const LOOKUP: Record<FeedLeague, Map<string, string>> = {
  NBA: index(Object.entries(NBA)),
  NFL: index(Object.entries(NFL_TEAM_ABBR).map(([full, abbr]) => [full, [abbr, ...(NFL_EXTRA[full] ?? [])]])),
};

/** "CLE", as a scoreboard writes it. */
export function abbr(league: string, team: string): string {
  return (league === "NBA" ? NBA[team]?.[0] : NFL_TEAM_ABBR[team]) ?? team.slice(0, 3).toUpperCase();
}

/** The feed's full name for a team, or null when it isn't one of the league's. */
export function resolveTeam(league: FeedLeague, name: string): string | null {
  return LOOKUP[league].get(name.replace(/\s+/g, " ").trim().toLowerCase()) ?? null;
}
