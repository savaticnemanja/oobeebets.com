"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The confirm page's entrance, for the long page: each direct child rises a
 * few pixels and fades in, one after another, the first time the group scrolls
 * into view. Same lift, curve and rhythm as the `animate-rise` cascade there.
 *
 * Server-rendered visible. The hidden start is applied by the script, so
 * without it, or with reduced motion, everything is simply there.
 *
 * `as` keeps list semantics intact: <Reveal as="ol"> animates its <li>s.
 */
export function Reveal({
  as = "div",
  className,
  children,
  stagger = 0.07,
  "aria-label": ariaLabel,
}: {
  as?: "div" | "ul" | "ol";
  className?: string;
  children: React.ReactNode;
  stagger?: number;
  "aria-label"?: string;
}) {
  const ref = React.useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = ref.current!;
      gsap.from(el.children, {
        opacity: 0,
        y: 14,
        duration: 0.6,
        ease: "expo.out",
        stagger,
        scrollTrigger: { trigger: el, start: "top 86%", once: true },
      });
    },
    { scope: ref },
  );

  const Tag = as as React.ElementType;
  return (
    <Tag ref={ref} className={className} aria-label={ariaLabel}>
      {children}
    </Tag>
  );
}
