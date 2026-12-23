/**
 * POC verification suite. Run against a seeded database with the app serving
 * on APP_URL:
 *
 *   npm run build && npm start &
 *   npm run verify
 *
 * Checks the things that would actually cost money if they broke:
 *   1. Settlement maths — every stat on the site is a sum of this.
 *   2. Board visibility — picks past the free limit must not be in the
 *      response at all, on either /picks tab, and
 *      the board's own contract, called directly. Each /picks tab must also
 *      serve its own board and nothing from the other one.
 *   3. Access control — /admin must not be reachable by a normal user.
 *   4. Session handling — /picks is gated: no session, or a dead one, sends
 *      the request to /login instead of rendering anything.
 *   5. Follow tracking — "I took this bet" is a dataset we will make decisions
 *      from, so the rules that keep it honest: the window closes at kick-off,
 *      one row per tester per pick, follows die with what they point at, and
 *      an admin's own ticks never land in the tester cohort.
 *   6. Parlays — a ticket is only as trustworthy as its legs, so: the grade is
 *      derived and never stored, a leg cannot appear twice, ranks are unique
 *      to Oobee's board only, and a tester's parlay can never be ranked onto
 *      it.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
// The app's own board logic, imported rather than re-described. Everything
// this file expects a viewer to see is computed from it, so a product change
// to VISIBLE_PICKS can never leave a stale number behind in here. Run under
// tsx — see package.json.
import {
  CATEGORY_LABELS,
  ONLY_SPORT,
  PICKS_PER_SLATE,
  SPORT_FILTERS,
  VISIBLE_PICKS,
  matchesSportFilter,
  pickCategories,
  sportFilterFromParam,
  visiblePicks,
} from "../src/lib/board.ts";
import { FOLLOW_STAKE_UNITS, followWindowOpen } from "../src/lib/follows.ts";
import { combineOdds } from "../src/lib/settlement.ts";
import { ACCESS, LIVE_STATUSES, OPEN_STATUSES, PLAN, PLAN_PRICE_LABEL, formatPrice, isLiveStatus } from "../src/lib/plan.ts";
import { WEBHOOK_EVENTS } from "../src/lib/billing/events.ts";
import Stripe from "stripe";
import { safeNextPath } from "../src/lib/safe-next.ts";
import { signupSurveySchema } from "../src/lib/signup-survey.ts";
import { unitsSchema } from "../src/lib/validation.ts";
import { checkFormToken, signFormToken } from "../src/lib/form-token.ts";
import { isReportableError } from "../src/lib/tracker.ts";
import { base32Encode, codeAt, matchStep, stepAt } from "../src/lib/totp.ts";
import { planNewsletterSync } from "../src/lib/newsletter-plan.ts";
import { NFL_TEAM_ABBR, gradeProp, playerKey } from "../src/lib/odds/props.ts";
import {
  FEED_LEAGUES,
  LEAGUE_CONFIG,
  PROP_LABELS,
  SCORES_SPORT_KEYS,
  baseMarket,
  gradeLine,
  lineLabel,
} from "../src/lib/odds/markets.ts";
import { parseSheets, sizeOf } from "../src/lib/sheets/parse.ts";
import { SHEET_COLUMNS, SHEET_MARKETS } from "../src/lib/sheets/structured.ts";
import { evPct, gapAt, impliedPct, modelPctAt, startRung } from "../src/lib/sheets/odds.ts";
import { gradeSheetProp } from "../src/lib/sheets/grade.ts";
import { LEAGUE_BY_NAME } from "../src/lib/players/catalog.ts";
import {
  NHL_STAT_NAMES,
  mlbGameRow,
  mlbSeasonRow,
  nbaGameRow,
  nbaSeasonRow,
  nflGameRow,
  nflSeasonRow,
  nhlGameRow,
  nhlSeasonRow,
} from "../src/lib/players/bdl-map.ts";
import { americanToDecimal, decimalToAmerican } from "../src/lib/settlement.ts";
import {
  MAX_PARLAY_LEGS,
  MIN_PARLAY_LEGS,
  parlayPrice,
  parlayProfit,
  parlayStatus,
  parlayWindowOpen,
} from "../src/lib/parlays.ts";
import {
  FIXTURE_SELECTIONS,
  createSlate,
  dropSlate,
  ensureTester,
  ensureTwoFactor,
  dropTester,
  slateDateString,
  FIXTURE_TOTP_SECRET,
  STATS_SEASON,
  seedStatsFixture,
  dropStatsFixture,
} from "./fixtures.mjs";

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 1 });

/** The seeded account. `db:seed` creates this one admin and no picks at all. */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "nemanjas@oobeebets.com";

/* -------------------------------------------------------------- fixtures */

// The suite builds the board it asserts on and the plain user that views it,
// then removes both. Nothing in the database is assumed beyond the admin.
const [admin] = await sql`select id from users where email = ${ADMIN_EMAIL}`;
if (!admin) {
  console.error(`\n✗ No ${ADMIN_EMAIL} account. Run: npm run db:seed\n`);
  await sql.end();
  process.exit(1);
}

const TESTER_EMAIL = (await ensureTester(sql)).email;
// Admin powers need two-factor on (getAuth); undone at teardown if added here.
const undoAdminTwoFactor = await ensureTwoFactor(sql, admin.id);

const today = slateDateString();
await dropSlate(sql, today);
await createSlate(sql, { date: today, publishedBy: admin.id });

let failures = 0;
const pass = (name, extra = "") => console.log(`  PASS  ${name}${extra ? "  " + extra : ""}`);
const fail = (name, extra = "") => {
  failures++;
  console.log(`  FAIL  ${name}${extra ? "  " + extra : ""}`);
};
const check = (cond, name, extra) => (cond ? pass(name, extra) : fail(name, extra));

/** /picks redirects here for anyone without a live session — see the guard
 * at the top of src/app/(site)/picks/page.tsx. */
function redirectsToLogin(res) {
  const location = res.headers.get("location") ?? "";
  return { ok: res.status >= 300 && res.status < 400 && location.startsWith("/login"), location };
}

/* ------------------------------------------------------ 1. settlement maths */

console.log("\nSettlement maths");

// Mirrors src/lib/settlement.ts. If these two ever disagree, the public record
// disagrees with itself.
function profitUnits(price, units, status) {
  switch (status) {
    case "won":
      return price > 0 ? units * (price / 100) : units * (100 / Math.abs(price));
    case "lost":
      return -units;
    default:
      return 0;
  }
}

const near = (a, b) => Math.abs(a - b) < 1e-9;

check(near(profitUnits(150, 1, "won"), 1.5), "+150 @ 1u won = +1.50u");
check(near(profitUnits(-120, 1, "won"), 0.8333333333333334), "-120 @ 1u won = +0.83u");
check(near(profitUnits(-110, 1, "won"), 0.9090909090909091), "-110 @ 1u won = +0.909u");
check(near(profitUnits(200, 2.5, "won"), 5), "+200 @ 2.5u won = +5.00u");
check(near(profitUnits(150, 1, "lost"), -1), "any price @ 1u lost = -1.00u");
check(near(profitUnits(-110, 2, "lost"), -2), "-110 @ 2u lost = -2.00u");
check(near(profitUnits(150, 1, "push"), 0), "push = 0");
check(near(profitUnits(150, 1, "void"), 0), "void = 0");
check(near(profitUnits(150, 1, "pending"), 0), "pending = 0");

// Cross-check the DB aggregate used on the landing page against the same maths
// applied row by row — these are two independent implementations.
const rows = await sql`
  select p.price, p.units, p.status from picks p
  join slates s on s.date = p.slate_date and s.published_at is not null
`;
const manual = rows.reduce(
  (acc, r) => acc + profitUnits(r.price, Number(r.units), r.status),
  0,
);
const [{ agg }] = await sql`
  select coalesce(sum(
    case
      when p.status = 'won' and p.price > 0 then p.units * (p.price::numeric / 100)
      when p.status = 'won' and p.price < 0 then p.units * (100 / abs(p.price)::numeric)
      when p.status = 'lost' then -p.units
      else 0
    end
  ), 0)::float as agg
  from picks p
  join slates s on s.date = p.slate_date and s.published_at is not null
`;
check(
  Math.abs(manual - agg) < 1e-6,
  "SQL aggregate matches row-by-row maths",
  `js=${manual.toFixed(4)} sql=${agg.toFixed(4)}`,
);

// A league can leave the menu with bets still open in it; the results
// poller must still be able to grade those (SCORES_SPORT_KEYS).
const gradable = await sql`select distinct g.league from selections s join games g on g.id = s.game_id where s.status = 'pending'`;
const ungradable = [...new Set([...FEED_LEAGUES, ...gradable.map((r) => r.league)])].filter((l) => !SCORES_SPORT_KEYS[l]);
check(ungradable.length === 0, "every league with open bets can still be graded", ungradable.length ? `no scores key: ${ungradable}` : "");

/* ------------------------------------------------------- 2. board visibility */

console.log("\nBoard visibility (picks past the free limit must be absent from the payload)");

const tallies = await sql`
  select category, count(*)::int as n from picks
  where slate_date = ${today} group by category
`;
const totals = Object.fromEntries(
  pickCategories.map((c) => [c, tallies.find((r) => r.category === c)?.n ?? 0]),
);
const total = tallies.reduce((n, r) => n + r.n, 0);

async function sessionFor(email) {
  const [user] = await sql`select id from users where email = ${email}`;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  // As a sign-in that passed two-factor: an account with it on is signed out
  // on any session that didn't (getAuth). Nothing for one without it.
  await sql`
    insert into sessions (user_id, token_hash, expires_at, mfa_verified_at)
    values (${user.id}, ${tokenHash}, ${new Date(Date.now() + 3600_000)}, now())
  `;
  return { token, cleanup: () => sql`delete from sessions where token_hash = ${tokenHash}` };
}

/**
 * Rank comes from the rendered aria-label, not from matching selection text:
 * the fixture reuses selections across ranks, so text matching false-positives.
 */
const servedRanks = (html) =>
  new Set([...html.matchAll(/Pick (\d+): /g)].map((m) => Number(m[1])));

/** Ranks 1..expected, no more and no fewer. */
function rankDiff(served, expected) {
  const over = [...served].filter((r) => r > expected);
  const missing = [];
  for (let r = 1; r <= expected; r++) if (!served.has(r)) missing.push(r);
  return { over, missing, ok: over.length === 0 && missing.length === 0 };
}

const reportRanks = (name, served, expected) => {
  const { over, missing, ok } = rankDiff(served, expected);
  check(
    ok,
    name.padEnd(22),
    `unlocked=${served.size}/${expected}` +
      (over.length ? ` OVER-SERVED:${over.join(",")}` : "") +
      (missing.length ? ` MISSING:${missing.join(",")}` : ""),
  );
};

/** One of each role: the seeded admin and the fixture tester. There is no third. */
const DEMO_EMAILS = [ADMIN_EMAIL, TESTER_EMAIL];

const viewers = await sql`
  select email, role from users where email = any(${DEMO_EMAILS}) order by email
`;

check(
  viewers.length === DEMO_EMAILS.length,
  "both viewer roles exist",
  `${viewers.length}/${DEMO_EMAILS.length}`,
);

/** Mirrors visiblePicks' admin bypass; the limit itself is asked of the app. */
const expectedFor = ({ role }, category) =>
  role === "admin" ? totals[category] : Math.min(VISIBLE_PICKS[category], totals[category]);

/** Selections belonging to the board that is *not* being requested. */
const foreignSelections = (category) =>
  pickCategories.filter((c) => c !== category).flatMap((c) => FIXTURE_SELECTIONS[c]);

for (const category of pickCategories) {
  for (const viewer of viewers) {
    const { token, cleanup } = await sessionFor(viewer.email);
    const html = await (
      await fetch(`${APP_URL}/picks?category=${category}`, {
        headers: { cookie: `oobee_session=${token}` },
      })
    ).text();

    reportRanks(
      `${viewer.email} · ${category}`,
      servedRanks(html),
      expectedFor(viewer, category),
    );

    // Both boards are ranked 1..15, so matching ranks alone cannot tell them
    // apart — a tab serving the wrong list would look perfect above. The
    // selections are what actually distinguish them.
    const leaked = foreignSelections(category).filter((sel) => html.includes(sel));
    check(
      leaked.length === 0,
      `${CATEGORY_LABELS[category]} tab holds only its own board`.padEnd(46),
      leaked.length ? `LEAKED:${leaked.join(" | ")}` : `${viewer.email}`,
    );
    await cleanup();
  }
}

// An unknown ?category= must land on a real board rather than an empty one —
// categoryFromParam falls back to game bets.
{
  const { token, cleanup } = await sessionFor(TESTER_EMAIL);
  const html = await (
    await fetch(`${APP_URL}/picks?category=not-a-board`, {
      headers: { cookie: `oobee_session=${token}` },
    })
  ).text();
  const served = servedRanks(html);
  check(
    served.size === Math.min(VISIBLE_PICKS.game, totals.game),
    "unknown ?category= falls back to game bets",
    `served=${served.size}`,
  );
  await cleanup();
}

{
  const res = await fetch(`${APP_URL}/picks`, { redirect: "manual" });
  const { ok, location } = redirectsToLogin(res);
  check(ok, "(anonymous) is gated".padEnd(22), `-> ${res.status} ${location}`);
}

/* --------------------------------------------------- 2b. the board's own contract */

console.log("\nBoard contract (visiblePicks, called directly)");

for (const category of pickCategories) {
  // Deliberately five ranks past the free limit, so there is always something
  // to truncate however VISIBLE_PICKS is configured.
  const limit = VISIBLE_PICKS[category];
  const beyond = limit + 5;
  const sample = Array.from({ length: beyond }, (_, i) => ({ rank: i + 1, category }));

  const nonAdmin = visiblePicks(sample, false);
  check(
    nonAdmin.length === limit,
    `non-admin sees exactly VISIBLE_PICKS.${category}`,
    `served=${nonAdmin.length}/${limit}`,
  );

  // The bypass the picks page depends on when an admin previews a draft slate.
  const admin = visiblePicks(sample, true);
  check(
    admin.length === beyond,
    `admins bypass the ${category} limit entirely`,
    `served=${admin.length}/${beyond}`,
  );
}

{
  // A mixed list is the case a single shared limit would get wrong: each row
  // has to be cut against its own board, not against whichever limit the
  // caller happened to have in hand.
  const mixed = pickCategories.flatMap((category) =>
    Array.from({ length: VISIBLE_PICKS[category] + 3 }, (_, i) => ({
      rank: i + 1,
      category,
    })),
  );
  const kept = visiblePicks(mixed, false);
  const wrong = kept.filter((p) => p.rank > VISIBLE_PICKS[p.category]);
  check(
    wrong.length === 0 &&
      kept.length === pickCategories.reduce((n, c) => n + VISIBLE_PICKS[c], 0),
    "a mixed list is cut per category",
    `kept=${kept.length}` + (wrong.length ? ` OVER:${wrong.length}` : ""),
  );
}

/* ---------------------------------------------- 2c. the subscription (lib/plan.ts) */

console.log("\nThe subscription (lib/plan.ts)");

{
  check(PLAN.priceCents === 5000 && formatPrice(PLAN.priceCents) === "$50", "it's $50", formatPrice(PLAN.priceCents));
  check(PLAN.intervalWeeks === 2 && PLAN_PRICE_LABEL === "$50 every 2 weeks", "billed every 2 weeks", PLAN_PRICE_LABEL);
  check(PLAN.trialDays === 14, "after a 14-day free trial");
  check(
    pickCategories.every((c) => ACCESS.subscriber.picks[c] >= PICKS_PER_SLATE[c]),
    "a subscriber reaches the whole slate",
    pickCategories.map((c) => `${c} ${ACCESS.subscriber.picks[c]}/${PICKS_PER_SLATE[c]}`).join(", "),
  );
  check(ACCESS.subscriber.parlays && !ACCESS.free.parlays, "Oobee's open parlays are for subscribers");
  check(pickCategories.every((c) => ACCESS.free.picks[c] === 0), "without one, no open pick at all");

  // The board, cut each way: a full slate served at each depth.
  for (const access of ["free", "subscriber"]) {
    const slate = pickCategories.flatMap((category) =>
      Array.from({ length: PICKS_PER_SLATE[category] }, (_, i) => ({ rank: i + 1, category })),
    );
    const kept = visiblePicks(slate, false, ACCESS[access].picks);
    const want = pickCategories.reduce((n, c) => n + Math.min(ACCESS[access].picks[c], PICKS_PER_SLATE[c]), 0);
    check(kept.length === want, `${access} is served exactly its depth`.padEnd(36), `kept=${kept.length}/${want}`);
  }

  // Which Stripe statuses open the board.
  check(isLiveStatus("trialing") && isLiveStatus("active"), "a trial and a paid-up subscription open the board");
  check(
    ["past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"].every((st) => !isLiveStatus(st)),
    "a failed renewal, an ended or unfinished one doesn't",
  );
  check(
    LIVE_STATUSES.every((st) => OPEN_STATUSES.includes(st)) && OPEN_STATUSES.includes("past_due") && !OPEN_STATUSES.includes("canceled"),
    "a failed renewal still counts as one to manage, an ended one doesn't",
  );
}

/* ------------------------------------------------- 2d. the Stripe webhook */

console.log("\nStripe webhook (/api/webhooks/stripe)");

{
  const hook = (body, headers = {}) =>
    fetch(`${APP_URL}/api/webhooks/stripe`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  const payload = JSON.stringify({ id: "evt_verify", object: "event", type: "customer.created", data: { object: {} } });
  let res = await hook(payload);
  check(res.status === 400, "unsigned delivery is refused", `-> ${res.status}`);
  res = await hook(payload, { "stripe-signature": "t=1,v1=forged" });
  check(res.status === 400, "forged signature is refused", `-> ${res.status}`);

  // With the endpoint's secret in hand, a properly signed event of a type the
  // app ignores is acknowledged — and touches nothing.
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (secret) {
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    res = await hook(payload, { "stripe-signature": header });
    check(res.status === 200, "signed delivery is accepted", `-> ${res.status}`);
  } else {
    console.log("  SKIP  signed delivery (no STRIPE_WEBHOOK_SECRET)");
  }

  check(
    [
      "checkout.session.completed",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_failed",
    ].every((e) => WEBHOOK_EVENTS.includes(e)),
    "the endpoint listens for the subscription's whole life",
  );
}

/* -------------------------------------------------------- 3. access control */

console.log("\nAccess control");

const adminRoutes = ["/admin", "/admin/activity", "/admin/slate", "/admin/settle", "/admin/users", "/admin/waitlist", "/admin/announce", "/admin/feedback", "/admin/api-keys"];

{
  for (const route of adminRoutes) {
    const res = await fetch(`${APP_URL}${route}`, { redirect: "manual" });
    // 404, not 403 — a non-admin should not learn the route exists.
    check(res.status === 404, `anonymous ${route}`, `-> ${res.status}`);
  }

  const { token, cleanup } = await sessionFor(TESTER_EMAIL);
  for (const route of adminRoutes) {
    const res = await fetch(`${APP_URL}${route}`, {
      headers: { cookie: `oobee_session=${token}` },
      redirect: "manual",
    });
    check(res.status === 404, `tester ${route}`, `-> ${res.status}`);
  }
  await cleanup();

  // One admin role, and it opens everything — including the two surfaces that
  // used to be owner-only.
  const admin = await sessionFor(ADMIN_EMAIL);
  const cookie = { cookie: `oobee_session=${admin.token}` };

  for (const route of adminRoutes) {
    const res = await fetch(`${APP_URL}${route}`, { headers: cookie });
    check(res.status === 200, `admin ${route}`.padEnd(24), `-> ${res.status}`);
  }
  await admin.cleanup();
}

console.log("\nRedirect targets (safeNextPath)");

{
  // Every one of these is somewhere else once a browser resolves it.
  for (const v of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/.//evil.com", "/..//evil.com", "/%2e//evil.com", "/./\\evil.com", "https://evil.com", "evil.com"]) {
    check(safeNextPath(v) === null, `refuses ${JSON.stringify(v)}`, `-> ${JSON.stringify(safeNextPath(v))}`);
  }
  for (const [v, want] of [["/picks", "/picks"], ["/stats?tab=parlays", "/stats?tab=parlays"], ["/u/rob19#replies", "/u/rob19#replies"], ["/a/../picks", "/picks"]]) {
    check(safeNextPath(v) === want, `keeps ${JSON.stringify(v)}`, `-> ${JSON.stringify(safeNextPath(v))}`);
  }
}

console.log("\nSign-up application rules (lib/signup-survey.ts)");
{
  const base = {
    fullName: "Pat Doe",
    email: "pat@example.com",
    is21: "yes",
    betFrequency: "A few times per month",
    experience: "Beginner",
    sports: ["NFL"],
    sportsOther: "",
    sportsbooks: ["FanDuel"],
    sportsbooksOther: "",
    betSize: "$10–$25",
    decisionTools: ["Stats"],
    decisionToolsOther: "",
    wants: "A record I can trust",
    willGiveFeedback: "yes",
    willDoSurvey: "yes",
  };
  const ok = (v) => signupSurveySchema.safeParse(v).success;
  const failsOn = (v) => signupSurveySchema.safeParse(v).error?.issues.map((i) => i.path[0]) ?? [];
  check(ok(base), "a full application passes");
  check(failsOn({ ...base, is21: "no" }).includes("is21"), "under 21 is refused");
  check(
    ok({ ...base, betFrequency: "Never", sportsbooks: [], betSize: "", decisionTools: [] }),
    "someone who never bets needs no sportsbook, bet size or method",
  );
  check(failsOn({ ...base, sportsbooks: [] }).includes("sportsbooks"), "a bettor names at least one sportsbook");
  check(failsOn({ ...base, betSize: "$20" }).includes("betSize"), "bet size is one of the ranges");
  check(failsOn({ ...base, decisionTools: ["Nothing", "Stats"] }).includes("decisionTools"), '"Nothing" can\'t go with a method');
  check(failsOn({ ...base, sportsbooks: ["Don't use one", "FanDuel"] }).includes("sportsbooks"), '"Don\'t use one" can\'t go with a sportsbook');
  check(failsOn({ ...base, sports: ["Other"] }).includes("sportsOther"), "Other needs its text");
  check(failsOn({ ...base, willDoSurvey: "" }).includes("willDoSurvey"), "the follow-up survey is agreed to");
}

console.log("\nStake in units (unitsSchema)");
{
  const units = unitsSchema(100);
  for (const v of ["1.01", "0.1", "1.25", "100", "37.33"]) check(units.safeParse(v).success, `takes ${v}`);
  for (const v of ["1.015", "0.05", "100.01", ""]) check(!units.safeParse(v).success, `refuses ${JSON.stringify(v)}`);
}

console.log("\nForm tokens (lib/form-token.ts)");
{
  const key = "verify-secret";
  const t0 = 1_800_000_000_000;
  const token = signFormToken(key, t0);
  const at = (ms) => checkFormToken(key, token, t0 + ms, { minMs: 3000, maxMs: 7 * 86_400_000 });
  check(at(500) === "too-fast", "a post half a second after the page is too fast");
  check(at(3500) === "ok", "one after a few seconds passes");
  check(at(8 * 86_400_000) === "stale", "a week-old page asks for a refresh");
  check(checkFormToken("other-secret", token, t0 + 5000, { minMs: 0, maxMs: 1e12 }) === "invalid", "another key's token is refused");
  check(checkFormToken(key, token.replace(/.$/, (c) => (c === "A" ? "B" : "A")), t0 + 5000, { minMs: 0, maxMs: 1e12 }) === "invalid", "a tampered token is refused");
  check(checkFormToken(key, undefined, t0, { minMs: 0, maxMs: 1e12 }) === "invalid", "no token is refused");
}

console.log("\nServer errors that become tickets (lib/tracker.ts)");
{
  const skew =
    "Failed to find Server Action. This request might be from an older or newer deployment.\nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action";
  check(!isReportableError(skew), "a form posted from an older build is not a ticket");
  check(!isReportableError('Failed to find Server Action "7f00ab". This request might be from an older or newer deployment.'), "nor one with the action id in the message");
  check(isReportableError("relation \"picks\" does not exist"), "a real server error still is");
}

console.log("\nKashi's sheets (lib/sheets)");
{
  const one = (line, header = "BUF @ ATL  7:00 PM ET", name = "") => parseSheets(`${header}\nPICKS\n  ${line}`, name).sheets[0];
  const a = one("James Cook (BUF) rushing yards O/U 86.5 -> UNDER P=67% EDGE=+14.6% -110").picks[0];
  check(a?.player === "James Cook" && a.marketKey === "player_rush_yds" && a.outcome === "Under" && a.point === 86.5 && a.prob === 67 && a.edge === 14.6 && a.price === -110, "format A: a prop with a probability", JSON.stringify(a));
  const b = one("Kirk Cousins passing yards 230 vs 236.5 Under -111 EDGE=700").picks[0];
  check(b?.gap === 6.5 && b.edge === 700, "format B: the gap comes from the projection, not from its edge", JSON.stringify(b));
  const nba = "Memphis Grizzlies @ New Orleans Pelicans  8:10 PM EST";
  const c = one("Zach Edey three point field goals made under 1.5 +102 edge 0.9", nba).picks[0];
  check(c?.marketKey === "player_threes" && c.gap === 0.9 && c.price === 102, "format C: a prop", JSON.stringify(c));
  const under = one("New Orleans Pelicans margin under 4.5 -112 edge 16.8", nba).picks[0];
  check(under?.outcome === "Memphis Grizzlies" && under.point === -4.5 && under.marketKey === "spreads", "a margin under is the other team's side of the spread", JSON.stringify(under));
  const over = one("Memphis Grizzlies margin over -4.5 -112 edge 16.8", nba).picks[0];
  check(over?.outcome === "Memphis Grizzlies" && over.point === -4.5, "a margin over is that team's own spread", JSON.stringify(over));
  const ml = one("Memphis Grizzlies -176 edge 22.4", nba).picks[0];
  check(ml?.marketKey === "h2h" && ml.point === null && ml.gap === null, "a bare team and price is its moneyline", JSON.stringify(ml));
  const phi = "Denver Nuggets @ Philadelphia 76ers  7:10 PM EST";
  const dog = one("Philadelphia 76ers spread 1.6 vs -6.5 -110 EDGE=+26.6", phi).picks[0];
  check(dog?.outcome === "Philadelphia 76ers" && dog.point === 6.5 && dog.gap === 8.1 && dog.projection === 1.6, "a predicted margin against the market's is that team with the points", JSON.stringify(dog));
  const fav = one("Philadelphia 76ers margin 9 vs 4.5 Under -110 EDGE=1", phi).picks[0];
  check(fav?.outcome === "Denver Nuggets" && fav.point === 4.5, "and under it is the other team's side", JSON.stringify(fav));
  const flipped = one("Philadelphia 76ers margin over -11.5 -106 edge 32.4", phi).picks[0];
  check(flipped?.gap === null && sizeOf(flipped) === null && /worth 9\.4 points/.test(flipped.check), "a December spread edge isn't trusted, and what it's worth is said", flipped?.check);
  check(/other side is better, by 3/.test(one("Philadelphia 76ers margin over -11.5 -106 edge 20", phi).picks[0]?.check), "including when it's worth the other side");
  check(one("Philadelphia 76ers win -355 1358/2324 EDGE=-25.7", phi).picks.length === 1 && one("Tyrese Maxey (PHI) points 20.2 vs 24.5 Under -125 110/127 EDGE=+26.5", phi).picks[0]?.gap === 4.3, "a model's tally is read past");
  check(one("Philadelphia 76ers spread Under 9.5 -106 EDGE=15", phi).picks[0]?.outcome === "Denver Nuggets", "spread with a side reads like margin with one");
  const size = (line) => sizeOf(one(line, nba).picks[0]);
  check(size("Zach Edey rebounds under 8.5 -110 edge 4.5") > size("Zach Edey steals over 0.5 -110 edge 0.4"), "a small line isn't a big call just for being small");
  check(one("Zach Edey dunks over 22.5", nba).unparsed.length === 1, "a wording nobody knows is reported, not dropped");
  check(one("Memphis Grizzlies 114.2", nba).projections.length === 1, "a projected score is not a pick, nor an unread line");
  const two = parseSheets(`BUF @ ATL  7:00 PM ET\nP\n  James Cook rushing yards over 60.5 -110 edge 5\n${nba}\nP\n  Zach Edey points over 9.5 -110 edge 2`).sheets;
  check(two.length === 2 && two[0].league === "NFL" && two[1].league === "NBA", "two sheets in one paste, each in its own league");
  check(parseSheets("CLE @ CHA\n  Zach Edey points over 9.5 -110 edge 2", "oobeebets NBA slate CLE at CHA.txt").sheets[0]?.home === "Charlotte Hornets", "abbreviations read through the file name's league");
  check(parseSheets("hello").errors.length === 1, "text that is no sheet says so");

  // The structured format, tested through the files Kashi is given.
  const kashi = (f) => readFileSync(new URL(`../docs/kashi/${f}`, import.meta.url), "utf8");
  const csv = kashi("example.csv");
  const good = parseSheets(csv, "example.csv");
  const allen = good.sheets[0]?.picks.find((p) => p.player === "Jarrett Allen");
  check(good.errors.length === 0 && good.sheets.length === 2 && good.sheets[0].gameDate === "2026-12-23" && good.sheets[0].picks.length === 5, "the example CSV reads, one sheet a game", good.errors.join(" "));
  check(allen?.prob === 61 && allen.gap === 1.1 && allen.probAt["6.5"] === 74, "a structured prop keeps its chance, gap and other lines", JSON.stringify(allen));
  const knicks = good.sheets[0]?.picks.find((p) => p.marketKey === "spreads");
  check(knicks?.outcome === "New York Knicks" && knicks.point === 2.5 && knicks.gap === 3.6, "a structured spread is the picked team's", JSON.stringify(knicks));
  const guide = kashi("FORMAT.md");
  check(parseSheets(/```json\n([\s\S]*?)```/.exec(guide)[1]).sheets.length === 1, "the guide's JSON example reads");
  check([...SHEET_COLUMNS, ...Object.keys(SHEET_MARKETS)].every((k) => guide.includes(`\`${k}\``)), "the guide names every field and market");
  check(parseSheets(csv.replaceAll(",", "\t")).sheets.length === 2, "rows copied from a spreadsheet read too");
  const refuses = (from, to, why) => {
    const r = parseSheets(csv.replace(from, to), "x.csv");
    check(r.sheets.length === 0 && r.errors.some((e) => why.test(e)), `refused whole: ${to}`, r.errors.join(" "));
  };
  check(parseSheets(csv.replace("Allen,over", "Allen,ovr")).errors.length === 2, "one mistake is reported once, without a second guess at the rest of the bet");
  refuses(",0.61,", ",61,", /^Row 5: probability .*0\.61/);
  refuses("Allen,over", "Allen,ovr", /^Row 5: side/);
  refuses("8.5:0.47", "8.5:0.9", /^Row 5: alternates should fall/);
  refuses("probability", "probabilty", /and 6 more: there's no field called "probabilty"/);
  refuses("NYK,CLE,total", "NYK,CLX,total", /^Row 4: home "CLX"/);

  check(Math.abs(impliedPct(-210) - 67.74) < 0.01 && Math.abs(impliedPct(110) - 47.62) < 0.01, "implied chance from American odds");
  check(Math.abs(modelPctAt(60, -110, -110) - 60) < 1e-9, "the model's chance doesn't move when the price doesn't");
  check(modelPctAt(60, -110, -250) > 75 && modelPctAt(60, -110, -250) < 85, "an easier line raises the model's chance");
  check(modelPctAt(60, -110, -250, 71) === 71, "the model's own chance at a line beats the estimate");
  check(modelPctAt(null, -110, -250) === null, "no probability on the sheet, none invented");
  check(Math.abs(evPct(50, 100)) < 1e-9, "a coin flip at evens is worth nothing");
  check(gapAt(1, "Over", 6.5, 5.5) === 2 && gapAt(1, "Under", 6.5, 5.5) === 0 && gapAt(3, "Chiefs", -10.5, -7.5) === 6, "moving a line moves the gap the right way");
  check(startRung([{ point: 4.5 }, { point: 5.5 }, { point: 7.5 }], 5.5) === 1 && startRung([], 5.5) === -1, "a row opens on the sheet's number");
  check(gradeSheetProp({ marketKey: "player_rebounds", outcome: "Under", point: 6.5 }, { reb: 5 })?.status === "won", "an NBA prop grades from its box score");
  check(gradeSheetProp({ marketKey: "player_rebounds", outcome: "Under", point: 6.5 }, { pts: 5 }) === null, "a box score without the stat decides nothing");
}

console.log("\nNewsletter mirror rules (lib/newsletter-plan.ts)");
{
  const at = new Date("2026-10-18T00:00:00Z");
  const plan = planNewsletterSync(
    [
      { email: "new@x.com", mirroredAt: null },
      { email: "Left@x.com", mirroredAt: at },
      { email: "rejoined@x.com", mirroredAt: null },
      { email: "outside@x.com", mirroredAt: at },
      { email: "imported@x.com", mirroredAt: null },
      { email: "settled@x.com", mirroredAt: at },
    ],
    [
      { email: "left@x.com", unsubscribed: true },
      { email: "rejoined@x.com", unsubscribed: true },
      { email: "outside@x.com", unsubscribed: false },
      { email: "imported@x.com", unsubscribed: false },
      { email: "settled@x.com", unsubscribed: false },
      { email: "account-holder@x.com", unsubscribed: false },
    ],
    new Set(["imported@x.com", "settled@x.com", "account-holder@x.com"]),
  );
  check(plan.create.join() === "new@x.com", "a confirmed address with no contact is created");
  check(plan.remove.join() === "left@x.com", "one mirrored, then unsubscribed at Resend, comes off the waitlist");
  check(plan.resubscribe.join() === "rejoined@x.com", "one confirmed again since is re-subscribed, not removed");
  check(plan.addToSegment.join() === "outside@x.com", "a subscribed contact outside the segment is added to it");
  check(plan.markMirrored.join() === "imported@x.com", "one already right at Resend is only marked");
  check(!JSON.stringify(plan).includes("settled@") && !JSON.stringify(plan).includes("account-holder@"), "nothing else is touched");
}

console.log("\nPlayer props graded from box scores");

{
  const g = (marketKey, outcome, point, stats) => gradeProp({ marketKey, outcome, point }, stats)?.status ?? null;
  check(g("player_pass_yds", "Over", 249.5, { pass_yds: 287 }) === "won", "over passing yards, cleared");
  check(g("player_pass_yds", "Under", 249.5, { pass_yds: 287 }) === "lost", "under passing yards, cleared");
  check(g("player_receptions", "Over", 5, { rec: 5 }) === "push", "a whole-number line hit exactly pushes");
  check(g("player_receptions", "Over", 4.5, {}) === "lost", "no catches in the box score counts as zero");
  check(g("player_anytime_td", "Yes", null, { rec_td: 1 }) === "won", "anytime TD on a receiving score");
  check(g("player_anytime_td", "Yes", null, { rush_td: 0, rec_td: 0 }) === "lost", "anytime TD, kept out of the end zone");
  check(g("player_anytime_td", "No", null, { rush_td: 2 }) === "lost", "no-TD side loses on a score");
  check(g("player_pass_tds", "Over", 1.5, { pass_td: 1, rush_td: 1 }) === "lost", "a rushing TD doesn't count as a passing one");
  check(g("player_pass_yds", "Over", null, { pass_yds: 300 }) === null, "a prop with no line is left for an admin");
  check(g("player_pass_completions", "Over", 22.5, { pass_cmp: 24 }) === "won", "over completions, cleared");
  check(g("player_rush_attempts", "Over", 17.5, { rush_att: 18, rush_yds: 64 }) === "won", "over carries, graded on attempts not yards");
  check(g("player_rush_attempts", "Under", 17.5, {}) === "won", "no carries in the box score counts as zero");
  check(g("player_kicking_points", "Over", 7.5, { fgm: 2, xpm: 2 }) === "won", "kicking points = 3 a field goal + extra points");
  check(g("player_kicking_points", "Under", 7.5, { fgm: 2 }) === null, "kicking points without extra points are left for an admin");
  check(g("player_tackles", "Over", 5.5, { tkl: 9 }) === null, "a market it doesn't know is left for an admin");

  check(playerKey("A.J. Brown") === playerKey("AJ Brown"), "initials match with or without dots");
  check(playerKey("Marvin Harrison Jr.") === playerKey("Marvin Harrison"), "suffixes don't stop a match");
  check(playerKey("Amon-Ra St. Brown") === playerKey("Amon-Ra St Brown"), "hyphens and abbreviations match");
  check(playerKey("Josh Allen") === playerKey("Josh Allen"), "the same name is the same key (team decides the rest)");
  check(Object.keys(NFL_TEAM_ABBR).length === 32 && new Set(Object.values(NFL_TEAM_ABBR)).size === 32, "all 32 NFL teams map to a distinct abbreviation");
}

/* ------------------------------------------------ 3a. NFL and NBA together */

console.log("\nNFL and NBA together");

{
  // The menu: every feed league has its pill, its feed config and a scores key.
  check(SPORT_FILTERS.map((f) => f.key).join() === "nfl,nba", "the sport pills are NFL then NBA");
  check(ONLY_SPORT === null, "with two sports there is an All view, not a default sport");
  check(sportFilterFromParam(undefined) === null && sportFilterFromParam("zzz") === null, "no or unknown ?sport= means All");
  check(sportFilterFromParam("nba")?.league === "NBA", "?sport=nba is the NBA filter");
  for (const league of FEED_LEAGUES) {
    const filter = SPORT_FILTERS.find((f) => f.league === league);
    check(filter && filter.sport === LEAGUE_CONFIG[league].sport, `${league}: its pill and its feed config agree on the sport`);
    check(Boolean(SCORES_SPORT_KEYS[league]) && SCORES_SPORT_KEYS[league] === LEAGUE_CONFIG[league].sportKey, `${league}: scores come from the same provider sport as its odds`);
  }

  // Every prop market a league asks the provider for has a name on a card, and
  // each alternate is a ladder for a market the league really offers.
  for (const league of FEED_LEAGUES) {
    const { propMarkets, altPropMarkets } = LEAGUE_CONFIG[league];
    const unnamed = propMarkets.filter((m) => !PROP_LABELS[m]);
    check(unnamed.length === 0, `${league}: every prop market has a label`, unnamed.join());
    const orphan = altPropMarkets.filter((m) => !propMarkets.includes(baseMarket(m)));
    check(orphan.length === 0, `${league}: every alternate belongs to a main market`, orphan.join());
  }
  // No market key is two leagues' at once: grading and props loading read the
  // key alone, so a shared one would be graded as the wrong sport.
  const keys = FEED_LEAGUES.flatMap((l) => LEAGUE_CONFIG[l].propMarkets);
  check(new Set(keys).size === keys.length, "no prop market is shared between leagues");

  // The card reads like the NFL's: player, side, number, stat.
  check(lineLabel({ marketKey: "player_points", outcome: "Over", player: "Nikola Jokic", point: 27.5 }) === "Nikola Jokic Over 27.5 Points", "an NBA points prop reads as a sentence");
  check(
    lineLabel({ marketKey: "player_points_rebounds_assists_alternate", outcome: "Under", player: "Luka Doncic", point: 50.5 }) === "Luka Doncic Under 50.5 Pts + Reb + Ast",
    "an NBA alternate line reads as its base market",
  );

  // Game bets grade from the final score like any league's; overtime is part
  // of the score, and a basketball game cannot tie.
  const game = { homeTeam: "Boston Celtics", awayTeam: "Miami Heat", homeScore: 118, awayScore: 112 };
  const grade = (marketKey, outcome, point) => gradeLine({ marketKey, outcome, player: null, point }, game);
  check(grade("h2h", "Boston Celtics", null) === "won" && grade("h2h", "Miami Heat", null) === "lost", "NBA moneyline");
  check(grade("spreads", "Miami Heat", 6.5) === "won" && grade("spreads", "Boston Celtics", -6.5) === "lost", "NBA spread, graded on the margin");
  check(grade("spreads", "Boston Celtics", -6) === "push", "an NBA spread landing on the number pushes");
  check(grade("totals", "Over", 229.5) === "won" && grade("totals", "Under", 229.5) === "lost", "NBA total over/under");
  check(grade("totals", "Over", 230) === "push", "an NBA total landing on the number pushes");
  check(
    gradeProp({ marketKey: "player_points", outcome: "Over", point: 24.5 }, { pts: 31 }) === null,
    "NBA player props are left for an admin until box-score grading exists",
  );

  // A pill matches on league: an NBA pick is not under NFL, and the reverse.
  const nbaPick = { sport: "basketball", league: "NBA" };
  const nflPick = { sport: "football", league: "NFL" };
  check(matchesSportFilter(sportFilterFromParam("nba"), nbaPick) && !matchesSportFilter(sportFilterFromParam("nba"), nflPick), "the NBA pill holds NBA picks only");
  check(matchesSportFilter(sportFilterFromParam("nfl"), nflPick) && !matchesSportFilter(sportFilterFromParam("nfl"), nbaPick), "the NFL pill holds NFL picks only");
  check(matchesSportFilter(null, nbaPick) && matchesSportFilter(null, nflPick), "All holds both");
}

/* ------------------------------------------------------ 3b. the role model */

console.log("\nRole model");

{
  const roles = await sql`
    select enumlabel from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'role' order by e.enumsortorder
  `;
  const labels = roles.map((r) => r.enumlabel);
  check(
    labels.length === 2 && labels.includes("user") && labels.includes("admin"),
    "role enum is exactly user + admin",
    labels.join(","),
  );
  check(!labels.includes("owner"), "owner is gone from the enum");

  // Plural admins are the point of the change, so prove the model allows it
  // rather than trusting that dropping the enum value was enough.
  const [{ id: extraId }] = await sql`
    insert into users (email, password_hash, role, username)
    values (${"second-admin@example.com"}, ${"x"}, 'admin', 't_' || substr(md5(random()::text), 1, 12)) returning id
  `;
  const [{ n }] = await sql`select count(*)::int as n from users where role = 'admin'`;
  check(n >= 2, "more than one admin can exist at once", `admins=${n}`);
  await sql`delete from users where id = ${extraId}`;
}

/* ---------------------------------------------------------- 4. expired session */

console.log("\nSession handling");

{
  const [user] = await sql`select id from users where email = ${TESTER_EMAIL}`;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await sql`
    insert into sessions (user_id, token_hash, expires_at)
    values (${user.id}, ${tokenHash}, ${new Date(Date.now() - 1000)})
  `;
  const expired = await fetch(`${APP_URL}/picks`, {
    headers: { cookie: `oobee_session=${token}` },
    redirect: "manual",
  });
  const expiredResult = redirectsToLogin(expired);
  check(expiredResult.ok, "expired session is gated", `-> ${expired.status} ${expiredResult.location}`);
  await sql`delete from sessions where token_hash = ${tokenHash}`;

  const garbage = await fetch(`${APP_URL}/picks`, {
    headers: { cookie: "oobee_session=not-a-real-token" },
    redirect: "manual",
  });
  const garbageResult = redirectsToLogin(garbage);
  check(garbageResult.ok, "forged cookie is rejected, gated", `-> ${garbage.status} ${garbageResult.location}`);
}

/* ------------------------------------------------------- 5. follow tracking */

console.log("\nFollow tracking (\"I took this bet\")");

// Set inside the block, read after teardown: the cascade is only observable
// once the pick it hangs off has actually been deleted.
let followedPickId = null;

{
  // The window rule, called directly. This is the only thing standing between
  // a dataset of pre-kick-off decisions and one a tester can edit after the
  // final whistle, so it is asserted against the app's own function rather
  // than re-described here.
  const ahead = new Date(Date.now() + 3600_000);
  const behind = new Date(Date.now() - 3600_000);

  check(
    followWindowOpen({ startsAt: ahead, status: "pending" }),
    "pending pick before kick-off is open",
  );
  check(
    !followWindowOpen({ startsAt: behind, status: "pending" }),
    "pending pick after kick-off is closed",
  );
  for (const status of ["won", "lost", "push", "void"]) {
    check(
      !followWindowOpen({ startsAt: ahead, status }),
      `${status} pick is closed even before kick-off`,
    );
  }
  check(
    Number(FOLLOW_STAKE_UNITS) === 1,
    "users' record is flat-staked at one unit",
    `FOLLOW_STAKE_UNITS=${FOLLOW_STAKE_UNITS}`,
  );

  // A pending pick from the fixture slate to hang rows off.
  const [pick] = await sql`
    select id from picks
    where slate_date = ${today} and status = 'pending'
    order by rank limit 1
  `;
  const [tester] = await sql`select id from users where email = ${TESTER_EMAIL}`;
  const [adminRow] = await sql`select id from users where email = ${ADMIN_EMAIL}`;

  // One row per tester per pick. Without this the same tap landing twice —
  // a double click, two tabs — would count the bet twice in every figure.
  await sql`insert into pick_follows (user_id, pick_id) values (${tester.id}, ${pick.id})`;
  await sql`
    insert into pick_follows (user_id, pick_id) values (${tester.id}, ${pick.id})
    on conflict do nothing
  `;
  const [{ n: dupes }] = await sql`
    select count(*)::int as n from pick_follows
    where user_id = ${tester.id} and pick_id = ${pick.id}
  `;
  check(dupes === 1, "a pick cannot be followed twice by one tester", `rows=${dupes}`);

  // Admin ticks are product use, not evidence. Mirrors the cohort join in
  // getFollowAnalytics / getSlateTakeRates — if these two disagree, the admin
  // report quietly counts the operator as a tester.
  await sql`insert into pick_follows (user_id, pick_id) values (${adminRow.id}, ${pick.id})`;
  const [{ n: all }] = await sql`
    select count(*)::int as n from pick_follows where pick_id = ${pick.id}
  `;
  const [{ n: cohort }] = await sql`
    select count(u.id)::int as n from pick_follows f
    join users u on u.id = f.user_id and u.role = 'user'
    where f.pick_id = ${pick.id}
  `;
  check(
    all === 2 && cohort === 1,
    "an admin's own follow is outside the tester cohort",
    `rows=${all} cohort=${cohort}`,
  );

  // Unchecking is a delete — absence is the "no", so there is no tombstone to
  // leave behind and nothing for the analytics to have to filter out.
  await sql`
    delete from pick_follows where user_id = ${tester.id} and pick_id = ${pick.id}
  `;
  const [{ n: afterUncheck }] = await sql`
    select count(*)::int as n from pick_follows
    where user_id = ${tester.id} and pick_id = ${pick.id}
  `;
  check(afterUncheck === 0, "unchecking removes the row", `rows=${afterUncheck}`);

  // Both foreign keys cascade. A follow pointing at a deleted pick, or a
  // deleted account, would be a row the analytics joins away silently — a
  // count that drifts from the truth with no error anywhere.
  const [throwaway] = await sql`
    insert into users (email, password_hash, role, username)
    values (${"fixture-follower@oobeebets.test"}, ${"x"}, 'user', 't_' || substr(md5(random()::text), 1, 12))
    on conflict (email) do update set role = 'user'
    returning id
  `;
  await sql`insert into pick_follows (user_id, pick_id) values (${throwaway.id}, ${pick.id})`;
  await sql`delete from users where id = ${throwaway.id}`;
  const [{ n: afterUserDelete }] = await sql`
    select count(*)::int as n from pick_follows where user_id = ${throwaway.id}
  `;
  check(afterUserDelete === 0, "deleting an account takes its follows", `rows=${afterUserDelete}`);

  // The admin row is still on `pick`, deliberately: teardown has to take it.
  const [{ n: beforeSlateDrop }] = await sql`
    select count(*)::int as n from pick_follows where pick_id = ${pick.id}
  `;
  check(beforeSlateDrop === 1, "follow survives until its pick does not", `rows=${beforeSlateDrop}`);
  followedPickId = pick.id;
}

/* --------------------------------------------------------------- 6. parlays */

console.log("\nParlays");

{
  const [tester] = await sql`select id from users where email = ${TESTER_EMAIL}`;
  const legs = await sql`
    select id, price from picks
    where slate_date = ${today} and status = 'pending' and starts_at > now()
    order by rank limit 3
  `;

  // A parlay is its legs. The database stores no grade, so the only way the
  // board and a tester's record can agree is by both deriving it -- asserted
  // here against the app's own function rather than restated.
  check(
    parlayStatus([{ price: -110, status: "won" }, { price: -110, status: "lost" }]) === "lost",
    "one lost leg sinks the ticket",
  );
  check(
    parlayPrice([{ price: -110, status: "won" }, { price: -110, status: "push" }]) === -110,
    "a pushed leg drops out and the rest reprice",
  );
  check(combineOdds([-110, -110, -110]) === 596, "three -110 legs price at +596");
  check(combineOdds([100, 100]) === 300, "two coin-flips price at +300");
  check(combineOdds([]) === null, "no legs has no price (never a free bet)");

  // The conversion underneath it has to be lossless, or every parlay price on
  // the site is quietly wrong. -100 is the one exception and is checked as the
  // normalisation it is, not waved through.
  const roundTripFailures = [];
  for (let price = -2000; price <= 2000; price++) {
    if (price > -100 && price < 100) continue;
    if (price === -100) continue;
    if (decimalToAmerican(americanToDecimal(price)) !== price) roundTripFailures.push(price);
  }
  check(
    roundTripFailures.length === 0,
    "every legal price round-trips through decimal",
    roundTripFailures.length ? `broken=${roundTripFailures.slice(0, 5).join(",")}` : "",
  );
  check(
    decimalToAmerican(americanToDecimal(-100)) === 100,
    "-100 normalises to +100 — the same bet at evens",
  );

  // A ticket where every leg is no-action is void, not a winner. Getting this
  // backwards would pay out on parlays that never ran.
  check(
    parlayStatus([{ price: -110, status: "push" }, { price: -110, status: "void" }]) === "void",
    "a ticket of pushes and voids is void, not won",
  );
  check(
    parlayStatus([{ price: -110, status: "lost" }, { price: -110, status: "pending" }]) === "lost",
    "a lost leg settles the ticket without waiting for the rest",
  );
  check(
    parlayProfit([{ price: 100, status: "won" }, { price: 100, status: "won" }], 1) === 3,
    "+100 twice at 1u pays +3.00u",
  );
  check(
    parlayProfit([{ price: -110, status: "push" }, { price: -110, status: "void" }], 1) === 0,
    "a void ticket pays nothing and costs nothing",
  );

  // The window shuts on the earliest leg, so nothing can be bolted onto a
  // game already in progress.
  const soon = new Date(Date.now() + 3600_000);
  const gone = new Date(Date.now() - 3600_000);
  check(
    parlayWindowOpen([{ startsAt: soon, status: "pending" }, { startsAt: soon, status: "pending" }]),
    "every leg ahead of kick-off -> open",
  );
  check(
    !parlayWindowOpen([{ startsAt: gone, status: "pending" }, { startsAt: soon, status: "pending" }]),
    "one leg under way -> closed, so nothing attaches to a winner",
  );

  const [{ no_status: noStatus }] = await sql`
    select count(*)::int as no_status from information_schema.columns
    where table_name = 'parlays' and column_name in ('status', 'settled_at')
  `;
  check(noStatus === 0, "parlays table stores no grade at all", `grade columns=${noStatus}`);

  // A tester's parlay.
  const [built] = await sql`
    insert into parlays (owner_id, slate_date) values (${tester.id}, ${today}) returning id
  `;
  await sql`
    insert into parlay_legs (parlay_id, pick_id)
    select ${built.id}, id from picks where id = any(${legs.map((l) => l.id)})
  `;
  const [{ n: legCount }] = await sql`
    select count(*)::int as n from parlay_legs where parlay_id = ${built.id}
  `;
  check(legCount === legs.length, "legs attach to the parlay", `legs=${legCount}`);

  // The same pick twice would square its odds and invent money no book pays.
  let dupeRejected = false;
  try {
    await sql`insert into parlay_legs (parlay_id, pick_id) values (${built.id}, ${legs[0].id})`;
  } catch {
    dupeRejected = true;
  }
  check(dupeRejected, "a pick cannot be a leg of the same parlay twice");

  // A tester's parlay is never ranked, so it can never land on Oobee's board.
  let rankedUserRejected = false;
  try {
    await sql`update parlays set rank = 1 where id = ${built.id}`;
  } catch {
    rankedUserRejected = true;
  }
  check(rankedUserRejected, "a tester's parlay cannot be given a board rank");

  // ...and Oobee's must be ranked, by the same constraint read the other way.
  let unrankedOobeeRejected = false;
  try {
    await sql`insert into parlays (owner_id, slate_date) values (null, ${today})`;
  } catch {
    unrankedOobeeRejected = true;
  }
  check(unrankedOobeeRejected, "one of Oobee's parlays cannot be unranked");

  // Rank 1 is unique among Oobee's only -- which is what lets every tester
  // hold an unranked ticket on the same day.
  const [oobee1] = await sql`
    insert into parlays (owner_id, slate_date, rank) values (null, ${today}, 1) returning id
  `;
  let dupeRankRejected = false;
  try {
    await sql`insert into parlays (owner_id, slate_date, rank) values (null, ${today}, 1)`;
  } catch {
    dupeRankRejected = true;
  }
  check(dupeRankRejected, "two of Oobee's parlays cannot share a rank");

  const [second] = await sql`
    insert into parlays (owner_id, slate_date) values (${tester.id}, ${today}) returning id
  `;
  check(Boolean(second), "testers can each hold an unranked parlay the same day");

  check(
    MIN_PARLAY_LEGS === 2 && MAX_PARLAY_LEGS === 10,
    "leg bounds are the ones the UI enforces",
    `${MIN_PARLAY_LEGS}..${MAX_PARLAY_LEGS}`,
  );

  // Deleting a leg's pick must take the leg with it: a leg pointing at nothing
  // would silently reprice every parlay containing it.
  await sql`delete from picks where id = ${legs[0].id}`;
  const [{ n: afterPickDelete }] = await sql`
    select count(*)::int as n from parlay_legs where pick_id = ${legs[0].id}
  `;
  check(afterPickDelete === 0, "deleting a pick takes the legs pointing at it", `rows=${afterPickDelete}`);

  await sql`delete from parlays where id = any(${[built.id, oobee1.id, second.id]})`;
}

/* -------------------------------------------------------------- 7. players */

console.log("\nPlayers");

{
  for (const route of ["/players", "/players/nfl/fx-1"]) {
    const res = await fetch(`${APP_URL}${route}`, { redirect: "manual" });
    const { ok, location } = redirectsToLogin(res);
    check(ok, `(anonymous) ${route} is gated`, `-> ${res.status} ${location}`);
  }

  // The catalog and the mapper agree: every column a table shows, sorts by or
  // qualifies on is a key the mapper writes — so no column reads "—" for
  // everyone because of a typo on one side. A row whose every field is 1
  // stands in for the provider.
  const any = (known = {}) => new Proxy(known, { get: (t, k) => (k in t ? t[k] : 1) });
  const game = { id: 1, date: "2025-01-01T00:00:00Z", home_team_id: 1, visitor_team_id: 2, home_team: { id: 1 }, visitor_team: { id: 2 }, away_team: { id: 2 } };
  const keysOf = (...rows) => new Set(rows.flatMap((r) => Object.keys(r?.stats ?? {})));
  const season = {
    NBA: keysOf(nbaSeasonRow(any({ player: { id: 1 }, stats: any() }))),
    NFL: keysOf(nflSeasonRow(any({ player: { id: 1 } }), "X")),
    MLB: keysOf(mlbSeasonRow(any({ player: { id: 1 } }), new Map())),
    NHL: keysOf(
      ...["C", "G"].map((position) =>
        nhlSeasonRow({ id: "1", name: "x", position, teamAbbr: null }, NHL_STAT_NAMES.map((name) => ({ name, value: 1 }))),
      ),
    ),
  };
  const games = {
    NBA: keysOf(nbaGameRow(any({ game, team: { id: 1 } }), new Map())),
    NFL: keysOf(nflGameRow(any({ game, team: { id: 1 } }))),
    MLB: keysOf(mlbGameRow(any({ game_id: 1, team: { id: 1 } }), new Map([[1, { id: 1, date: game.date, season: 2025 }]]))),
    NHL: keysOf(nhlGameRow(any({ game: { ...game, start_time_utc: game.date }, team: { id: 1 } }))),
  };
  // Every league the catalog defines, not just the ones switched on, so a
  // league comes back ready.
  for (const cfg of Object.values(LEAGUE_BY_NAME)) {
    const wanted = cfg.categories.flatMap((c) => [...c.columns.map((x) => x.key), c.sort, c.has, c.qualify.key, ...c.headline]);
    const missing = [...new Set(wanted.filter((k) => !season[cfg.league].has(k)))];
    check(missing.length === 0, `${cfg.league} table columns come from the feed`, missing.length ? `missing: ${missing}` : "");
    const gameMissing = [...new Set(cfg.categories.flatMap((c) => c.gameColumns.map((x) => x.key)).filter((k) => !games[cfg.league].has(k)))];
    check(gameMissing.length === 0, `${cfg.league} game-log columns come from the feed`, gameMissing.length ? `missing: ${gameMissing}` : "");
  }

  // The pages, against an invented season (fixtures.mjs).
  await seedStatsFixture(sql);
  const { token, cleanup } = await sessionFor(TESTER_EMAIL);
  const get = (path) => fetch(`${APP_URL}${path}`, { headers: { cookie: `oobee_session=${token}` }, redirect: "manual" });
  const base = `/players?sport=nfl&season=${STATS_SEASON}`;
  const has = (html, n) => html.includes(`Fixture Player ${String(n).padStart(2, "0")}`);

  let res = await get(base);
  let html = await res.text();
  check(res.status === 200 && has(html, 1) && !has(html, 55), "qualified table leaves out short samples", `-> ${res.status}`);

  html = await (await get(`${base}&all=1`)).text();
  check(has(html, 50) && !has(html, 51), "All players: first 50 rows, the rest left to scroll");

  html = await (await get(`${base}&all=1&sort=pass_yds&dir=asc`)).text();
  check(html.indexOf("Fixture Player 60") >= 0 && html.indexOf("Fixture Player 60") < html.indexOf("Fixture Player 59"), "sorting ascending puts the fewest yards first");

  html = await (await get(`${base}&q=Player%2007`)).text();
  check(has(html, 7) && !has(html, 8), "search narrows the table");

  res = await get("/players?sport=zzz&season=abc&cat=nope&sort=x%27%3Bdrop&dir=sideways&type=bad&q=%25_");
  check(res.status === 200, "unknown params fall back to defaults", `-> ${res.status}`);

  res = await get(`/players/nfl/fx-1?season=${STATS_SEASON}`);
  html = await res.text();
  check(res.status === 200 && has(html, 1) && html.includes("Game log") && html.includes("OPP"), "player page: seasons and game log", `-> ${res.status}`);

  // NFL only: the other leagues' pages are gone, not just unlinked.
  for (const path of ["/players/nfl/no-such-player", "/players/zzz/fx-1", "/players/nba/fx-1"]) {
    res = await get(path);
    check(res.status === 404, `${path} is a 404`, `-> ${res.status}`);
  }

  await cleanup();
  await dropStatsFixture(sql);
}

/* --------------------------------------------------------- 8. post counters */

console.log("\nPost counters");

{
  // Likes, replies and reposts are kept on the post by triggers (migration
  // 0027); For you ranks by them, so they must never drift from the rows.
  const [tester] = await sql`select id from users where email = ${TESTER_EMAIL}`;
  const [admin] = await sql`select id from users where email = ${ADMIN_EMAIL}`;
  const [post] = await sql`insert into posts (author_id, body) values (${admin.id}, 'verify counters') returning id`;
  const counts = async () => (await sql`select like_count, reply_count, repost_count from posts where id = ${post.id}`)[0];

  await sql`insert into post_likes (user_id, post_id) values (${tester.id}, ${post.id})`;
  await sql`insert into post_likes (user_id, post_id) values (${tester.id}, ${post.id}) on conflict do nothing`;
  await sql`insert into post_reposts (user_id, post_id) values (${tester.id}, ${post.id})`;
  const [reply] = await sql`insert into posts (author_id, parent_id, body) values (${tester.id}, ${post.id}, 'a reply') returning id`;
  let c = await counts();
  check(c.like_count === 1 && c.reply_count === 1 && c.repost_count === 1, "a like, a reply and a repost are counted once each", JSON.stringify(c));

  await sql`delete from post_likes where post_id = ${post.id}`;
  await sql`delete from post_reposts where post_id = ${post.id}`;
  await sql`delete from posts where id = ${reply.id}`;
  c = await counts();
  check(c.like_count === 0 && c.reply_count === 0 && c.repost_count === 0, "taking them back counts back down", JSON.stringify(c));

  // A reply whose author's account goes: the cascade moves the count too.
  const [gone] = await sql`insert into users (email, password_hash, role, username)
    values ('verify-counter@oobeebets.test', 'x', 'user', 't_' || substr(md5(random()::text), 1, 12)) returning id`;
  await sql`insert into posts (author_id, parent_id, body) values (${gone.id}, ${post.id}, 'leaving')`;
  await sql`insert into post_likes (user_id, post_id) values (${gone.id}, ${post.id})`;
  await sql`delete from users where id = ${gone.id}`;
  c = await counts();
  check(c.like_count === 0 && c.reply_count === 0, "a deleted account's likes and replies come off the counts", JSON.stringify(c));

  await sql`delete from posts where id = ${post.id}`;
}

/* ---------------------------------------------------- 9. admin API keys */

// A key is the admin console over HTTP (lib/admin-api), so the same lines
// hold as for the console itself: only a live admin's key opens it, a cookie
// doesn't, a key opens nothing else, the console's own rules still refuse,
// and everything a key does is on the audit log as its admin, marked with it.

console.log("\nAdmin API keys");

{
  const API = `${APP_URL}/api/admin/v1`;
  const made = [];
  async function makeKey(userId, { expiresAt = null, revokedAt = null } = {}) {
    const token = `oob_admin_${randomBytes(32).toString("base64url")}`;
    const [row] = await sql`
      insert into admin_api_keys (user_id, name, token_hash, hint, expires_at, revoked_at)
      values (${userId}, 'verify', ${createHash("sha256").update(token).digest("hex")}, ${token.slice(0, 14)}, ${expiresAt}, ${revokedAt})
      returning id`;
    made.push(row.id);
    return { token, id: row.id };
  }
  const call = (path, { token, method = "GET", body, headers = {} } = {}) =>
    fetch(`${API}${path}`, {
      method,
      redirect: "manual",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  const [tester] = await sql`select id from users where email = ${TESTER_EMAIL}`;
  const good = await makeKey(admin.id);
  const testerKey = await makeKey(tester.id);
  const revoked = await makeKey(admin.id, { revokedAt: new Date() });
  const expired = await makeKey(admin.id, { expiresAt: new Date(Date.now() - 60_000) });

  check((await call("")).status === 401, "no key is refused");
  check((await call("", { token: "oob_admin_not-a-real-key-at-all" })).status === 401, "an unknown key is refused");
  check((await call("", { token: testerKey.token })).status === 401, "a non-admin's key is refused");
  check((await call("", { token: revoked.token })).status === 401, "a revoked key is refused");
  check((await call("", { token: expired.token })).status === 401, "an expired key is refused");

  // Cookies don't open the API (a page in another tab could drive it), and a
  // key doesn't open the console's pages.
  const s = await sessionFor(ADMIN_EMAIL);
  check(
    (await call("/overview", { headers: { cookie: `oobee_session=${s.token}` } })).status === 401,
    "an admin's session cookie alone doesn't open the API",
  );
  await s.cleanup();
  const page = await fetch(`${APP_URL}/admin`, { headers: { authorization: `Bearer ${good.token}` }, redirect: "manual" });
  check(page.status === 404, "a key doesn't open the console pages", `-> ${page.status}`);

  const cat = await (await call("", { token: good.token })).json();
  const ops = cat.data?.operations ?? [];
  check(cat.ok && ops.length >= 30, "the catalog lists every operation", `n=${ops.length}`);
  check(
    ops.every((o) => o.input?.type === "object" && (o.method === "GET") === (o.kind === "read")),
    "each operation has its parameters' schema and the method for its kind",
  );
  check(
    ["slate.publish", "picks.settle", "users.suspend", "announcements.send"].every((n) => ops.find((o) => o.name === n)?.confirm),
    "public and irreversible operations are marked confirm",
  );

  const ov = await call("/overview", { token: good.token });
  const ovBody = await ov.json();
  check(ov.status === 200 && ovBody.ok && typeof ovBody.data?.badges?.settle === "number", "a read answers", `-> ${ov.status}`);

  // Counted now, not at the top: earlier sections delete fixture picks.
  const [{ n: onSlate }] = await sql`select count(*)::int as n from picks where slate_date = ${today}`;
  const sl = await (await call(`/slate?date=${today}`, { token: good.token })).json();
  check(sl.ok && sl.data.published && sl.data.picks.length === onSlate, "the slate reads as the database has it", `picks=${sl.data?.picks?.length}/${onSlate}`);

  check((await call("/overview", { token: good.token, method: "POST", body: {} })).status === 405, "a read refuses POST");
  check((await call("/picks.feature", { token: good.token })).status === 405, "a write refuses GET");
  check((await call("/no.such.thing", { token: good.token })).status === 404, "an unknown operation is 404");
  const bad = await call("/picks.feature", { token: good.token, method: "POST", body: { pickId: "nope", featured: "yes" } });
  const badBody = await bad.json();
  check(bad.status === 400 && badBody.fieldErrors?.pickId, "parameters are checked against the schema", `-> ${bad.status}`);

  // A real write, through the console's own action, on the audit log as the
  // admin and marked with the key.
  const [pick] = await sql`select id, featured from picks where slate_date = ${today} order by category, rank limit 1`;
  const flip = await call("/picks.feature", { token: good.token, method: "POST", body: { pickId: pick.id, featured: !pick.featured } });
  const [after] = await sql`select featured from picks where id = ${pick.id}`;
  check(flip.status === 200 && after.featured === !pick.featured, "a write does what the console does", `-> ${flip.status}`);
  const [logged] = await sql`
    select actor_id, api_key_id from audit_log
    where entity = 'pick' and entity_id = ${pick.id} order by created_at desc limit 1`;
  check(logged?.actor_id === admin.id && logged?.api_key_id === good.id, "it's logged as the key's admin, marked with the key");
  await call("/picks.feature", { token: good.token, method: "POST", body: { pickId: pick.id, featured: pick.featured } });

  // The console's rules still refuse: the fixture slate is published.
  const del = await call("/picks.delete", { token: good.token, method: "POST", body: { pickId: pick.id } });
  const delBody = await del.json();
  check(del.status === 422 && /published/i.test(delBody.error ?? ""), "the console's own rules refuse with their reason", `-> ${del.status} ${delBody.error ?? ""}`);
  const [still] = await sql`select count(*)::int as n from picks where id = ${pick.id}`;
  check(still.n === 1, "and nothing changed");

  // The user lookup never hands back a password hash.
  const who = await (await call(`/user?email=${encodeURIComponent(ADMIN_EMAIL)}`, { token: good.token })).json();
  check(who.ok && who.data.user.email === ADMIN_EMAIL && !("passwordHash" in who.data.user), "a user reads without their password hash");

  const [{ last_used_at: lastUsed }] = await sql`select last_used_at from admin_api_keys where id = ${good.id}`;
  check(lastUsed !== null, "the key's last use is recorded");

  // The skill: with the key, or signed in as an admin; nobody else.
  const skill = await fetch(`${API}/skill`, { headers: { authorization: `Bearer ${good.token}` } });
  const skillText = await skill.text();
  check(skill.status === 200 && skillText.includes("name: oobee-admin"), "the skill downloads with a key", `-> ${skill.status}`);
  check((await fetch(`${API}/skill`, { redirect: "manual" })).status === 404, "and not anonymously");

  // Demoting an admin revokes their keys, so being made admin again doesn't bring them back.
  const [second] = await sql`
    insert into users (email, password_hash, role, username)
    values ('verify-api-admin@example.com', 'x', 'admin', 't_' || substr(md5(random()::text), 1, 12)) returning id`;
  await ensureTwoFactor(sql, second.id);
  const theirs = await makeKey(second.id);
  check((await call("", { token: theirs.token })).status === 200, "another admin's key works");
  const demote = await call("/users.set_role", { token: good.token, method: "POST", body: { userId: second.id, role: "user" } });
  const [k] = await sql`select revoked_at from admin_api_keys where id = ${theirs.id}`;
  check(demote.status === 200 && k.revoked_at !== null, "demoting them revokes it", `-> ${demote.status}`);
  await sql`update users set role = 'admin' where id = ${second.id}`;
  check((await call("", { token: theirs.token })).status === 401, "and re-promoting doesn't bring it back");
  await sql`delete from users where id = ${second.id}`;

  await sql`delete from audit_log where api_key_id = any(${made}::uuid[])`;
  await sql`delete from admin_api_keys where id = any(${made}::uuid[])`;
}

/* ------------------------------------------------------------ 10. two-factor */

// Admin powers are the admin role *and* two-factor on, checked in getAuth —
// so everything that asks isAdmin (pages, actions, the API) holds the line.
// The sign-in itself, through the browser, is in e2e.mjs.

console.log("\nTwo-factor");

{
  // The codes: RFC 6238's own test vectors (SHA-1, the 20-byte ASCII seed).
  const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));
  const vectors = [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [2000000000, "279037"]];
  check(vectors.every(([t, want]) => codeAt(rfcSecret, Math.floor(t / 30)) === want), "codes match RFC 6238's test vectors");
  const now = Date.now();
  check(
    matchStep(FIXTURE_TOTP_SECRET, codeAt(FIXTURE_TOTP_SECRET, stepAt(now) - 1), now) !== null &&
      matchStep(FIXTURE_TOTP_SECRET, codeAt(FIXTURE_TOTP_SECRET, stepAt(now) - 2), now) === null,
    "a code is good for a step either side of now, no more",
  );

  const email = "verify-2fa-admin@example.com";
  const [acct] = await sql`
    insert into users (email, password_hash, role, username)
    values (${email}, 'x', 'admin', 't_' || substr(md5(random()::text), 1, 12)) returning id`;
  const keyToken = `oob_admin_${randomBytes(32).toString("base64url")}`;
  await sql`insert into admin_api_keys (user_id, name, token_hash, hint)
    values (${acct.id}, 'verify', ${createHash("sha256").update(keyToken).digest("hex")}, ${keyToken.slice(0, 14)})`;
  const viaKey = () => fetch(`${APP_URL}/api/admin/v1`, { headers: { authorization: `Bearer ${keyToken}` } });

  // Without two-factor, an admin is sent to set it up — not into the console, and not a 404.
  const bare = await sessionFor(email);
  const cookie = { cookie: `oobee_session=${bare.token}` };
  for (const route of ["/admin", "/admin/api-keys"]) {
    const res = await fetch(`${APP_URL}${route}`, { headers: cookie, redirect: "manual" });
    const to = res.headers.get("location") ?? "";
    check(res.status >= 300 && res.status < 400 && to.includes("/settings/two-factor"), `an admin without it is sent from ${route} to set it up`, `-> ${res.status} ${to}`);
  }
  const setup = await fetch(`${APP_URL}/settings/two-factor?next=/admin`, { headers: cookie });
  check(setup.status === 200 && (await setup.text()).includes("Admins need two-factor"), "and the setup page says why");
  check((await viaKey()).status === 401, "and their API key is refused");
  await bare.cleanup();

  // On: a session that never passed it is no session at all, whatever made it.
  await ensureTwoFactor(sql, acct.id);
  const half = randomBytes(32).toString("base64url");
  await sql`insert into sessions (user_id, token_hash, expires_at)
    values (${acct.id}, ${createHash("sha256").update(half).digest("hex")}, ${new Date(Date.now() + 3600_000)})`;
  const halfRes = await fetch(`${APP_URL}/admin`, { headers: { cookie: `oobee_session=${half}` }, redirect: "manual" });
  check(halfRes.status === 404, "with it on, a session that skipped the code isn't signed in", `-> ${halfRes.status}`);
  const full = await sessionFor(email);
  const fullRes = await fetch(`${APP_URL}/admin`, { headers: { cookie: `oobee_session=${full.token}` }, redirect: "manual" });
  check(fullRes.status === 200, "one that passed it opens the console", `-> ${fullRes.status}`);
  check((await viaKey()).status === 200, "and the API key works again");
  await full.cleanup();

  // The code step of sign-in only exists while a sign-in is waiting on it.
  const lone = await fetch(`${APP_URL}/login/two-factor`, { redirect: "manual" });
  check(lone.status >= 300 && lone.status < 400 && (lone.headers.get("location") ?? "").endsWith("/login"), "the code page without a sign-in in progress is back to /login", `-> ${lone.status}`);

  await sql`delete from users where id = ${acct.id}`;
}

/* ---------------------------------------------------------------- teardown */

// The fixture slate is removed whether the run passed or failed — leaving a
// board of invented picks behind is exactly what dropping the seed avoided.
await dropSlate(sql, today);
await dropTester(sql, TESTER_EMAIL);
await undoAdminTwoFactor();

// One follow was left pointing at a fixture pick on purpose, and it is checked
// after the slate is gone rather than before: ON DELETE CASCADE is the whole
// reason dropSlate is enough teardown for this table, and a row surviving here
// would mean every later run started against a dirty dataset.
if (followedPickId) {
  const [{ n: left }] = await sql`
    select count(*)::int as n from pick_follows where pick_id = ${followedPickId}
  `;
  check(left === 0, "deleting a pick takes its follows", `rows=${left}`);
}

/* ------------------------------------------------------------------ result */

console.log(
  failures === 0
    ? `\n✓ All checks passed (slate ${today}, ${total} picks: ` +
      pickCategories.map((c) => `${totals[c]} ${c}`).join(", ") +
      `).\n`
    : `\n✗ ${failures} check(s) failed.\n`,
);

await sql.end();
process.exit(failures === 0 ? 0 : 1);
