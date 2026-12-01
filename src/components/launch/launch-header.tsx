"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { Mark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/** The homepage's sections, in page order. Ids are the anchors; `short` is
    the label on a phone, where four full labels don't fit beside the logo. */
export const LAUNCH_SECTIONS = [
  { id: "signup", label: "Sign up", short: "Join" },
  { id: "how", label: "How it works", short: "How it works" },
  { id: "about", label: "About us", short: "About" },
  { id: "services", label: "Our services", short: "Services" },
] as const;

type SectionId = (typeof LAUNCH_SECTIONS)[number]["id"];

/**
 * The pre-launch header, sticky on every launch page. On the homepage it also
 * carries the section tabs: one cyan pill that follows whichever section is
 * being read, and slides there when a tab is pressed.
 *
 * The tabs are plain anchors: without JavaScript they still jump to their
 * section (and `scroll-padding-top` on <html> keeps the heading clear of this
 * bar, which is 3.5rem tall to match it). The pill is the enhancement.
 */
export function LaunchHeader() {
  const onHome = usePathname() === "/";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg/80 pt-safe-top backdrop-blur-md supports-[backdrop-filter]:bg-bg/65">
      <div className="shell flex h-14 items-center justify-between gap-3">
        <Link
          href="/"
          aria-label="oobee bets home"
          className="group inline-flex shrink-0 items-center gap-2.5 rounded-md text-fg"
        >
          <Mark className="text-brand transition-transform duration-500 group-hover:rotate-180 motion-reduce:transition-none motion-reduce:group-hover:rotate-0" />
          <span
            className={cn(
              "text-sm font-semibold lowercase tracking-[0.18em]",
              // Below md the tabs need the room; the ring alone is the brand.
              onHome && "hidden md:inline",
            )}
          >
            oobee<span className="text-brand">·</span>bets
          </span>
        </Link>

        {onHome && <SectionTabs />}
      </div>
    </header>
  );
}

function SectionTabs() {
  const [active, setActive] = React.useState<SectionId>("signup");
  const [measureKey, setMeasureKey] = React.useState(0);
  const nav = React.useRef<HTMLElement>(null);
  const pill = React.useRef<HTMLSpanElement>(null);
  const links = React.useRef<Partial<Record<SectionId, HTMLAnchorElement | null>>>({});
  // False until the pill has measured itself and moved under the active tab.
  // Until then (the server render, and the frame before hydration) the active
  // tab carries its own fill, so it never shows black text on black.
  const [ready, setReady] = React.useState(false);

  // Which section owns the middle band of the screen. The last one runs to
  // the end of the page, so the closing call to action and the footer count
  // as Our services rather than leaving no tab lit.
  useGSAP(() => {
    LAUNCH_SECTIONS.forEach(({ id }, i) => {
      const el = document.getElementById(id);
      if (!el) return;
      ScrollTrigger.create({
        trigger: el,
        start: "top 45%",
        end: i === LAUNCH_SECTIONS.length - 1 ? "max" : "bottom 45%",
        onToggle: (self) => {
          if (self.isActive) setActive(id);
        },
      });
    });

    const onResize = () => setMeasureKey((k) => k + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  useGSAP(
    () => {
      const link = links.current[active];
      const el = pill.current;
      if (!link || !el) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const to = { x: link.offsetLeft, width: link.offsetWidth, opacity: 1 };
      if (!ready || reduced) {
        gsap.set(el, to);
        setReady(true);
      } else {
        gsap.to(el, { ...to, duration: 0.6, ease: "expo.out", overwrite: true });
      }
    },
    { dependencies: [active, measureKey], scope: nav },
  );

  return (
    <nav ref={nav} aria-label="Sections" className="relative">
      <ul className="relative flex items-center gap-0.5 rounded-full border border-border bg-surface/80 p-1">
        <span
          ref={pill}
          aria-hidden="true"
          className="absolute left-0 top-1 h-[calc(100%-0.5rem)] rounded-full bg-brand opacity-0 shadow-[0_6px_24px_-8px_var(--color-brand-glow)]"
        />
        {LAUNCH_SECTIONS.map(({ id, label, short }) => {
          const current = id === active;
          return (
            // Not positioned: the pill reads each tab's offsetLeft, and that is
            // measured from the nearest positioned ancestor, which must be the
            // <ul>. A `relative` here made every tab report 0.
            <li key={id}>
              <a
                ref={(el) => {
                  links.current[id] = el;
                }}
                href={`#${id}`}
                onClick={() => setActive(id)}
                aria-current={current ? "location" : undefined}
                className={cn(
                  "relative block whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-300 sm:px-3.5 sm:text-sm lg:px-4",
                  current ? "text-black" : "text-fg-muted hover:text-fg",
                  current && !ready && "bg-brand",
                )}
              >
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
