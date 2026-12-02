"use client";

import * as React from "react";
import { ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { JoinLink } from "@/components/launch/join-link";

/**
 * Phones only: once the hero's "Join the waitlist" button has scrolled away,
 * a bar with the same button waits at the bottom of the screen. It steps
 * aside again when the hero button or the form itself is on screen, so it
 * never sits on top of the thing it points to.
 */
export function StickyJoin() {
  const [show, setShow] = React.useState(false);

  React.useEffect(() => {
    const cta = document.getElementById("hero-cta");
    const form = document.getElementById("waitlist-email")?.closest("form") ?? null;
    const targets = [cta, form].filter((el): el is HTMLElement => el !== null);
    if (!cta || targets.length === 0) return;

    const visible = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => visible.set(e.target, e.isIntersecting));
      const anyVisible = [...visible.values()].some(Boolean);
      // Only once the hero button has gone off the top, not before it.
      const pastHero = cta.getBoundingClientRect().bottom < 0;
      setShow(!anyVisible && pastHero);
    });
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(1rem+var(--spacing-safe-bottom))] transition-all duration-300 lg:hidden",
        show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
      )}
      aria-hidden={!show}
    >
      <JoinLink
        tabIndex={show ? 0 : -1}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand text-base font-semibold text-black shadow-[0_10px_30px_-8px_rgba(0,0,0,0.8),0_0_28px_-10px_var(--color-brand-glow)]"
      >
        Join the waitlist
        <ArrowDown className="size-4" aria-hidden="true" />
      </JoinLink>
    </div>
  );
}
