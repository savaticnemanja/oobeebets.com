import type { Metadata } from "next";
import Link from "next/link";
import { SITE, pageSocial } from "@/lib/site";
import { DocPage, DocSection } from "@/components/doc-page";
import { HELPLINE } from "@/components/help-line";
import { LegalList, LegalUpdated, Mail } from "@/components/legal";
import { LEGAL } from "@/lib/legal";
import { billingEnabled } from "@/lib/billing/stripe";

export const metadata: Metadata = {
  title: "Responsible gambling",
  description: `How to keep betting under control, the tools that help, and where to get free, confidential support.`,
  alternates: { canonical: "/legal/responsible-gambling" },
  ...pageSocial(
    "/legal/responsible-gambling",
    `Responsible gambling · ${SITE.name}`,
    "How to keep betting under control, and where to get free, confidential support.",
  ),
};

const out = "text-brand hover:underline";

/**
 * Helplines checked 4 Nov 2026 against ncpgambling.org. If the national
 * number changes again, change HELPLINE in components/help-line.tsx — the
 * small print everywhere reads it from there.
 */
export default function ResponsibleGamblingPage() {
  const paid = billingEnabled();
  return (
    <DocPage title="Responsible gambling" kicker={<LegalUpdated />}>
      <DocSection>
        <p>
          Betting should be entertainment you pay for, never a way to make money you need. Our picks lose regularly —
          it&apos;s all on the record — so bet only what you&apos;d be fine losing. {SITE.name} is for adults 21 and
          older.
        </p>
      </DocSection>

      <DocSection id="help" title="Get help — free, confidential, 24/7">
        <LegalList>
          <li>
            <strong className="text-fg">National Problem Gambling Helpline:</strong> call or text{" "}
            <a href={`tel:${HELPLINE.tel}`} className={out}>{HELPLINE.label}</a> ({HELPLINE.digits}), or{" "}
            <a href="https://www.ncpgambling.org/help-treatment/chat/" className={out} rel="noopener noreferrer">
              chat online
            </a>
            . It connects you to help in your state.
          </li>
          <li>
            <a href="https://www.gamblersanonymous.org" className={out} rel="noopener noreferrer">Gamblers Anonymous</a>{" "}
            — free peer meetings, in person and online.
          </li>
          <li>
            <a href="https://www.gam-anon.org" className={out} rel="noopener noreferrer">Gam-Anon</a> — support for
            family and friends of someone who gambles.
          </li>
        </LegalList>
        <p>Outside the US, your country&apos;s gambling helpline can help in the same way.</p>
      </DocSection>

      <DocSection id="habits" title="Keeping it in check">
        <LegalList>
          <li>Set a budget before you start, and stop when it&apos;s gone.</li>
          <li>Never chase losses or bet with money meant for bills, rent or debt.</li>
          <li>Don&apos;t bet to escape stress, when you&apos;re upset, or after drinking.</li>
          <li>Take breaks, and keep track of what you&apos;ve won and lost — your sportsbook&apos;s history shows it.</li>
          <li>A pick is an opinion, not a sure thing — ours included.</li>
        </LegalList>
      </DocSection>

      <DocSection id="signs" title="Signs it's becoming a problem">
        <LegalList>
          <li>Betting more, or more often, than you meant to.</li>
          <li>Chasing losses, or borrowing to bet.</li>
          <li>Hiding or lying about how much you bet.</li>
          <li>Feeling restless or irritable when you aren&apos;t betting.</li>
          <li>Betting getting in the way of work, sleep, money or the people close to you.</li>
        </LegalList>
        <p>If any of these sound familiar, the helpline above is a good first call — it&apos;s free and nobody judges.</p>
      </DocSection>

      <DocSection id="tools" title="Tools that help">
        <LegalList>
          <li>
            <strong className="text-fg">At your sportsbook:</strong> deposit, wager and time limits, cool-off periods
            and self-exclusion, in your account settings.
          </li>
          <li>
            <strong className="text-fg">Statewide self-exclusion:</strong> most states with legal sports betting run a
            program that bars you from every licensed sportsbook there; your state&apos;s gaming regulator lists it.
          </li>
          <li>
            <strong className="text-fg">Your bank:</strong> many banks and card issuers can block gambling payments.
          </li>
          <li>
            <strong className="text-fg">Your devices:</strong> blocking apps can keep gambling sites and apps off your
            phone and computer.
          </li>
        </LegalList>
      </DocSection>

      <DocSection id="oobee" title={`On ${SITE.name}`}>
        <LegalList>
          {paid && (
            <li>
              Cancel your subscription any time in <Link href="/settings#plan" className={out}>Settings</Link>.
            </li>
          )}
          <li>
            <strong className="text-fg">Take a break:</strong> email <Mail to={LEGAL.supportEmail} /> and we&apos;ll
            close your account{paid && ", cancel your subscription"} and keep it closed for as long as you ask — six
            months, a year, or for good.
          </li>
          <li>
            Or delete your account yourself, at the bottom of <Link href="/settings" className={out}>Settings</Link>.
          </li>
        </LegalList>
      </DocSection>
    </DocPage>
  );
}
