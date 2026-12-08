import type { Metadata } from "next";
import Link from "next/link";
import { SITE, pageSocial } from "@/lib/site";
import { DocPage, DocSection } from "@/components/doc-page";
import { LegalList, LegalRows, LegalUpdated, Mail } from "@/components/legal";
import { LEGAL, operatorName } from "@/lib/legal";
import { billingEnabled } from "@/lib/billing/stripe";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `How ${SITE.name} collects, uses and protects your personal information, and your rights over it.`,
  alternates: { canonical: "/legal/privacy" },
  ...pageSocial("/legal/privacy", `Privacy policy · ${SITE.name}`, `How ${SITE.name} handles your personal information.`),
};

/**
 * Every statement here has to be true of the code and the servers, not just
 * plausible. What it was checked against (4 Nov 2026):
 *
 *   data held        src/db/schema.ts — users, signup_surveys, waitlist,
 *                    sessions, user_active_days, post_views, rate_limits,
 *                    feedback, reports, audit_log, subscriptions, avatars
 *   retention        lib/housekeeping.ts (sessions, resets, unconfirmed
 *                    waitlist, rate limits), /srv/oobeebets.com/backup.sh,
 *                    /etc/logrotate.d/nginx (14 days)
 *   deletion         app/actions/account.ts deleteAccountAction
 *   device storage   lib/auth.ts SESSION_COOKIE, pwa/install-prompt.tsx,
 *                    public/sw.js
 *   processors       Contabo (server in France), Stripe (US), Resend
 *                    (us-east-1), Microsoft 365 (MX for the inboxes)
 *   link previews    /u/<handle> and /p/<id> metadata is served to signed-out
 *                    requests, with the redirect to /login
 *
 * Add to it whenever any of those grows. Operator details live in lib/legal.ts.
 */
export default function PrivacyPage() {
  const paid = billingEnabled();
  return (
    <DocPage title="Privacy policy" kicker={<LegalUpdated />}>
      <DocSection title="The short version">
        <LegalList>
          <li>We collect what it takes to run your account, the social features{paid && " and your subscription"} — nothing for advertising.</li>
          <li>We don&apos;t sell or share your personal information. There are no analytics, ad pixels or third-party trackers on the site.</li>
          <li>Your data is stored on our own server in the EU (France). Stripe{" "}{paid ? "(payments) and " : "and "}Resend (email) handle some of it in the United States.</li>
          <li>You can delete your account yourself in Settings, and ask us for a copy of your data whenever you like.</li>
        </LegalList>
      </DocSection>

      <DocSection id="who" title="1. Who we are">
        <p>
          {SITE.name} (&ldquo;oobee&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;)
          {LEGAL.operator ? <> is run by {operatorName()}, which is</> : " is"} responsible for the personal
          information described here — the &ldquo;controller&rdquo;, in data-protection terms. This policy covers{" "}
          {SITE.domain}, the app you can install from it, and the emails we send.
        </p>
        <p>
          Questions or requests: <Mail to={LEGAL.privacyEmail} />.
          {LEGAL.postalAddress && <> By post: {operatorName()}, {LEGAL.postalAddress}.</>}
        </p>
      </DocSection>

      <DocSection id="collect" title="2. What we collect">
        <p>
          <strong className="text-fg">Your account.</strong> Your email address and password — the password only as a
          one-way hash, never the password itself. The display name, @handle and bio you choose, and a profile
          picture if you add one (we crop and re-save it on upload, which strips its location and camera details).
          Your phone number, if you give it. When you confirmed you&apos;re 21 or older and accepted the Terms, when
          you confirmed your email address, and when you last signed in. Some older accounts also hold a monthly
          betting-spend range from an earlier sign-up form.
        </p>
        <p>
          <strong className="text-fg">Your sign-up answers.</strong> When you apply or join the waitlist: your name,
          whether you&apos;re 21 or older, how often and how much you typically bet, your experience, the sports and
          sportsbooks you bet on, the tools you use, what you&apos;d want from us, whether you&apos;d give feedback,
          and which form you used.
        </p>
        <p>
          <strong className="text-fg">What you do here.</strong> Your posts, replies and quotes; your likes, reposts,
          follows and mentions, and the notifications they create; which posts you&apos;ve seen (one record per post,
          which is how view counts work); the picks you mark as taken and the parlays you build, share or play; the
          days you were signed in (one record per day, to count active members); who you mute or block; reports you
          file; and feedback you send, with the page you sent it from and your browser.
        </p>
        {paid && (
          <p>
            <strong className="text-fg">Your subscription.</strong> The IDs Stripe gives you and your subscription,
            its status and price, when the trial and each paid period end, and whether and when you cancelled. You
            give your card and billing details to Stripe on its own pages; they never reach us.
          </p>
        )}
        <p>
          <strong className="text-fg">Sign-in and security.</strong> For each device you sign in on, its IP address,
          browser, and when it was last used. Short-lived counts of attempts — sign-ins, password resets, sign-ups
          and similar — keyed by email address, IP address or account, to slow down guessing and spam. Sign-in,
          invite, reset and confirmation links, stored only as hashes. A log of admins&apos; actions, which can name
          your account or email address (for example, when an admin invites or suspends you).
        </p>
        <p>
          <strong className="text-fg">Server logs.</strong> Our web server records each request — IP address, time,
          address requested, browser and referring page — to keep the site running and secure.
        </p>
        <p>
          <strong className="text-fg">When you email us,</strong> the message and your address.
        </p>
        <p>
          We don&apos;t collect your precise location, contacts, government ID or card numbers, and we don&apos;t
          infer your location from your IP address.
        </p>
      </DocSection>

      <DocSection id="use" title="3. How we use it, and on what basis">
        <p>We use your information only for the purposes below. The legal basis is what EU, UK and Serbian law call it.</p>
        <LegalRows
          rows={[
            ["Run your account and the service: sign-in, profile, feeds, the board, notifications, your stats", "Performing our contract with you (the Terms)"],
            ...(paid
              ? ([["Take payment and manage your subscription; keep the records tax law asks for", "Contract; legal obligation"]] as [React.ReactNode, React.ReactNode][])
              : []),
            ["Account emails: sign-up links, password resets, security notices, account changes", "Contract"],
            ["The waitlist and the newsletter", "Your consent, given by confirming your address — withdraw it with any unsubscribe link"],
            ["Understand who signs up and improve oobee: sign-up answers, feedback, counts of activity", "Our legitimate interest in building a better service"],
            ["Keep oobee safe: rate limits, spam guards, reports and moderation, suspensions, the admin log, server logs", "Our legitimate interest in security and preventing abuse"],
            ["Enforce the Terms, comply with the law, answer lawful requests", "Legal obligation; legitimate interests"],
          ]}
        />
        <p>
          We don&apos;t use your information for advertising, sell it, or use it to train AI models. Feeds are ranked
          by how recent and popular posts are and by who you follow; we make no automated decisions that have legal
          or similarly significant effects on you.
        </p>
      </DocSection>

      <DocSection id="see" title="4. Who can see it">
        <p>
          <strong className="text-fg">Other members</strong> see your display name, @handle, profile picture and bio;
          your posts, replies and quotes; the posts you like and repost; who you follow and who follows you; and any
          parlay you share to Community. If you block someone, they can see that on your profile.
        </p>
        <p>
          <strong className="text-fg">Anyone with a link.</strong> Your profile picture opens for anyone who has its
          link. A link to your profile or to one of your posts also shows your display name and @handle, and your
          bio or that post&apos;s text, to whoever opens it — including the apps that build link previews — even if
          they aren&apos;t signed in.
        </p>
        <p>
          <strong className="text-fg">Only you and our admins</strong> see your email address, phone number,
          sign-up answers, the picks you take, your parlays and your stats — other members see totals only — and
          your mutes, reports and feedback. Nobody you report, mute or block is told who did it. Our admins can see
          everything in section 2 so they can run and moderate the site.
        </p>
      </DocSection>

      <DocSection id="share" title="5. Service providers and other sharing">
        <p>We use a small number of providers, each only for the job below and under its data-processing terms:</p>
        <LegalList>
          <li>
            <strong className="text-fg">Contabo GmbH</strong> (Germany) hosts our server and database, in its data
            centre in France.
          </li>
          {paid && (
            <li>
              <strong className="text-fg">Stripe</strong> (United States) runs subscriptions and takes payment. We
              send it your email address, name and account ID; you give it your card and billing details directly.
              Stripe also uses payment data for its own fraud prevention and legal duties, under the{" "}
              <a href="https://stripe.com/privacy" className="text-brand hover:underline" rel="noopener noreferrer">
                Stripe Privacy Policy
              </a>
              .
            </li>
          )}
          <li>
            <strong className="text-fg">Resend</strong> (United States) sends our emails, so it receives your email
            address and each message. It also keeps our newsletter list of confirmed waitlist addresses, and a note of
            anyone who unsubscribed so they aren&apos;t mailed again.
            {LEGAL.emailClickTracking &&
              " Links in our emails go through Resend's servers, which record that a link was clicked, when, and from what IP address and browser."}
          </li>
          <li>
            <strong className="text-fg">Microsoft</strong> hosts our email inboxes, so it holds what you email us.
          </li>
          <li>
            <strong className="text-fg">The Odds API</strong> and <strong className="text-fg">BALLDONTLIE</strong>{" "}
            supply odds, scores and player stats. We send them nothing about you.
          </li>
        </LegalList>
        <p>
          Beyond that, we disclose personal information only when the law requires it, to protect someone&apos;s
          safety or our rights, or as part of a sale or merger of {SITE.name} — in which case the buyer is bound by
          this policy and we tell you before anything changes.
        </p>
        <p>
          <strong className="text-fg">We don&apos;t sell personal information, or share it for cross-context
          behavioural advertising, and we never have.</strong>
        </p>
      </DocSection>

      <DocSection id="transfers" title="6. International transfers">
        <p>
          Our server is in the EU. {paid ? "Stripe and Resend process" : "Resend processes"} data in the United
          States. Where personal information leaves the EEA, the UK or Serbia, we rely on the provider&apos;s
          certification under the EU–U.S. Data Privacy Framework (and its UK extension) where it has one, and
          otherwise on the Standard Contractual Clauses in its data-processing terms.
        </p>
      </DocSection>

      <DocSection id="cookies" title="7. Cookies and storage on your device">
        <LegalRows
          rows={[
            [
              <code key="c">oobee_session</code>,
              "A cookie that keeps you signed in. Set when you sign in, readable only by our server, and gone when you sign out or after 30 days unused.",
            ],
            [
              <code key="l">oobee_install_dismissed</code>,
              "Saved in your browser's local storage if you close the “install the app” prompt, so it doesn't ask again.",
            ],
            [
              "Offline copy",
              "The app keeps its offline page, icons and code files on your device so it loads fast. Never your pages or your data.",
            ],
          ]}
        />
        <p>
          That&apos;s all: no analytics, advertising or social-media cookies, so there is nothing to consent to and no
          cookie banner.{paid && " Stripe sets its own cookies on its checkout and billing pages, which are on stripe.com."}{" "}
          We don&apos;t track you across other sites, so Do Not Track and Global Privacy Control have nothing to switch
          off — but we honour a GPC signal as an opt-out request anyway.
        </p>
      </DocSection>

      <DocSection id="retention" title="8. How long we keep it">
        <LegalRows
          rows={[
            ["Account, profile, posts and activity", "Until you delete your account, or we close it under the Terms"],
            ["Sign-up answers", "With your account. Without one: until you leave the waitlist, or 7 days if you never confirmed"],
            ["Waitlist address", "Until you leave the waitlist or make an account; 7 days if never confirmed"],
            ["Signed-in devices (IP, browser)", "Deleted 30 days after the device was last used"],
            ["Sign-up, invite and reset links", "Sign-up links 48 hours, invites 14 days, password resets 60 minutes; each works once"],
            ["Attempt counts", "No more than a day"],
            ...(paid
              ? ([["Subscription records", "Our copy goes with your account. Stripe keeps its payment records as the law requires it to"]] as [React.ReactNode, React.ReactNode][])
              : []),
            ["Feedback and reports you sent", "Kept, to fix bugs and as the record of moderation; your name comes off them when you delete your account"],
            ["Admin log", "Kept; your email address comes off it when you delete your account"],
            ["Server logs", "14 days"],
            ["Backups", "Nightly backups 7 days; copies taken before maintenance up to 30 days. Deleted data stays in a backup until that backup expires; we restore only to recover from failure"],
          ]}
        />
      </DocSection>

      <DocSection id="security" title="9. Security">
        <p>
          Everything travels over HTTPS. Passwords are stored as bcrypt hashes, and sign-in, reset and invite tokens
          only as hashes, so a copy of the database yields neither. The database isn&apos;t reachable from the
          internet, and admin access is limited to the people who run the site. No system is perfectly secure; if a
          breach puts your information at risk, we&apos;ll tell you and the authorities as the law requires.
        </p>
      </DocSection>

      <DocSection id="rights" title="10. Your rights">
        <p>Wherever you live, you can:</p>
        <LegalList>
          <li>
            <strong className="text-fg">Delete your account</strong> yourself, at the bottom of{" "}
            <Link href="/settings" className="text-brand hover:underline">Settings</Link>. It removes your profile and
            everything in it — posts, picture, likes, follows, takes, parlays, notifications, sign-up answers — takes
            your address off the waitlist and the newsletter,{paid && " cancels any subscription straight away,"} and
            signs you out everywhere. Feedback and reports you sent stay, without your name. {SITE.name}&apos;s own
            picks and results stay on the record; they never contained anything about you.
          </li>
          <li>
            <strong className="text-fg">Get a copy</strong> of your data, in a machine-readable format.
          </li>
          <li>
            <strong className="text-fg">Correct it</strong> — most of it in Edit profile; email us for anything else,
            such as your email address.
          </li>
          <li>
            <strong className="text-fg">Object</strong> to a use, ask us to restrict it, or withdraw consent you gave
            (unsubscribe links do this for email).
          </li>
        </LegalList>
        <p>
          For anything you can&apos;t do in Settings, email <Mail to={LEGAL.privacyEmail} /> from the address on your
          account, so we know it&apos;s you. We answer within 30 days, free of charge, and treat you no differently for
          asking. An authorised agent can ask for you with your written permission.
        </p>
        <p>
          <strong className="text-fg">EEA, UK and Serbia.</strong> You have the rights of access, rectification,
          erasure, restriction, portability and objection under the GDPR, the UK GDPR and Serbia&apos;s Law on
          Personal Data Protection, and you may complain to your data-protection authority — in Serbia, the
          Commissioner for Information of Public Importance and Personal Data Protection. We&apos;d be grateful for the
          chance to fix it first.
        </p>
        <p>
          <strong className="text-fg">US states.</strong> Residents of California, Colorado, Connecticut, Virginia,
          Texas, Oregon and the other states with privacy laws have the right to know what we hold and how we use it,
          and to access, correct, delete and port it. The rights to opt out of the sale or sharing of personal
          information, targeted advertising and profiling don&apos;t come into play, because we do none of them. The
          sensitive information we hold — your sign-in details — is used only to sign you in. If we turn down a
          request you can appeal by replying with &ldquo;Appeal&rdquo;; we answer within 45 days, and if we still say
          no you can contact your state attorney general.
        </p>
      </DocSection>

      <DocSection id="california" title="11. California notice at collection">
        <p>Over the past 12 months, and from now on, we collect these categories of personal information:</p>
        <LegalRows
          rows={[
            ["Identifiers", "Name, email address, @handle, IP address, account and payment-provider IDs, phone number if given"],
            ["Customer records", "Name, email address, phone number"],
            ...(paid ? ([["Commercial information", "Your subscription and its history"]] as [React.ReactNode, React.ReactNode][]) : []),
            ["Internet activity", "Posts, likes, follows, views, sign-in days, browser, pages you sent feedback from"],
            ["Audio or visual", "Your profile picture"],
            ["Preferences you tell us", "Your sign-up answers about how you bet"],
            ["Sensitive", "Your sign-in details (email and password), used only to sign you in"],
          ]}
        />
        <p>
          They come from you, your device{paid && " and Stripe"}; we use them for the purposes in section 3, keep them
          as section 8 says, and disclose them only to the providers in section 5, for those purposes. We have not sold
          or shared any of them, and we don&apos;t give personal information to third parties for their own marketing.
        </p>
      </DocSection>

      <DocSection id="email" title="12. Emails">
        <p>
          <strong className="text-fg">Account emails</strong> — sign-up links, password resets, security notices,
          changes to your account{paid && ", and Stripe's receipts and billing emails"} — come with having an account
          and stop when you delete it. <strong className="text-fg">Waitlist and newsletter emails</strong> start only
          after you confirm your address, and each one has a one-click unsubscribe link that takes you off both lists.
          Occasional announcements to members are about the service itself — new features, changes to these terms or
          outages.
        </p>
      </DocSection>

      <DocSection id="age" title="13. Age">
        <p>
          {SITE.name} is for adults 21 and older and isn&apos;t directed at children. We don&apos;t knowingly collect
          information from anyone under 21; if we learn we have, we close the account and delete it. If you think a
          minor has signed up, tell us at <Mail to={LEGAL.supportEmail} />.
        </p>
      </DocSection>

      <DocSection id="changes" title="14. Changes">
        <p>
          We&apos;ll post any change here with a new date. If a change matters — new uses, new kinds of data, new
          recipients — we&apos;ll tell you by email or on the site before it takes effect.
        </p>
      </DocSection>

      <DocSection id="contact" title="15. Contact">
        <p>
          Privacy: <Mail to={LEGAL.privacyEmail} />. Everything else: <Mail to={LEGAL.supportEmail} />.
          {LEGAL.postalAddress && <> Post: {operatorName()}, {LEGAL.postalAddress}.</>}
        </p>
      </DocSection>
    </DocPage>
  );
}
