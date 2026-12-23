# Sending bets to oobee

One table for the whole night, one row per bet, every game together. It
replaces the text file per game. Save it as CSV or JSON; the fields are the same.

See [`example.csv`](example.csv). The numbers in it are made up.

## Fields

| Field | Needed | What it is |
|---|---|---|
| `date` | yes | The day of the game in New York, `2026-12-23` |
| `league` | yes | `NBA` or `NFL` |
| `away`, `home` | yes | Full name, nickname or abbreviation: `New York Knicks`, `Knicks`, `NYK` |
| `market` | yes | One of the names below |
| `player` | props | The player's full name. Empty for a game bet |
| `side` | yes | `over` or `under`. For a moneyline or spread, the team. For `anytime_td`, `yes` |
| `line` | yes* | `7.5`. For a spread, the picked team's own: `-4.5`. *Empty for `moneyline` and `anytime_td` |
| `odds` | yes | American, at that line: `-122`, `+110` |
| `projection` | please | What the model expects. For a prop, the stat. For a total, both teams' points. For a spread, the picked team's margin, negative if it loses |
| `probability` | please | The model's chance that this bet wins, from 0 to 1: `0.61` |
| `alternates` | best of all | The same chance at other lines: `5.5:0.83 6.5:0.74 8.5:0.47` |
| `note` | no | Anything worth reading beside the bet |

**Markets.** Any league: `moneyline`, `spread`, `total`.
NBA: `points`, `rebounds`, `assists`, `threes`, `steals`, `blocks`,
`points_rebounds_assists`, `points_rebounds`, `points_assists`, `rebounds_assists`.
NFL: `passing_yards`, `passing_tds`, `completions`, `rushing_yards`, `carries`,
`receptions`, `receiving_yards`, `kicking_points`, `anytime_td`.

## Why the last three matter

- `edge` in the old files has no unit, so 7.5 on yards and 1.1 on receptions
  can't be compared. `projection` and `probability` can.
- With `probability` the page shows a real hit chance and EV instead of the
  book's.
- We often move a line to make a bet safer: over 6.5 to over 5.5. Without
  `alternates` the chance at 5.5 is a guess from the odds. With them it's the
  model's own. If the model simulates games, it's the share of simulations over
  each number.

If the model can't give one of them, leave it empty. Please don't fill it with
something that means something else.

## JSON

The same fields, in a list called `bets`. `alternates` is an object.

```json
{
  "model": "ssa-2026-12-23",
  "generatedAt": "2026-12-23T17:30:00-05:00",
  "bets": [
    {
      "date": "2026-12-23", "league": "NBA", "away": "NYK", "home": "CLE",
      "market": "rebounds", "player": "Jarrett Allen", "side": "over",
      "line": 7.5, "odds": -122, "projection": 8.6, "probability": 0.61,
      "alternates": { "6.5": 0.74, "8.5": 0.47 }
    }
  ]
}
```

`model` and `generatedAt` are optional. Send a game again whenever the data is
fresher: the newest run replaces the older one, and sending the same thing twice
does nothing.

## Sending it

Pick whichever suits. The first two need a key from `/admin/api-keys`, kept in
the shell as `OOBEE_ADMIN_API_KEY`. The key acts as the admin who made it, so
don't put it in the code, in Slack or in a notebook.

1. **From the model.** [`push_bets.py`](push_bets.py) needs only Python.

   ```sh
   python3 push_bets.py tonight.csv --check   # says what's wrong, saves nothing
   python3 push_bets.py tonight.csv
   ```

   Or as the model's last step: `from push_bets import push`, then
   `push(df.to_dict("records"))`.
2. **With Claude.** Install the skill from `/admin/api-keys`, then: "Load
   tonight.csv into Kashi's sheets."
3. **By hand.** Drop the file on `/admin/sheets`, or paste the rows straight from
   a spreadsheet with their header.

Everything is checked before anything is saved. If one row is wrong, nothing
goes in and each problem is named with its row.
