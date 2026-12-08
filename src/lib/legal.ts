import { SITE } from "@/lib/site";

/**
 * Who runs oobee bets and how to reach them, as the Privacy Policy, the Terms
 * and the email footers state it. Everything those pages say about the
 * operator is read from here, so naming the operator is filling these in —
 * no page edits.
 *
 * Unset (null), the pages fall back to the brand name and the contact
 * addresses. That is never false, but it is thin: privacy law expects the
 * controller's identity, CAN-SPAM wants a postal address in marketing mail,
 * and the Terms have no governing law without one.
 */
export const LEGAL = {
  /** The legal person who runs the site, e.g. "Oobee Bets LLC". */
  operator: null as string | null,
  /** What and where it is, e.g. "a Delaware limited liability company". */
  operatorDescription: null as string | null,
  /** A postal address that takes mail (a PO box or registered agent is fine). */
  postalAddress: null as string | null,
  /** The Terms' governing law, e.g. "the State of Delaware". */
  governingLaw: null as string | null,
  privacyEmail: `privacy@${SITE.domain}`,
  supportEmail: SITE.supportEmail,
  /**
   * Resend's click tracking for the sending domain: links in our mail go
   * through Resend's redirect, which records the click. On as of 4 Nov 2026
   * (Resend → Domains → oobeebets.com → Configuration). The Privacy Policy
   * says so while this is true; switch tracking off and set this false.
   */
  emailClickTracking: true,
  /** "Last updated" on both pages. Change it with every material edit. */
  updated: "4 November 2026",
} as const;

/** "Oobee Bets LLC, a Delaware limited liability company" — or the brand. */
export function operatorName(): string {
  if (!LEGAL.operator) return SITE.name;
  return LEGAL.operatorDescription ? `${LEGAL.operator}, ${LEGAL.operatorDescription}` : LEGAL.operator;
}

/** Footer lines every email carries: the operator and its postal address, once known. */
export function emailLegalLine(): string | null {
  if (!LEGAL.postalAddress) return null;
  return `${LEGAL.operator ?? SITE.name} · ${LEGAL.postalAddress}`;
}
