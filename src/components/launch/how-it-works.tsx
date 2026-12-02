"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * "How it works": one example game followed from the news to the final score,
 * in three steps the reader scrolls through. The stage stays in view (sticky)
 * while the steps pass it, and the stage's timeline is scrubbed by that
 * scroll, so the story moves exactly as fast as the reader does, both ways.
 *
 *   1. It reads everything: a live feed runs across the top and pours into
 *      the SSA ring, whose intake meter fills.
 *   2. It picks the most likely outcome: the ring puts out one pick.
 *   3. Then the game settles it: the final score arrives and the pick is
 *      graded against it.
 *
 * The game is illustrative and generic (Away at Home, no teams), and the
 * stage says so underneath. The feed items are chosen to make the pick
 * plausible: wind, snow, a falling total, a doubtful quarterback, then
 * Under 44.5, then a 37-point game.
 *
 * Without script, or with reduced motion, the stage shows its finished state
 * and every step reads at full strength.
 */

const STEPS = [
  {
    title: "It reads everything.",
    body: "Injury reports, weather, line moves, schedules, the stats that matter. The SSA framework was built to take in new kinds of data, and it reads them as they land.",
  },
  {
    title: "It picks the most likely outcome.",
    body: "Everything it has read comes down to one answer per game: the most likely outcome, published on the pick list before kick-off.",
  },
  {
    title: "Then the game settles it.",
    body: "When the game ends, every pick is graded against the real final score, and it stays on the record. Win or lose.",
  },
];

/* ------------------------------------------------------------------ stage */

const W = 400;
const H = 480;
const RX = 200;
const RY = 228;
const RING_R = 52;
const RING_W = 16;
const EDGE = RING_R + RING_W / 2;
const METER_R = RING_R - RING_W / 2 - 6;
const SEG = 26;

const FEED: [string, string][] = [
  ["Weather", "Wind 18 mph"],
  ["Line move", "Total 47 → 44.5"],
  ["Injury", "QB questionable"],
  ["Weather", "Snow likely, 2H"],
  ["Stat", "Red zone TD 41%"],
  ["Schedule", "Short week, road"],
  ["Public", "Public 64% over"],
];

const CHIP_H = 40;
const CHIP_GAP = 10;
const chipW = (tag: string, value: string) => Math.round(Math.max(tag.length * 6.6, value.length * 6.7) + 24);
const CHIPS = (() => {
  let x = 0;
  return FEED.map(([tag, value]) => {
    const w = chipW(tag, value);
    const chip = { tag, value, x, w };
    x += w + CHIP_GAP;
    return chip;
  });
})();
const SEQ_W = CHIPS.reduce((n, c) => n + c.w + CHIP_GAP, 0);

const rad = (d: number) => (d * Math.PI) / 180;
const f = (n: number) => n.toFixed(2);

/** Five streams from under the feed into the top of the ring. */
const STREAMS = [40, 120, 200, 280, 360].map((x, i) => {
  const a = rad(-140 + i * 25);
  const ex = RX + Math.cos(a) * EDGE;
  const ey = RY + Math.sin(a) * EDGE;
  return `M${x} 74 C${x} 122 ${f(ex)} ${f(ey - 46)} ${f(ex)} ${f(ey)}`;
});

const PICK = { x: 84, y: 318, w: 232, h: 66 };
const FINAL = { x: 84, y: 414, w: 232, h: 54 };
const WON = { x: 246, y: 330, w: 58, h: 22 };

function Stage() {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Illustration: a news feed (wind 18 mph, total 47 to 44.5, QB questionable, snow likely) flows into the SSA framework, which picks Under 44.5. The final score, 17 to 20, totals 37, and the pick is marked won."
      className="h-auto w-full overflow-visible"
    >
      <defs>
        <linearGradient id="hiw-fade" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.12" stopColor="#fff" />
          <stop offset="0.88" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="hiw-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height="80">
          <rect width={W} height="80" fill="url(#hiw-fade)" />
        </mask>
      </defs>

      {/* The feed: a ticker that never stops, faded at both ends. */}
      <g data-ticker-wrap="" mask="url(#hiw-mask)">
        <g data-ticker="">
          {[0, SEQ_W].map((offset) =>
            CHIPS.map((c, i) => (
              <g key={`${offset}-${i}`} transform={`translate(${c.x + offset} 24)`}>
                <rect width={c.w} height={CHIP_H} rx={9} fill="var(--color-surface-2)" stroke="var(--color-border-strong)" />
                <text x={12} y={16} fontSize={8.5} fontWeight={600} letterSpacing="0.1em" fill="var(--color-brand)">
                  {c.tag.toUpperCase()}
                </text>
                <text x={12} y={31} fontSize={12} fontWeight={500} fill="var(--color-fg)" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {c.value}
                </text>
              </g>
            )),
          )}
        </g>
      </g>

      {/* Streams into the ring, with the signals that run down them. */}
      <g fill="none" stroke="var(--color-fg-muted)" strokeWidth={1.2} opacity={0.4}>
        {STREAMS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g data-signals="" fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinecap="round">
        {STREAMS.map((d, i) => (
          <path key={i} data-signal="" d={d} opacity={0} />
        ))}
      </g>

      {/* The ring. */}
      <circle data-ring="" cx={RX} cy={RY} r={RING_R} fill="none" stroke="var(--color-brand)" strokeWidth={RING_W} />
      <circle
        data-meter=""
        cx={RX}
        cy={RY}
        r={METER_R}
        fill="none"
        stroke="var(--color-fg)"
        strokeOpacity={0.55}
        strokeWidth={2}
        strokeLinecap="round"
        transform={`rotate(-90 ${RX} ${RY})`}
      />
      <g textAnchor="middle">
        <text x={RX} y={RY + 3} fontSize={21} fontWeight={700} letterSpacing="0.02em" fill="var(--color-fg)">
          SSA
        </text>
        <text x={RX} y={RY + 16} fontSize={7.5} fontWeight={600} letterSpacing="0.18em" fill="var(--color-fg-muted)">
          FRAMEWORK
        </text>
      </g>

      {/* The pick. */}
      <path data-out="" d={`M${RX} ${RY + EDGE} V${PICK.y}`} stroke="var(--color-brand)" strokeWidth={2.2} strokeLinecap="round" />
      <g data-pick="">
        <rect x={PICK.x} y={PICK.y} width={PICK.w} height={PICK.h} rx={11} fill="var(--color-brand)" />
        <text x={PICK.x + 14} y={PICK.y + 20} fontSize={8.5} fontWeight={700} letterSpacing="0.14em" fill="#000" opacity={0.6}>
          MOST LIKELY
        </text>
        <text x={PICK.x + 14} y={PICK.y + 42} fontSize={19} fontWeight={650} fill="#000" style={{ fontVariantNumeric: "tabular-nums" }}>
          Under 44.5
        </text>
        <text x={PICK.x + 14} y={PICK.y + 57} fontSize={9.5} fontWeight={500} fill="#000" opacity={0.65}>
          Away @ Home · Sun 1:00 PM
        </text>
      </g>

      {/* The result. */}
      <path
        data-settle=""
        d={`M${RX} ${PICK.y + PICK.h} V${FINAL.y}`}
        stroke="var(--color-fg-muted)"
        strokeWidth={1.5}
        strokeLinecap="round"
      />
      <g data-final="" style={{ fontVariantNumeric: "tabular-nums" }}>
        <rect x={FINAL.x} y={FINAL.y} width={FINAL.w} height={FINAL.h} rx={10} fill="var(--color-surface-2)" stroke="var(--color-border-strong)" />
        <text x={FINAL.x + 14} y={FINAL.y + 20} fontSize={8.5} fontWeight={600} letterSpacing="0.14em" fill="var(--color-fg-muted)">
          FINAL
        </text>
        <text x={FINAL.x + 14} y={FINAL.y + 40} fontSize={13.5} fontWeight={600} fill="var(--color-fg)">
          Away 17 – 20 Home
        </text>
        <text x={FINAL.x + FINAL.w - 14} y={FINAL.y + 20} textAnchor="end" fontSize={8.5} fontWeight={600} letterSpacing="0.14em" fill="var(--color-fg-muted)">
          TOTAL
        </text>
        <text x={FINAL.x + FINAL.w - 14} y={FINAL.y + 40} textAnchor="end" fontSize={13.5} fontWeight={600} fill="var(--color-fg)">
          37
        </text>
      </g>

      {/* Graded. */}
      <g data-won="">
        <rect x={WON.x} y={WON.y} width={WON.w} height={WON.h} rx={WON.h / 2} fill="#000" />
        <path
          d={`M${WON.x + 10} ${WON.y + 11.5} l3.2 3.2 l6 -6.6`}
          fill="none"
          stroke="var(--color-hit)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text x={WON.x + 24} y={WON.y + 15} fontSize={9.5} fontWeight={700} letterSpacing="0.08em" fill="var(--color-hit)">
          WON
        </text>
      </g>
    </svg>
  );
}

/* ---------------------------------------------------------------- section */

export function HowItWorks() {
  const root = React.useRef<HTMLDivElement>(null);
  const steps = React.useRef<HTMLOListElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = root.current!;
      // Opts the steps into dimming until they're read (see the li classes).
      el.classList.add("js-steps");

      // Ambient: the ticker and the signals run on their own clocks, and
      // only while the section is on screen.
      const ticker = gsap.to("[data-ticker]", { x: -SEQ_W, duration: SEQ_W / 34, ease: "none", repeat: -1 });
      const signals = Array.from(el.querySelectorAll<SVGPathElement>("[data-signal]")).map((p, i) => {
        const len = p.getTotalLength();
        gsap.set(p, { strokeDasharray: `${SEG} ${len + SEG}`, strokeDashoffset: SEG, opacity: 1 });
        return gsap.to(p, {
          strokeDashoffset: -len,
          duration: 1.1,
          ease: "power2.in",
          repeat: -1,
          repeatDelay: 0.7 + (i % 3) * 0.25,
          delay: [0.1, 0.9, 0.4, 1.3, 0.6][i],
        });
      });
      ScrollTrigger.create({
        trigger: el,
        start: "top bottom",
        end: "bottom top",
        onToggle: (self) => [ticker, ...signals].forEach((t) => (self.isActive ? t.play() : t.pause())),
      });

      // The story, scrubbed by the steps: about 1.2 units of timeline each.
      const meter = el.querySelector<SVGCircleElement>("[data-meter]")!;
      const out = el.querySelector<SVGPathElement>("[data-out]")!;
      const settle = el.querySelector<SVGPathElement>("[data-settle]")!;
      const circ = 2 * Math.PI * METER_R;
      const outLen = out.getTotalLength();
      const settleLen = settle.getTotalLength();
      gsap.set("[data-ring]", { svgOrigin: `${RX} ${RY}` });
      gsap.set("[data-won]", { svgOrigin: `${WON.x + WON.w / 2} ${WON.y + WON.h / 2}` });
      gsap.set(meter, { strokeDasharray: circ });
      gsap.set(out, { strokeDasharray: outLen });
      gsap.set(settle, { strokeDasharray: settleLen });

      // The reading line: where on the screen a step is being read, so where
      // it lights up and where the stage's story is scrubbed to. On a wide
      // screen the steps sit beside the stage, read at eye level, just below
      // the middle. On a phone the pinned stage fills the top half and the
      // text is read beneath it, lower down. Both the highlight and the
      // stage use the same line, so the lit step and the picture always agree.
      const mm = gsap.matchMedia();
      mm.add({ wide: "(min-width: 1024px)", narrow: "(max-width: 1023.98px)" }, (ctx) => {
        const line = ctx.conditions?.wide ? "52%" : "70%";

        // A step is lit while the reading line runs through it.
        el.querySelectorAll<HTMLElement>("[data-step]").forEach((step) => {
          ScrollTrigger.create({ trigger: step, start: `top ${line}`, end: `bottom ${line}`, toggleClass: "is-active" });
        });

        const tl = gsap.timeline({ defaults: { ease: "power2.out" } });
        // 1. Reading: the meter fills.
        tl.fromTo(meter, { strokeDashoffset: circ }, { strokeDashoffset: 0, duration: 1, ease: "none" }, 0)
          // 2. Deciding: the feed steps back, the ring takes the weight and
          //    puts out the pick.
          .to(["[data-ticker-wrap]", "[data-signals]"], { opacity: 0.35, duration: 0.3 }, 1)
          .to("[data-ring]", { scale: 0.92, duration: 0.15, ease: "power2.in" }, 1)
          .to("[data-ring]", { scale: 1, duration: 0.3, ease: "back.out(3)" }, 1.15)
          .fromTo(out, { strokeDashoffset: outLen }, { strokeDashoffset: 0, duration: 0.2 }, 1.2)
          .fromTo("[data-pick]", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4 }, 1.3)
          // 3. Settling: the final score comes in, and the pick is graded.
          .fromTo(settle, { strokeDashoffset: settleLen }, { strokeDashoffset: 0, duration: 0.25 }, 2.4)
          .fromTo("[data-final]", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4 }, 2.55)
          .fromTo("[data-won]", { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.35, ease: "back.out(2.5)" }, 2.95)
          .to({}, { duration: 0.3 }, 3.3);

        ScrollTrigger.create({
          trigger: steps.current,
          start: `top ${line}`,
          end: `bottom ${line}`,
          scrub: 0.4,
          animation: tl,
        });
      });

      return () => {
        mm.revert();
        el.classList.remove("js-steps");
      };
    },
    { scope: root },
  );

  return (
    <div ref={root} className="grid gap-x-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
      {/* The stage: first in source so a phone shows it above the steps,
          pinned under the header while they scroll beneath it. */}
      <div className="sticky top-14 z-10 -mx-4 bg-bg px-4 pb-3 pt-4 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-10 after:bg-gradient-to-b after:from-bg after:to-transparent sm:-mx-6 sm:px-6 lg:order-2 lg:top-[max(5rem,calc(50vh-17.5rem))] lg:mx-0 lg:self-start lg:bg-transparent lg:px-0 lg:pt-0 lg:after:hidden">
        <figure className="mx-auto w-full max-w-[14.5rem] sm:max-w-[17rem] lg:max-w-none">
          <Stage />
        </figure>
      </div>

      <ol ref={steps} className="lg:order-1">
        {STEPS.map((s) => (
          <li
            key={s.title}
            data-step=""
            className={cn(
              "flex min-h-[24vh] flex-col justify-center py-5 transition-opacity duration-500 lg:min-h-[26vh]",
              // Dimmed until it reaches the reading line; script adds
              // is-active. Without script (no `js-steps`), all read fully.
              "[.js-steps_&:not(.is-active)]:opacity-30",
            )}
          >
            <h3 className="text-balance text-3xl font-semibold tracking-[-0.03em] text-fg sm:text-4xl">{s.title}</h3>
            <p className="mt-4 max-w-[46ch] text-pretty text-base leading-relaxed text-fg-muted sm:text-lg">{s.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
