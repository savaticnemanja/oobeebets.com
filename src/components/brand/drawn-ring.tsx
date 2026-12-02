"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The brand ring drawing itself closed, clockwise from the top, with an
 * optional check drawn inside once it nearly has: the confirm page's one
 * moment, used wherever the site says "you're in" or asks for it.
 *
 * `play`: "mount" draws as soon as it appears (a state that just changed);
 * "scroll" waits until it comes into view (a section on the long page).
 * Drawn in full on the server and with reduced motion.
 */
export function DrawnRing({
  check = false,
  play = "mount",
  className,
}: {
  check?: boolean;
  play?: "mount" | "scroll";
  className?: string;
}) {
  const root = React.useRef<SVGSVGElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const svg = root.current!;
      const ring = svg.querySelector<SVGCircleElement>("[data-ring]")!;
      const ringLen = ring.getTotalLength();
      const tl = gsap.timeline(
        play === "scroll" ? { scrollTrigger: { trigger: svg, start: "top 88%", once: true } } : {},
      );
      tl.fromTo(ring, { strokeDasharray: ringLen, strokeDashoffset: ringLen }, { strokeDashoffset: 0, duration: 0.9, ease: "expo.out" });
      const tick = svg.querySelector<SVGPathElement>("[data-check]");
      if (tick) {
        const len = tick.getTotalLength();
        tl.fromTo(tick, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.35, ease: "power2.out" }, 0.45);
      }
    },
    { scope: root },
  );

  return (
    <svg ref={root} viewBox="0 0 80 80" className={cn("size-16 sm:size-20", className)} aria-hidden="true">
      <circle data-ring="" cx="40" cy="40" r="30" fill="none" stroke="var(--color-brand)" strokeWidth="10" transform="rotate(-90 40 40)" />
      {check && (
        <path
          data-check=""
          d="M28 41 l8 8 l16 -18"
          fill="none"
          stroke="var(--color-fg)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
