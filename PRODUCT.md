# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Sports bettors, mostly NFL, who want picks they can check. Before launch, the visitor is someone who heard about oobee bets and is deciding whether to leave an email so they are first through the door.

## Product Purpose

oobee bets publishes sports betting insights produced by the team's own SSA framework. At launch: a paid pick list of the most likely outcomes according to that framework, plus a community where members discuss what has been working for them. Pre-launch, the site's job is to collect waitlist emails (double opt-in, mirrored to Resend) and introduce the team and the services.

## Positioning

The picks come from the SSA framework, a novel framework the team built to handle new types of data for predictive modeling of all kinds. It was not built for sports betting; betting was the first application. Every pick is graded against the real final score, wins and losses both.

## Operating Context

- Next.js 16 App Router on Postgres. The pre-launch homepage is `src/app/(launch)/page.tsx`, wrapped in `PrelaunchChrome` with the `Aurora` background.
- Waitlist sign-up: `JoinWaitlistForm` → `joinWaitlistAction`, protected by spam-guard fields and a signed form token.
- Signed-in visitors are redirected from `/` to `/home`.

## Capabilities and Constraints

- Pre-launch homepage: one page. The email sign-up comes first, followed by About Us and Our Services sections, which a highlighted tab bar can jump between.
- Planned (not live): an oobee chat assistant that learns how a member bets and tailors picks to their tendencies. It must be presented as "in the near future", never as available.
- 21+ only. The site sells information and opinion, not wagers.

## Brand Commitments

- Name is always written in lowercase: "oobee bets" (the domain is oobeebets.com).
- Headline "A public forum, catered to you.", with "A public forum," in white and "catered to you." in brand cyan (#22d3ee). The owner chose it to replace "Every pick we make, settled in public."
- Dark (black) site with cyan as the single brand accent.

## Evidence on Hand

- Origin story (owner-written): Founders Anthony and Kashi walked into Ben's college apartment and showed him the SSA framework. He asked whether they had used it for sports betting; they hadn't, and oobee bets was born.
- Team: Anthony (founder), Kashi (founder), Ben (role to be confirmed). Professional headshots and non-founder bios are still to come. Placeholders only; do not invent bios or roles.
- What SSA stands for, and how the idea came about: not provided yet. Do not invent.
- No testimonials, customer numbers, win rates or press exist yet. Do not fabricate any.

## Product Principles

1. Never claim what isn't real: no invented records, stats, testimonials or team details.
2. Signing up is the page's one goal; everything else supports it.
3. Present future features as future.
4. Responsible gambling copy stays visible.
