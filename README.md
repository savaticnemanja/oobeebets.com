# oobee bets

Next.js 16 app (App Router, server actions) on Postgres via Drizzle.

## Branches and deploys

| Branch | Site | Deploy hook |
| --- | --- | --- |
| `main` | oobeebets.com | `https://nemanjas.dev/hooks/oobeebets` |

A push deploys **only after CI passes**: the `deploy` job in
`.github/workflows/deploy.yaml` call the hook once `checks` (typecheck, lint,
build, migrate, seed, verify, e2e) is green. A red run ships nothing.

The repo's own push webhook to that hook deployed every push untested,
minutes before CI finished; they were deactivated on 2026-10-15 (GitHub →
Settings → Webhooks, to turn them back on).

Migrations run on container start, so back up the database before pushing
anything with a new migration.

## Two-factor sign-in

Admins must have two-factor (an authenticator app) on. An admin without it
has no admin powers: `/admin` sends them to `/settings/two-factor`, and their
API keys are refused until it's on. Anyone else can turn it on there too.

If someone loses their phone *and* their recovery codes, another admin resets
it from their page in Users (Reset two-factor). If that's the only admin,
reset it in the database, then sign in with the password and set it up again:

```sql
delete from user_two_factor where user_id = (select id from users where email = 'admin@example.com');
delete from recovery_codes where user_id = (select id from users where email = 'admin@example.com');
```

## Admin API and the Claude skill

Admins make their own API keys at `/admin/api-keys`. A key does what its
admin can do in the console, through `/api/admin/v1` (bearer auth only, never
cookies), and every action is in Activity under their name, marked with the
key. `GET /api/admin/v1` lists every operation with its parameters.

The operations live in `src/lib/admin-api/operations.ts` and call the
console's own server actions, so the rules can't drift apart. **A new console
feature needs an entry there too**, or the API and Claude fall behind.

The `oobee-admin` skill (`.claude/skills/oobee-admin/SKILL.md`) teaches Claude
to use the API. The keys page shows the one-line install, and the site serves
that same file at `/api/admin/v1/skill`.

## Kashi's sheets

`/admin/sheets` holds the bets Kashi's model likes. The way to send them is one
table, a row per bet, with an API key: `docs/kashi/` has the format, an example
and a script to hand over, and it's `sheets.push` on the admin API. His older
text files still load, on the page or through `sheets.import`. Each is matched to its
game in the odds feed; an admin moves a line along what the books offer and
adds it to the board. The table is read by `src/lib/sheets/structured.ts` and the
text by `parse.ts` beside it; a line of text it doesn't know is shown on the page as unread.

The page has a view per night and a track record over all of them. "Strength"
ranks a bet against his others on the same market and in the same format, since
his own edge figure changed meaning twice (`sizeOf` in `parse.ts`). Past bets
are graded from the players' game logs (`results.ts`), which needs the
BALLDONTLIE key; that never touches picks on the board.

`npm run sheets:import -- <folder>` loads a Slack export (`raw/*.txt` and
`data/files.jsonl`); add `--reread` after changing the parser. `npm run db:seed:demo` fills a local database with made-up
activity, those sheets included; see the top of `src/db/seed-demo.ts`.

## Checks, locally

```sh
npm run typecheck && npm run lint && npm run build
npm run db:migrate && ALLOW_DESTRUCTIVE_SEED=1 npm run db:seed   # throwaway database only
npm start & npm run verify && npm run e2e
```

`verify` and `e2e` create and drop their own fixtures, including today's slate:
never point them at a database with real data.
