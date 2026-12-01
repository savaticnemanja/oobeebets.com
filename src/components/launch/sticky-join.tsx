"use client";

import * as React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Phones only: once the sign-up form has scrolled away, a "Join the waitlist"
 * bar waits at the bottom of the screen. It steps aside again whenever either
 * form is on screen, so it never sits on top of the thing it points to.
 *
 * Pressing it brings the top form back and puts the cursor in it.
 */
export function StickyJoin() {
  const [show, setShow] = React.useState(false);

  React.useEffect(() => {
    const targets = ["waitlist-email", "waitlist-close-email"]
      .map((id) => document.getElementById(id)?.closest("form") ?? null)
      .filter((el): el is HTMLFormElement => el !== null);
    if (targets.length === 0) return;

    const visible = new Map<Element, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => visible.set(e.target, e.isIntersecting));
        // Hidden while any form is on screen, and before the first one has
        // been scrolled past at all.
        const anyVisible = [...visible.values()].some(Boolean);
        const pastTop = targets[0].getBoundingClientRect().bottom < 0;
        setShow(!anyVisible && pastTop);
      },
      { threshold: 0 },
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  const join = (e: React.MouseEvent) => {
    const input = document.getElementById("waitlist-email");
    if (!input) return;
    e.preventDefault();
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => input.focus({ preventScroll: true }), 450);
  };

  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(1rem+var(--spacing-safe-bottom))] transition-all duration-300 lg:hidden",
        show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
      )}
      aria-hidden={!show}
    >
      <a
        href="#signup"
        onClick={join}
        tabIndex={show ? 0 : -1}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand text-base font-semibold text-black shadow-[0_10px_30px_-8px_rgba(0,0,0,0.8),0_0_28px_-10px_var(--color-brand-glow)]"
      >
        Join the waitlist
        <ArrowUp className="size-4" aria-hidden="true" />
      </a>
    </div>
  );
}
