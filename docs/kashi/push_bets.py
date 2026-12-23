#!/usr/bin/env python3
"""Send the model's bets to oobee. Python's standard library only.

  export OOBEE_ADMIN_API_KEY=...         # from /admin/api-keys, in your shell profile
  python3 push_bets.py tonight.csv --check   # check it, save nothing
  python3 push_bets.py tonight.csv           # send it

Or as the last step of the model:

  from push_bets import push
  push(df.to_dict("records"), model="ssa-v3")

The fields are in FORMAT.md. OOBEE_API_URL points it at another copy of the
site, like http://localhost:3000.
"""
import csv, json, math, os, sys, urllib.error, urllib.request
from datetime import datetime, timezone

NUMBERS = ("line", "odds", "projection", "probability")


def clean(bet):
    """One bet as the API takes it: empty cells and NaN left out, numbers as numbers."""
    out = {}
    for k, v in bet.items():
        if hasattr(v, "item"):  # numpy
            v = v.item()
        if v is None or v == "" or (isinstance(v, float) and math.isnan(v)):
            continue
        if k in NUMBERS and isinstance(v, str):
            try:
                v = float(v)
            except ValueError:
                pass  # sent as it is, so the answer names the row
        if k == "alternates" and isinstance(v, str):
            v = {line: float(p) for line, p in (pair.split(":") for pair in v.split())}
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        out[k] = v if isinstance(v, (int, float, dict)) else str(v)
    return out


def push(bets, model=None, generated_at=None, check=False):
    """Sends the bets; returns the site's message, or raises with everything that's wrong."""
    key = os.environ.get("OOBEE_ADMIN_API_KEY")
    if not key:
        raise RuntimeError("OOBEE_ADMIN_API_KEY isn't set. Make a key at /admin/api-keys and export it in your shell profile.")
    body = {
        "bets": [clean(b) for b in bets],
        "generatedAt": generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dryRun": check,
    }
    if model:
        body["model"] = model
    base = os.environ.get("OOBEE_API_URL", "https://oobeebets.com").rstrip("/")
    req = urllib.request.Request(
        base + "/api/admin/v1/sheets.push",
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)["message"]
    except urllib.error.HTTPError as e:
        try:
            answer = json.load(e)
        except ValueError:
            raise RuntimeError(f"The site answered {e.code}. Try again in a minute.") from None
        lines = [answer.get("error", f"Refused ({e.code})")]
        for path, messages in (answer.get("fieldErrors") or {}).items():
            part = path.split(".")
            where = f"Bet {int(part[1]) + 1} {' '.join(part[2:])}".strip() if len(part) > 1 and part[0] == "bets" and part[1].isdigit() else path
            lines += [f"  {where}: {m}" for m in messages]
        raise RuntimeError("Nothing was saved. " + "\n".join(lines)) from None


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1 or set(sys.argv[1:]) - set(args) - {"--check"}:
        sys.exit(__doc__)
    meta = {}
    with open(args[0], encoding="utf-8-sig", newline="") as f:
        if args[0].endswith(".json"):
            data = json.load(f)
            bets = data["bets"] if isinstance(data, dict) else data
            meta = {"model": data.get("model"), "generated_at": data.get("generatedAt")} if isinstance(data, dict) else {}
        else:
            bets = list(csv.DictReader(f))
    try:
        print(push(bets, check="--check" in sys.argv, **meta))
    except (RuntimeError, urllib.error.URLError) as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
