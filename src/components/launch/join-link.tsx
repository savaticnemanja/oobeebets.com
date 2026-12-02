"use client";

import * as React from "react";

/**
 * A link to the waitlist form at the foot of the homepage. It scrolls there
 * and puts the cursor in the email field, so the person who pressed it can
 * type straight away. Without script it is an ordinary anchor to #join.
 */
export function JoinLink({ onClick, ...props }: React.ComponentProps<"a">) {
  const go = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    const section = document.getElementById("join");
    const input = document.getElementById("waitlist-email");
    if (!section || !input || e.defaultPrevented) return;
    e.preventDefault();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The field, not the section: on a phone the FAQ comes first in it, and
    // centring the whole section would leave the form below the fold.
    input.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    // Focus without a second jump; the scroll above is already on its way.
    window.setTimeout(() => input.focus({ preventScroll: true }), reduced ? 0 : 500);
  };

  return <a href="#join" {...props} onClick={go} />;
}
