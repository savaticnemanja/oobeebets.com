"use client";

import * as React from "react";
import { useActionState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Link2, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { confirmWaitlistAction, type ConfirmState } from "@/app/actions/waitlist";
import { Button } from "@/components/ui/button";

gsap.registerPlugin(useGSAP);

/**
 * The confirmation page's whole body: the ask, then (once confirmed) the
 * moment itself. "You're in", what happens next, the application for anyone
 * who hasn't answered it yet, and a way to pass the site on.
 */
export function ConfirmWaitlistForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ConfirmState, FormData>(confirmWaitlistAction, null);

  if (state?.ok) return <Confirmed email={state.email} answered={state.answered} />;

  return (
    <>
      <h1 className="animate-rise text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-7xl">
        Confirm <span className="text-brand">your place.</span>
      </h1>
      <p
        className="animate-rise mt-6 max-w-xl text-pretty text-base leading-relaxed text-fg-muted sm:text-lg"
        style={{ animationDelay: "60ms" }}
      >
        One click and you&rsquo;re on the oobee bets waitlist. We&rsquo;ll email you the day there&rsquo;s a
        place for you, and the odd update before then.
      </p>

      <form action={action} className="animate-rise mt-10" style={{ animationDelay: "120ms" }}>
        <input type="hidden" name="token" value={token} />
        <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={pending || !token}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
          Confirm my place
        </Button>

        {!token && (
          <p className="mt-4 text-sm text-fg-muted">
            This link is missing its code. Open it from the email again, or{" "}
            <Link href="/#signup" className="text-brand underline-offset-4 hover:underline">
              join from the home page
            </Link>{" "}
            to get a new one.
          </p>
        )}

        {state && !state.ok && (
          <p role="alert" className="mt-4 text-sm text-miss">
            {state.error}{" "}
            <Link href="/#signup" className="text-brand underline-offset-4 hover:underline">
              Back to the home page
            </Link>
          </p>
        )}
      </form>
    </>
  );
}

function Confirmed({ email, answered }: { email: string; answered: boolean }) {
  const heading = React.useRef<HTMLHeadingElement>(null);

  // The button that was pressed no longer exists: move focus to the news, so
  // a screen reader announces it and keyboard users aren't left nowhere.
  React.useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div>
      <ConfirmedMark />

      <h1
        ref={heading}
        tabIndex={-1}
        className="animate-rise mt-8 text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.035em] focus:outline-none sm:text-7xl"
        style={{ animationDelay: "200ms" }}
      >
        You&rsquo;re <span className="text-brand">in.</span>
      </h1>
      <p
        className="animate-rise mt-6 max-w-xl text-pretty text-base leading-relaxed text-fg-muted sm:text-lg"
        style={{ animationDelay: "260ms" }}
      >
        <span className="break-words font-medium text-fg">{email}</span> is confirmed. You&rsquo;ll be
        among the first through the door when oobee bets opens.
      </p>

      <section aria-labelledby="next-heading" className="animate-rise mt-14" style={{ animationDelay: "320ms" }}>
        <h2 id="next-heading" className="text-sm font-medium text-fg">
          What happens next
        </h2>
        <ul className="mt-4 border-t border-border">
          {[
            "We’ll email you the day there’s a place for you.",
            "Until then, the odd update. No picks, no spam.",
            "Unsubscribe in one click, any time, from any of our emails.",
          ].map((line) => (
            <li key={line} className="flex items-start gap-3 border-b border-border py-4 text-base text-fg-muted">
              <Check className="mt-1 size-4 shrink-0 text-brand" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </section>

      {!answered && (
        <section aria-labelledby="sooner-heading" className="animate-rise mt-12" style={{ animationDelay: "380ms" }}>
          <h2 id="sooner-heading" className="text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-3xl">
            Want in sooner?
          </h2>
          <p className="mt-3 max-w-xl text-pretty text-base leading-relaxed text-fg-muted">
            People who answer a few questions about how they bet are let in first. It takes about two
            minutes.
          </p>
          <Button asChild size="lg" className="mt-6 w-full sm:w-auto">
            <Link href={`/signup?email=${encodeURIComponent(email)}`}>
              Answer the questions
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </section>
      )}

      <section aria-labelledby="share-heading" className="animate-rise mt-12" style={{ animationDelay: "440ms" }}>
        <h2 id="share-heading" className="text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-3xl">
          Know someone who&rsquo;d want this?
        </h2>
        <p className="mt-3 max-w-xl text-pretty text-base leading-relaxed text-fg-muted">
          Send them the link. Everyone on the list hears first when oobee bets opens.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <ShareButton />
          <Link href="/" className="text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline">
            Back to oobee bets
          </Link>
        </div>
      </section>
    </div>
  );
}

/**
 * The brand ring drawing itself closed, then a check inside it: the one
 * moment on this page. Static with reduced motion.
 */
function ConfirmedMark() {
  const root = React.useRef<SVGSVGElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const ring = root.current!.querySelector<SVGCircleElement>("[data-ring]")!;
      const check = root.current!.querySelector<SVGPathElement>("[data-check]")!;
      const ringLen = ring.getTotalLength();
      const checkLen = check.getTotalLength();
      gsap
        .timeline()
        .fromTo(ring, { strokeDasharray: ringLen, strokeDashoffset: ringLen }, { strokeDashoffset: 0, duration: 0.9, ease: "expo.out" })
        .fromTo(
          check,
          { strokeDasharray: checkLen, strokeDashoffset: checkLen },
          { strokeDashoffset: 0, duration: 0.35, ease: "power2.out" },
          0.45,
        );
    },
    { scope: root },
  );

  return (
    <svg ref={root} viewBox="0 0 80 80" className="size-16 sm:size-20" aria-hidden="true">
      {/* Starts at the top and runs clockwise, like the intake meter. */}
      <circle data-ring="" cx="40" cy="40" r="30" fill="none" stroke="var(--color-brand)" strokeWidth="10" transform="rotate(-90 40 40)" />
      <path
        data-check=""
        d="M28 41 l8 8 l16 -18"
        fill="none"
        stroke="var(--color-fg)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const noSubscribe = () => () => {};

/**
 * The phone's own share sheet where there is one; elsewhere, copy the link.
 * Read on the client only; the server render assumes copying.
 */
function ShareButton() {
  const canShare = React.useSyncExternalStore(
    noSubscribe,
    () => typeof navigator.share === "function",
    () => false,
  );

  const share = async () => {
    const url = `${window.location.origin}/`;
    if (canShare) {
      try {
        await navigator.share({ title: "oobee bets", text: "Every pick, settled in public. oobee bets is launching soon.", url });
      } catch {
        // Dismissed the sheet: nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied", { description: url });
    } catch {
      toast.error("Couldn’t copy the link", { description: url });
    }
  };

  return (
    <Button type="button" variant="outline" size="lg" onClick={share} className="w-full sm:w-auto">
      {canShare ? <Share2 aria-hidden="true" /> : <Link2 aria-hidden="true" />}
      {canShare ? "Share oobee bets" : "Copy the link"}
    </Button>
  );
}
