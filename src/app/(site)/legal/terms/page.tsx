import type { Metadata } from "next";
import Link from "next/link";
import { SITE, pageSocial } from "@/lib/site";
import { DocPage, DocSection } from "@/components/doc-page";
import { HelpLine } from "@/components/help-line";
import { LegalList, LegalUpdated, Mail } from "@/components/legal";
import { LEGAL, operatorName } from "@/lib/legal";
import { billingEnabled } from "@/lib/billing/stripe";
import { PLAN, PLAN_PRICE_LABEL } from "@/lib/plan";

export const metadata: Metadata = {
  title: "Terms of service",
  description: `The terms for using ${SITE.name}: what we sell, your subscription, the rules for posting, and our responsibilities.`,
  alternates: { canonical: "/legal/terms" },
  ...pageSocial("/legal/terms", `Terms of service · ${SITE.name}`, `The terms for using ${SITE.name}.`),
};

const link = "text-brand hover:underline";

/**
 * The subscription section mirrors the code, so check both when either
 * changes: lib/plan.ts (price, trial, interval), app/actions/billing.ts
 * (trial once per account, cancel at period end, card up front), the
 * customer portal in scripts/stripe-setup.mjs, and deleteAccountAction
 * (cancels immediately). Operator, address and governing law: lib/legal.ts.
 */
export default function TermsPage() {
  const paid = billingEnabled();
  return (
    <DocPage title="Terms of service" kicker={<LegalUpdated />}>
      <DocSection id="agreement" title="1. These terms">
        <p>
          These terms are an agreement between you and {operatorName()} (&ldquo;{SITE.name}&rdquo;,
          &ldquo;oobee&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) for using {SITE.domain}, its app and its
          emails. By creating an account{paid && " or subscribing"} you accept them, and our{" "}
          <Link href="/legal/privacy" className={link}>Privacy policy</Link> explains how we handle your
          information. If you don&apos;t agree, please don&apos;t use {SITE.name}.
        </p>
      </DocSection>

      <DocSection id="service" title="2. What oobee bets is — and isn't">
        <p>
          {SITE.name} publishes sports betting picks, analysis and a public record of how they did, and gives members
          a place to post and build parlays. We sell information and opinion.
        </p>
        <p>
          <strong className="text-fg">We are not a sportsbook.</strong> We don&apos;t take bets, hold money, pay
          winnings or place bets for anyone, and we aren&apos;t a financial adviser. We aren&apos;t affiliated with,
          paid by or endorsed by any sportsbook, league or team; their names and marks belong to their owners and
          appear only to describe the lines we quote.
        </p>
        <p>
          Odds, scores and statistics come from outside providers and can be late or wrong. Lines move: always check
          the price at your sportsbook before you bet. Picks are graded against the official final result, losses
          included.
        </p>
      </DocSection>

      <DocSection id="no-guarantee" title="3. No guarantee">
        <p>
          Every pick is an opinion, and picks lose regularly. Nothing on {SITE.name} is a promise of a result or of
          profit, and past results don&apos;t predict future ones. You decide what to bet, and you alone are
          responsible for every bet you place and any money you lose.
        </p>
      </DocSection>

      <DocSection id="eligibility" title="4. Who can use oobee">
        <p>You may use {SITE.name} only if:</p>
        <LegalList>
          <li>you are 21 or older, or older if the law where you live sets a higher age for sports betting;</li>
          <li>sports betting and services like ours are lawful where you are — it&apos;s your responsibility to know;</li>
          <li>you aren&apos;t barred from it by law, sanctions, a self-exclusion you&apos;ve made, or an earlier ban from us.</li>
        </LegalList>
        <p>We may ask you to confirm your age, and close the account of anyone who doesn&apos;t meet these terms.</p>
      </DocSection>

      <DocSection id="account" title="5. Your account">
        <p>
          One person, one account. Give accurate details, keep your password to yourself, and tell us at{" "}
          <Mail to={LEGAL.supportEmail} /> if you think someone else has used your account. You&apos;re responsible
          for what happens under it. Accounts are personal and can&apos;t be sold or transferred.
        </p>
      </DocSection>

      {paid ? (
        <DocSection id="subscription" title="6. Subscription, free trial and cancelling">
          <p>
            Graded picks are open to everyone. Seeing picks before they&apos;re graded takes a subscription, at the
            price shown when you subscribe — {PLAN_PRICE_LABEL} at the time of writing.
          </p>
          <LegalList>
            <li>
              <strong className="text-fg">Free trial.</strong> A new subscription starts with a {PLAN.trialDays}-day
              free trial, once per account. You give a card through Stripe when you start, and nothing is charged
              during the trial. Cancel before it ends and you&apos;re never charged.
            </li>
            <li>
              <strong className="text-fg">Automatic renewal.</strong> Unless you cancel, the subscription renews
              automatically every {PLAN.intervalWeeks} weeks when the trial ends, and the price is charged to your card
              at the start of each period, until you cancel.
            </li>
            <li>
              <strong className="text-fg">Cancelling.</strong> Cancel any time in{" "}
              <Link href="/settings#plan" className={link}>Settings</Link>, in a couple of clicks. It stops every future
              charge; you keep access to the end of the trial or the period you&apos;ve paid for. You can update your
              card and download invoices from the same place.
            </li>
            <li>
              <strong className="text-fg">Refunds.</strong> Payments aren&apos;t refunded, including for part of a
              period, except where the law requires it or section 12 says so. If you think you were charged by mistake,
              email <Mail to={LEGAL.supportEmail} /> before going to your bank — we&apos;ll put a genuine mistake right
              quickly.
            </li>
            <li>
              <strong className="text-fg">Failed payments.</strong> If a renewal can&apos;t be charged, access to open
              picks pauses until it&apos;s paid; Stripe may retry the card.
            </li>
            <li>
              <strong className="text-fg">Price changes.</strong> We&apos;ll email you at least 7 days before a new
              price applies to your subscription, and you can cancel before it does. Promotion codes apply only as
              stated with them.
            </li>
            <li>
              <strong className="text-fg">Tax.</strong> Prices are in US dollars. If sales tax applies where you live,
              Checkout shows it before you pay.
            </li>
            <li>Deleting your account cancels the subscription straight away.</li>
          </LegalList>
          <p>A subscription buys access to our picks and nothing more — it doesn&apos;t guarantee any result (section 3).</p>
        </DocSection>
      ) : (
        <DocSection id="subscription" title="6. Access">
          <p>
            {SITE.name} is free at the moment — we don&apos;t take payment or sell subscriptions. If that changes, we
            will update these terms first, and nothing will be charged without your agreement.
          </p>
        </DocSection>
      )}

      <DocSection id="acceptable-use" title="7. Acceptable use">
        <p>Don&apos;t:</p>
        <LegalList>
          <li>share your sign-in, or let others use your subscription;</li>
          <li>copy, republish or resell our picks or the board wholesale, or scrape the site or its data;</li>
          <li>use bots or automation, probe or disrupt our systems, or get around limits or access controls;</li>
          <li>use {SITE.name} to break the law, or to run or advertise a betting or picks business.</li>
        </LegalList>
        <p>
          Sharing a post, or a link to one, with friends is fine — that&apos;s what the Share button is for.
        </p>
      </DocSection>

      <DocSection id="content" title="8. What you post">
        <p>
          What you post stays yours. By posting it, you let us store it and show it to other members, in feeds and in
          link previews, for as long as it&apos;s up. Delete a post and it&apos;s gone from the site.
        </p>
        <p>
          Don&apos;t post anything illegal, hateful, harassing or threatening, sexual content, spam, or someone
          else&apos;s private information; don&apos;t impersonate anyone, including {SITE.name}; and don&apos;t
          advertise paid picks or other services. Don&apos;t post what you have no right to share.
        </p>
        <p>
          We don&apos;t review posts before they appear, but we may remove any post and suspend or close any account
          that breaks these rules. To flag a post or an account, choose Report from its ⋯ menu — an admin reads every
          report. You can mute or block anyone from the same menu. If you think we got a decision wrong, email{" "}
          <Mail to={LEGAL.supportEmail} />.
        </p>
      </DocSection>

      <DocSection id="copyright" title="9. Copyright complaints">
        <p>
          If you believe something on {SITE.name} infringes your copyright, email <Mail to={LEGAL.supportEmail} /> with:
          the work you own, the link to what infringes it, your contact details, a statement that you believe in good
          faith the use isn&apos;t authorised, and a statement, under penalty of perjury, that your notice is accurate
          and you&apos;re the owner or authorised to act for them, with your signature. We&apos;ll remove material
          that infringes, and close the accounts of repeat infringers. If your post was removed and you believe it was
          a mistake, you can send us a counter-notice.
        </p>
      </DocSection>

      <DocSection id="ours" title="10. Our content">
        <p>
          The picks, analysis, records, design and code of {SITE.name} belong to us or our licensors. Your account lets
          you use them personally while it&apos;s open — not to copy, sell or build on them.
        </p>
      </DocSection>

      <DocSection id="responsible-gambling" title="11. Responsible gambling">
        <p>
          Only stake what you can afford to lose, and don&apos;t chase losses. If you want a break, email{" "}
          <Mail to={LEGAL.supportEmail} /> and we&apos;ll close your account{paid && ", cancel your subscription"} and
          not reopen it for the period you choose. Read more on our{" "}
          <Link href="/legal/responsible-gambling" className={link}>responsible gambling page</Link>. <HelpLine />
        </p>
      </DocSection>

      <DocSection id="termination" title="12. Closing your account">
        <p>
          You can stop at any time by deleting your account in Settings. We may suspend or close an account that
          breaks these terms, that we&apos;re required by law to close, or that puts other members or {SITE.name} at
          risk. We&apos;ll tell you why unless the law or safety stops us.
          {paid &&
            " If we close your account for any other reason, or stop running the service, we'll refund the unused part of the period you've paid for."}
        </p>
      </DocSection>

      <DocSection id="disclaimers" title="13. Disclaimers">
        <p>
          {SITE.name} is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the fullest extent the law
          allows, we disclaim all warranties, express or implied, including of merchantability, fitness for a
          particular purpose, accuracy and non-infringement. We don&apos;t promise the site will always be available,
          error-free or on time — including before a game starts.
        </p>
      </DocSection>

      <DocSection id="liability" title="14. Limitation of liability">
        <p>
          To the fullest extent the law allows, we aren&apos;t liable for gambling losses, missed or late bets, moved
          or closed lines, disputes with sportsbooks, or any indirect, incidental, special, consequential or punitive
          damages, or lost profits. Our total liability for any claim about {SITE.name} is limited to the greater of
          what you paid us in the 12 months before the claim and US$100.
        </p>
        <p>
          Nothing in these terms limits liability that can&apos;t be limited by law — such as for fraud, or for death
          or injury caused by negligence — or takes away rights you have under the consumer laws where you live.
        </p>
      </DocSection>

      <DocSection id="indemnity" title="15. Indemnity">
        <p>
          If someone makes a claim against us because of what you posted or because you broke these terms, you agree
          to cover our reasonable costs of it, to the extent the law allows.
        </p>
      </DocSection>

      <DocSection id="disputes" title="16. Disputes">
        <p>
          If something goes wrong, email <Mail to={LEGAL.supportEmail} /> first — most things are sorted quickly, and
          we&apos;ll try for 30 days to resolve a dispute informally before either of us goes further.
          {LEGAL.governingLaw &&
            ` These terms are governed by the laws of ${LEGAL.governingLaw}, without regard to its conflict-of-law rules, except where the law where you live says its own consumer protections apply.`}
        </p>
      </DocSection>

      <DocSection id="changes" title="17. Changes to these terms">
        <p>
          We may update these terms as {SITE.name} changes. We&apos;ll post the new version here with its date and, if
          a change matters, email you before it takes effect. Carrying on using {SITE.name} after that means you
          accept it; if you don&apos;t, you can {paid ? "cancel and " : ""}delete your account.
        </p>
      </DocSection>

      <DocSection id="general" title="18. General">
        <p>
          These terms, with the Privacy policy, are the whole agreement between us. If a court finds part of them
          unenforceable, the rest still applies. If we don&apos;t enforce something straight away, we haven&apos;t
          given it up. You can&apos;t transfer these terms; we may transfer them to whoever takes over{" "}
          {SITE.name}. We aren&apos;t responsible for delays caused by things outside our reasonable control. We send
          notices to the email address on your account.
        </p>
      </DocSection>

      <DocSection id="contact" title="19. Contact">
        <p>
          <Mail to={LEGAL.supportEmail} />
          {LEGAL.postalAddress && <> · {operatorName()}, {LEGAL.postalAddress}</>}
        </p>
      </DocSection>
    </DocPage>
  );
}
