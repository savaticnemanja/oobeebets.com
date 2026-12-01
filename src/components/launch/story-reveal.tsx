"use client";

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * The founding story, question first: Ben's question opens it in brand cyan,
 * large, and the account of that evening follows, each word lifting from dim
 * to full as it scrolls through the screen. Server-rendered at full strength;
 * the dimming is applied by the script, so without it (or with reduced
 * motion) the text is simply there.
 */
export function StoryReveal({ quote, story }: { quote: string; story: string }) {
  const root = React.useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      gsap.from("[data-w]", {
        opacity: 0.18,
        ease: "none",
        stagger: 0.05,
        scrollTrigger: {
          trigger: "[data-story]",
          start: "top 80%",
          end: "bottom 60%",
          scrub: 0.6,
        },
      });
    },
    { scope: root },
  );

  return (
    <div ref={root}>
      <blockquote className="max-w-[20ch] text-balance text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-brand sm:text-6xl">
        &ldquo;{quote}&rdquo;
      </blockquote>

      <p
        data-story=""
        className="mt-10 max-w-[36ch] text-pretty text-xl font-medium leading-snug tracking-[-0.015em] text-fg sm:mt-12 sm:text-[1.75rem] sm:leading-[1.3]"
      >
        <Words text={story} />
      </p>
    </div>
  );
}

function Words({ text }: { text: string }) {
  const words = text.split(" ");
  return words.map((w, i) => (
    <React.Fragment key={i}>
      <span data-w="" className="inline-block">
        {w}
      </span>
      {i < words.length - 1 ? " " : null}
    </React.Fragment>
  ));
}
