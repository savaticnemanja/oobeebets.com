"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The hero's picture of the idea, in two beats.
 *
 * In: a tree of data with the oobee ring as its root. Its leaves are cards
 * from a sports news feed (an injury, the weather, a line move, a stat). As a
 * fresh item lands on a card, the card sends it down its branch into the ring,
 * and a meter inside the ring fills with each arrival.
 *
 * Out: with everything ingested, the ring tightens and throws one result out
 * along its own branch, into the one sector the feed leaves empty, as a
 * "most likely" card. The next loop clears it and starts over with new items.
 *
 * Feed items and results are illustrative and deliberately generic: positions,
 * not players; no teams. Nothing here should read as a real report or pick.
 *
 * Layout is a radial tree placed by hand: four limbs of uneven size (one card,
 * three, three, two), cards at irregular angles and distances, each on its own
 * second branch, some with a twig beside it. Server and client compute the
 * same tree, so it is fully drawn (result included) before any script runs;
 * with reduced motion it stays as that still.
 */

const W = 520;
const H = 500;
const CX = 250;
const CY = 250;
const RING_R = 54;
const RING_W = 16;
const ROOT_EDGE = RING_R + RING_W / 2;
const METER_R = RING_R - RING_W / 2 - 6;
const SEG = 32; // length of a travelling signal
const CARD_H = 36;
const CARD_PAD = 11;
const OUT_H = 44;
const OUT_PAD = 13;

/** The feed. The first seven are what the still frame shows. */
const FEED: [tag: string, text: string][] = [
  ["Injury", "QB questionable"],
  ["Weather", "Wind 18 mph"],
  ["Line move", "Spread −3 → −4.5"],
  ["Stat", "3rd-down conv 47%"],
  ["Schedule", "Short week, road"],
  ["Injury", "LT doubtful, knee"],
  ["Public", "72% of bets on fav"],
  ["Stat", "Red zone TD 64%"],
  ["News", "Starting QB named"],
  ["Weather", "Snow likely, 2H"],
  ["Line move", "Total 47 → 44.5"],
  ["Injury", "RB1 limited Wed."],
  ["Stat", "YPP last 4: 6.2"],
  ["Schedule", "Rest 4 vs 10 days"],
  ["News", "OC fired Monday"],
  ["Weather", "Rain, 41°F"],
  ["Injury", "CB1 cleared, back"],
  ["Stat", "Sacks allowed: 31"],
  ["Line move", "Sharp money on dog"],
  ["Public", "Public 64% over"],
];

/** What the ring throws out, one per loop. */
const RESULTS = ["Under 44.5", "Home −3.5", "Road team +6.5", "Over 47.5", "QB over 1.5 TDs", "RB under 68.5 yds"];

// Widths from the text, so the cards are as uneven as what they say. Rough
// per-character advances for Geist at these sizes; the cap keeps the longest
// items inside the spacing the layout was checked at.
const cardWidth = (tag: string, value: string) =>
  Math.min(140, Math.round(Math.max(tag.length * 6.2, value.length * 6.35) + CARD_PAD * 2));
const resultWidth = (value: string) => Math.max(150, Math.round(value.length * 8.4 + OUT_PAD * 2));

type Polar = { a: number; r: number };
type CardSpec = Polar & { twig?: Polar };

// Degrees, 0 = right and increasing clockwise; limbs in angular order. The
// sector from about 20° to 90° (lower right) is left empty for the result.
// Checked for overlap at the widest card (140 × 36).
const LIMBS: { r: number; cards: CardSpec[] }[] = [
  { r: 104, cards: [{ a: 104, r: 198, twig: { a: 120, r: 150 } }] },
  {
    r: 96,
    cards: [
      { a: 146, r: 208 },
      { a: 188, r: 172, twig: { a: 206, r: 132 } },
    ],
  },
  {
    r: 108,
    cards: [
      { a: 236, r: 212, twig: { a: 222, r: 156 } },
      { a: 284, r: 160, twig: { a: 300, r: 128 } },
      { a: 328, r: 222 },
    ],
  },
  { r: 100, cards: [{ a: 362, r: 200, twig: { a: 376, r: 140 } }] },
];

const RESULT_AT: Polar = { a: 54, r: 196 };

// When each card fires, in card order: spread so neighbours rarely go together.
const DELAYS = [0.5, 0.08, 0.72, 0.3, 0.94, 0.18, 0.62];

const rad = (d: number) => (d * Math.PI) / 180;
const f = (n: number) => n.toFixed(2);
const xy = (p: Polar) => [CX + Math.cos(rad(p.a)) * p.r, CY + Math.sin(rad(p.a)) * p.r] as const;
const pt = (p: Polar) => xy(p).map(f).join(" ");

/** Curve from `from` to `to` through the midway radius: a branch leaves its
    parent heading outward, then bends toward its child. */
function curve(from: Polar, to: Polar) {
  const rm = (from.r + to.r) / 2;
  return `C${pt({ r: rm, a: from.a })} ${pt({ r: rm, a: to.a })} ${pt(to)}`;
}

const TREE = (() => {
  const links: { d: string; w: number }[] = [];
  const junctions: Polar[] = [];
  const twigs: Polar[] = [];
  const cards: (Polar & { route: string })[] = [];

  for (const limb of LIMBS) {
    const l1: Polar = { r: limb.r, a: limb.cards.reduce((s, c) => s + c.a, 0) / limb.cards.length };
    const root: Polar = { r: ROOT_EDGE, a: l1.a };
    links.push({ d: `M${pt(root)} ${curve(root, l1)}`, w: 0.9 + limb.cards.length * 0.45 });
    junctions.push(l1);

    for (const c of limb.cards) {
      // Each second branch leans from its parent toward its card, and sits a
      // little inside the nearer cards.
      const l2: Polar = { r: Math.min(140, c.r - 34), a: l1.a + (c.a - l1.a) * 0.72 };
      links.push({ d: `M${pt(l1)} ${curve(l1, l2)}`, w: 1.4 });
      links.push({ d: `M${pt(l2)} ${curve(l2, c)}`, w: 1 });
      junctions.push(l2);
      if (c.twig) {
        links.push({ d: `M${pt(l2)} ${curve(l2, c.twig)}`, w: 0.8 });
        twigs.push(c.twig);
      }
      // Card to root, the way a signal travels: each link reversed.
      cards.push({ a: c.a, r: c.r, route: `M${pt(c)} ${curve(c, l2)} ${curve(l2, l1)} ${curve(l1, root)}` });
    }
  }

  // The result's branch bends out of the ring a little ahead of where it lands.
  const from: Polar = { r: ROOT_EDGE, a: RESULT_AT.a - 12 };
  const result = `M${pt(from)} ${curve(from, RESULT_AT)}`;

  return { links, junctions, twigs, cards, result };
})();

export function SignalRing({ className }: { className?: string }) {
  const root = React.useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const q = gsap.utils.selector(root);
      const el = root.current!;
      const routes = Array.from(el.querySelectorAll<SVGPathElement>("[data-route]"));
      const meter = el.querySelector<SVGCircleElement>("[data-meter]")!;
      const outPath = el.querySelector<SVGPathElement>("[data-out-path]")!;
      const outCard = el.querySelector<SVGGElement>("[data-out-card]")!;
      const circ = 2 * Math.PI * METER_R;
      const outLen = outPath.getTotalLength();

      gsap.set("[data-ring]", { svgOrigin: `${CX} ${CY}` });
      gsap.set(outCard, { transformOrigin: "50% 50%" });
      gsap.set(meter, { strokeDasharray: circ, strokeDashoffset: circ, opacity: 1 });
      gsap.set(outPath, { strokeDasharray: outLen });

      // The feed runs on past the cards on screen, and the results past the
      // first: each fire or throw takes the next item, wrapping round.
      let nextItem = TREE.cards.length;
      let nextResult = 1;
      const swapCard = (card: number) => {
        const [tag, value] = FEED[nextItem++ % FEED.length];
        const w = cardWidth(tag, value);
        q(`[data-card="${card}"] rect`).forEach((r) => {
          r.setAttribute("x", f(-w / 2));
          r.setAttribute("width", String(w));
        });
        q(`[data-card="${card}"] text`).forEach((t) => t.setAttribute("x", f(-w / 2 + CARD_PAD)));
        q(`[data-card="${card}"] [data-tag]`)[0].textContent = tag.toUpperCase();
        q(`[data-card="${card}"] [data-value]`)[0].textContent = value;
      };
      const swapResult = () => {
        const value = RESULTS[nextResult++ % RESULTS.length];
        const w = resultWidth(value);
        q("[data-out-card] rect").forEach((r) => {
          r.setAttribute("x", f(-w / 2));
          r.setAttribute("width", String(w));
        });
        q("[data-out-card] text").forEach((t) => t.setAttribute("x", f(-w / 2 + OUT_PAD)));
        q("[data-out-value]")[0].textContent = value;
      };

      const tl = gsap.timeline({ repeat: -1 });

      // 0. Clear the last result and the meter.
      tl.to([outCard, outPath], { opacity: 0, duration: 0.35, ease: "power1.out" }, 0).to(
        meter,
        { strokeDashoffset: circ, duration: 0.35, ease: "power2.inOut" },
        0,
      );

      // 1. In: items land on the cards in a loose wave. Each card clears, takes
      //    its new item lit in cyan, and sends it down its branch, speeding up
      //    as the branches merge. The meter ticks up as each one arrives.
      const arrivals: number[] = [];
      routes.forEach((route, i) => {
        const len = route.getTotalLength();
        gsap.set(route, { strokeDasharray: `${SEG} ${len + SEG}`, strokeDashoffset: SEG, opacity: 1 });
        const at = 0.4 + DELAYS[i] * 2.6;
        const copy = q(`[data-card="${i}"] [data-copy]`);
        const light = q(`[data-card="${i}"] [data-light]`);
        tl.to(copy, { opacity: 0, y: -3, duration: 0.18, ease: "power2.in" }, at)
          .call(swapCard, [i], at + 0.18)
          // immediateRender off: a fromTo applies its start values the moment
          // it is built, which would blank every card before its turn.
          .fromTo(
            copy,
            { opacity: 0, y: 4 },
            { opacity: 1, y: 0, duration: 0.35, ease: "expo.out", immediateRender: false },
            at + 0.2,
          )
          .fromTo(light, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "power2.out", immediateRender: false }, at + 0.2)
          .to(light, { opacity: 0, duration: 0.9, ease: "power1.out" }, at + 0.6)
          .fromTo(
            route,
            { strokeDashoffset: SEG },
            { strokeDashoffset: -len, duration: 1.2, ease: "power2.in", immediateRender: false },
            at + 0.3,
          );
        arrivals.push(at + 0.3 + 1.1);
      });
      arrivals
        .sort((a, b) => a - b)
        .forEach((t, k) => {
          tl.to(
            meter,
            { strokeDashoffset: circ * (1 - (k + 1) / arrivals.length), duration: 0.3, ease: "power2.out" },
            t,
          );
        });

      // 2. Out: everything is in. The ring tightens, and throws the result
      //    along its branch into the empty sector.
      const land = arrivals[arrivals.length - 1] + 0.25;
      tl.to("[data-ring]", { scale: 0.9, duration: 0.3, ease: "power2.in" }, land)
        .to("[data-ring]", { scale: 1, duration: 1.1, ease: "elastic.out(1, 0.45)" }, land + 0.3)
        .fromTo(
          "[data-wave]",
          { attr: { r: ROOT_EDGE }, opacity: 0.8 },
          { attr: { r: ROOT_EDGE + 60 }, opacity: 0, duration: 1, ease: "expo.out", immediateRender: false },
          land + 0.3,
        )
        .set(outPath, { opacity: 1, strokeDashoffset: outLen }, land + 0.3)
        .to(outPath, { strokeDashoffset: 0, duration: 0.5, ease: "power3.out" }, land + 0.3)
        .call(swapResult, [], land + 0.6)
        .fromTo(
          outCard,
          { opacity: 0, scale: 0.6 },
          { opacity: 1, scale: 1, duration: 0.6, ease: "back.out(2)", immediateRender: false },
          land + 0.65,
        )
        // Hold the result a moment before the next round clears it.
        .to({}, { duration: 2.4 }, land + 1.2);

      // Off screen, it stops spending frames.
      ScrollTrigger.create({
        trigger: root.current,
        start: "top bottom",
        end: "bottom top",
        onToggle: (self) => (self.isActive ? tl.play() : tl.pause()),
      });
    },
    { scope: root },
  );

  const [ox, oy] = xy(RESULT_AT);
  const firstResultW = resultWidth(RESULTS[0]);

  return (
    <div ref={root} className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Illustration: sports news items (injuries, weather, line moves, stats) feed down the branches of a tree into the oobee ring, which takes them all in and puts out one most-likely result."
        className="h-auto w-full overflow-visible"
      >
        {/* Level rings: the tree's own radii, hairline and faint. */}
        {[104, 140, 200].map((r) => (
          <circle key={r} cx={CX} cy={CY} r={r} fill="none" stroke="var(--color-border)" strokeWidth={1} />
        ))}

        {/* Branches, heavier toward the root. */}
        <g fill="none" stroke="var(--color-fg-muted)" strokeLinecap="round" opacity={0.45}>
          {TREE.links.map((l, i) => (
            <path key={i} d={l.d} strokeWidth={f(l.w)} />
          ))}
        </g>

        {/* Signals: one per card, along its whole route to the root. Hidden
            until the script gives each its dash. */}
        <g fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinecap="round">
          {TREE.cards.map((c, i) => (
            <path key={i} data-route="" d={c.route} opacity={0} />
          ))}
        </g>

        {/* The result's branch: drawn in the still frame, drawn out live. */}
        <path data-out-path="" d={TREE.result} fill="none" stroke="var(--color-brand)" strokeWidth={2.2} strokeLinecap="round" />

        {TREE.junctions.map((n, i) => {
          const [x, y] = xy(n);
          return <circle key={i} cx={f(x)} cy={f(y)} r={2.4} fill="var(--color-fg-muted)" />;
        })}
        {TREE.twigs.map((n, i) => {
          const [x, y] = xy(n);
          return <circle key={i} cx={f(x)} cy={f(y)} r={1.9} fill="var(--color-fg-muted)" opacity={0.75} />;
        })}

        {/* The feed cards. */}
        {TREE.cards.map((c, i) => {
          const [x, y] = xy(c);
          const [tag, value] = FEED[i];
          const w = cardWidth(tag, value);
          return (
            <g key={i} data-card={i} transform={`translate(${f(x)} ${f(y)})`}>
              <rect x={f(-w / 2)} y={-CARD_H / 2} width={w} height={CARD_H} rx={8} fill="var(--color-surface-2)" stroke="var(--color-border-strong)" />
              <rect
                data-light=""
                x={f(-w / 2)}
                y={-CARD_H / 2}
                width={w}
                height={CARD_H}
                rx={8}
                fill="rgba(34, 211, 238, 0.08)"
                stroke="var(--color-brand)"
                strokeWidth={1.25}
                opacity={0}
              />
              <g data-copy="" style={{ fontVariantNumeric: "tabular-nums" }}>
                <text data-tag="" x={f(-w / 2 + CARD_PAD)} y={-4.5} fontSize={8} fontWeight={600} letterSpacing="0.1em" fill="var(--color-brand)">
                  {tag.toUpperCase()}
                </text>
                <text data-value="" x={f(-w / 2 + CARD_PAD)} y={10.5} fontSize={11.5} fontWeight={500} fill="var(--color-fg)">
                  {value}
                </text>
              </g>
            </g>
          );
        })}

        {/* The result: the one solid cyan card on the picture. */}
        <g transform={`translate(${f(ox)} ${f(oy)})`}>
          <g data-out-card="" style={{ fontVariantNumeric: "tabular-nums" }}>
            <rect
              x={f(-firstResultW / 2)}
              y={-OUT_H / 2}
              width={firstResultW}
              height={OUT_H}
              rx={10}
              fill="var(--color-brand)"
            />
            <text x={f(-firstResultW / 2 + OUT_PAD)} y={-5} fontSize={8} fontWeight={700} letterSpacing="0.14em" fill="#000" opacity={0.62}>
              MOST LIKELY
            </text>
            <text data-out-value="" x={f(-firstResultW / 2 + OUT_PAD)} y={12} fontSize={15} fontWeight={650} fill="#000">
              {RESULTS[0]}
            </text>
          </g>
        </g>

        <circle data-wave="" cx={CX} cy={CY} r={RING_R} fill="none" stroke="var(--color-brand)" strokeWidth={1.5} opacity={0} />
        <circle data-ring="" cx={CX} cy={CY} r={RING_R} fill="none" stroke="var(--color-brand)" strokeWidth={RING_W} />
        {/* The intake meter, filling clockwise from the top as items arrive. */}
        <circle
          data-meter=""
          cx={CX}
          cy={CY}
          r={METER_R}
          fill="none"
          stroke="var(--color-fg)"
          strokeOpacity={0.55}
          strokeWidth={2}
          strokeLinecap="round"
          transform={`rotate(-90 ${CX} ${CY})`}
          opacity={0}
        />
        {/* What the ring is. */}
        <g textAnchor="middle" fill="var(--color-fg)">
          <text x={CX} y={CY + 3} fontSize={21} fontWeight={700} letterSpacing="0.02em">
            SSA
          </text>
          <text x={CX} y={CY + 16} fontSize={7.5} fontWeight={600} letterSpacing="0.18em" fill="var(--color-fg-muted)">
            FRAMEWORK
          </text>
        </g>
      </svg>
    </div>
  );
}
