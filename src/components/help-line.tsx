/**
 * The problem-gambling helpline, in every page's small print. 1-800-MY-RESET
 * (1-800-697-3738) is the US National Problem Gambling Helpline, run by the
 * National Council on Problem Gambling since January 2026 — call or text,
 * 24/7. It replaced 1-800-GAMBLER, which NCPG lost in 2025 and which now
 * belongs to New Jersey's council. The audience is the US (the slate's time
 * zone, dollar prices, US books). The welcome email carries the same number
 * as text (lib/email/templates.ts); /legal/responsible-gambling has the rest.
 */
export const HELPLINE = { label: "1-800-MY-RESET", tel: "+18006973738", digits: "1-800-697-3738" } as const;

export function HelpLine() {
  return (
    <>
      Gambling problem? Call or text{" "}
      <a href={`tel:${HELPLINE.tel}`} className="whitespace-nowrap text-fg-muted underline-offset-2 hover:underline">
        {HELPLINE.label}
      </a>
      .
    </>
  );
}
