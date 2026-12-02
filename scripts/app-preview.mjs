/**
 * The homepage hero's app preview: the picks board as a signed-in member sees
 * it, on desktop and on a phone, filled with a sample slate. It builds the
 * slate and a sample member, photographs both, and removes everything again.
 *
 *   public/launch/app-desktop.png   game bets, 1440 × 900 at 2x
 *   public/launch/app-phone.png     player props, 393 × 798 at 3x: an iPhone 15 Pro
 *                                   screen less its 54pt status bar, which the
 *                                   hero's phone draws itself (app-showcase.tsx)
 *
 * Run it against a throwaway database and a server started with billing off,
 * so the whole board shows:
 *
 *   BILLING_ENABLED=0 npm start &
 *   APP_URL=http://localhost:3000 node --env-file-if-exists=.env scripts/app-preview.mjs
 *
 * It refuses if today already has a slate: it would otherwise photograph, and
 * then delete, a real one.
 *
 * The sample is NFL, priced and reasoned in the model's own terms only: no
 * injuries, no claims about how any real team has been playing. Every pick is
 * still to be played, so the images show no results and no record.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import bcrypt from "bcryptjs";
import { chromium } from "playwright";
import { slateDateString } from "../src/lib/slate-date.ts";

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
const OUT = "./public/launch";
const VIEWER = { email: "preview-member@oobeebets.test", username: "samrivera", displayName: "Sam Rivera" };

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const date = slateDateString();

const [existing] = await sql`select 1 from slates where date = ${date}`;
if (existing) {
  console.error(`A slate for ${date} already exists. Run this against a throwaway database.`);
  await sql.end();
  process.exit(1);
}
const [admin] = await sql`select id from users where role = 'admin' order by created_at limit 1`;
if (!admin) {
  console.error("No admin account. Run: npm run db:seed");
  await sql.end();
  process.exit(1);
}

// Kick-offs on the next round hours from now, so every pick is still ahead.
const base = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3_600_000);
const at = (hours, minutes = 0) => new Date(base.getTime() + hours * 3_600_000 + minutes * 60_000);

const GAMES = [
  { event: "Kansas City Chiefs vs Buffalo Bills", market: "spread", selection: "Buffalo Bills -2.5", price: -110, units: "1.50", confidence: 74, ev: 5.8, start: at(0), featured: true,
    reasoning: "The model makes this Buffalo by 4.1. At -2.5 that's the biggest gap between our number and the market on the slate." },
  { event: "Dallas Cowboys vs Philadelphia Eagles", market: "total", selection: "Under 47.5", price: -108, units: "1.25", confidence: 71, ev: 4.9, start: at(0), featured: true,
    reasoning: "Projected total 44.2. Pace and early-down run rates both pull the number down." },
  { event: "Seattle Seahawks vs San Francisco 49ers", market: "moneyline", selection: "San Francisco 49ers ML", price: -145, units: "1.00", confidence: 69, ev: 3.6, start: at(1, 5),
    reasoning: "Priced at -145; the model has it nearer -175." },
  { event: "Green Bay Packers vs Detroit Lions", market: "total", selection: "Over 50.5", price: -112, units: "1.00", confidence: 66, ev: 3.1, start: at(1, 25) },
  { event: "Cincinnati Bengals vs Baltimore Ravens", market: "spread", selection: "Baltimore Ravens -3", price: -105, units: "1.00", confidence: 64, ev: 2.8, start: at(2) },
  { event: "New York Jets vs Miami Dolphins", market: "spread", selection: "New York Jets +6.5", price: -110, units: "0.75", confidence: 61, ev: 2.2, start: at(2, 15) },
  { event: "Denver Broncos vs Los Angeles Chargers", market: "total", selection: "Under 41.5", price: 100, units: "0.75", confidence: 59, ev: 1.9, start: at(3, 5) },
  { event: "Indianapolis Colts vs Houston Texans", market: "moneyline", selection: "Houston Texans ML", price: 120, units: "0.50", confidence: 57, ev: 1.6, start: at(3, 30) },
];
const PROPS = [
  { event: "Kansas City Chiefs vs Buffalo Bills", selection: "Josh Allen OVER 246.5 Passing Yards", price: -115, units: "1.00", confidence: 70, ev: 4.4, start: at(0), featured: true,
    reasoning: "Projected 271 passing yards against the line's 246.5." },
  { event: "Seattle Seahawks vs San Francisco 49ers", selection: "Christian McCaffrey OVER 4.5 Receptions", price: -125, units: "1.00", confidence: 67, ev: 3.5, start: at(1, 5) },
  { event: "Dallas Cowboys vs Philadelphia Eagles", selection: "CeeDee Lamb UNDER 79.5 Receiving Yards", price: -110, units: "1.00", confidence: 63, ev: 2.9, start: at(0) },
  { event: "Cincinnati Bengals vs Baltimore Ravens", selection: "Lamar Jackson OVER 49.5 Rushing Yards", price: -110, units: "0.75", confidence: 61, ev: 2.4, start: at(2) },
  { event: "Green Bay Packers vs Detroit Lions", selection: "Amon-Ra St. Brown OVER 6.5 Receptions", price: 105, units: "0.75", confidence: 58, ev: 2.1, start: at(1, 25) },
];

let viewerId;
try {
  await sql`insert into slates (date, published_at, published_by) values (${date}, now(), ${admin.id})`;
  const rows = [
    ...GAMES.map((g, i) => ({ ...g, category: "game", rank: i + 1 })),
    ...PROPS.map((p, i) => ({ ...p, market: "prop", category: "prop", rank: i + 1 })),
  ];
  for (const p of rows) {
    await sql`
      insert into picks (slate_date, category, rank, featured, sport, league, event, starts_at, market,
                         selection, price, units, confidence, ev_pct, reasoning, status)
      values (${date}, ${p.category}::pick_category, ${p.rank}, ${p.featured ?? false}, 'football'::sport, 'NFL',
              ${p.event}, ${p.start}, ${p.market}::market, ${p.selection}, ${p.price}, ${p.units},
              ${p.confidence}, ${p.ev}, ${p.reasoning ?? null}, 'pending'::pick_status)`;
  }

  const hash = await bcrypt.hash(randomBytes(24).toString("base64url"), 10);
  [{ id: viewerId }] = await sql`
    insert into users (email, password_hash, role, email_verified_at, username, display_name)
    values (${VIEWER.email}, ${hash}, 'user', now(), ${VIEWER.username}, ${VIEWER.displayName})
    on conflict (email) do update set password_hash = ${hash}
    returning id`;
  const token = randomBytes(32).toString("base64url");
  await sql`insert into sessions (user_id, token_hash, expires_at)
            values (${viewerId}, ${createHash("sha256").update(token).digest("hex")}, ${new Date(Date.now() + 3_600_000)})`;

  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const url = new URL(APP_URL);
  const cookie = { name: "oobee_session", value: token, domain: url.hostname, path: "/", httpOnly: true, sameSite: "Lax" };

  // Two different screens, so the pair shows more than one board: game bets
  // on the desktop, player props on the phone.
  for (const shot of [
    { file: "app-desktop.png", path: "/picks", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
    { file: "app-phone.png", path: "/picks?category=prop", viewport: { width: 393, height: 798 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  ]) {
    const { file, path, ...opts } = shot;
    const ctx = await browser.newContext({ ...opts, timezoneId: "America/New_York", locale: "en-US", reducedMotion: "reduce" });
    await ctx.addCookies([cookie]);
    const page = await ctx.newPage();
    await page.goto(`${APP_URL}${path}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/${file}` });
    console.log(`wrote ${OUT}/${file}`);
    await ctx.close();
  }
  await browser.close();
} finally {
  await sql`delete from picks where slate_date = ${date}`;
  await sql`delete from slates where date = ${date}`;
  if (viewerId) await sql`delete from users where id = ${viewerId}`;
  await sql.end();
}
