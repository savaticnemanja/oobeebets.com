import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ArrowDown, MessagesSquare, ListOrdered, Sparkles } from "lucide-react";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { issueFormToken } from "@/lib/spam-guard";
import { JoinWaitlistForm } from "@/components/join-waitlist-form";
import { SITE, appUrl } from "@/lib/site";
import { shareCard } from "@/lib/metadata";
import { getLocale, localeConfig } from "@/lib/i18n/config";
import { Button } from "@/components/ui/button";
import { AppShowcase } from "@/components/launch/app-showcase";
import { JoinLink } from "@/components/launch/join-link";
import { HowItWorks } from "@/components/launch/how-it-works";
import { StickyJoin } from "@/components/launch/sticky-join";
import { StoryReveal } from "@/components/launch/story-reveal";
import { TEAM, type TeamMember } from "@/lib/team";
import { cn } from "@/lib/utils";

/**
 * The pre-launch signup page, and the site's root.
 *
 * It used to be `/soon`, served at `/` through a rewrite in the gate's proxy.
 * With the product gone there is nothing left to gate, so this is simply the
 * root page — which also means it prerenders instead of passing through
 * middleware on every request.
 */
// Written once and used four times: the page title, the meta description, and
// both share cards. Overriding `title`/`description` alone left og: and
// twitter: inheriting the root layout's evergreen brand copy, so a link to this
// page previewed as "Every pick, settled in public." while the page it opened
// said "launching soon" — the share card sold a product, the page asked for an
// email.
const TITLE = `${SITE.name} — launching soon`;
const DESCRIPTION =
  "Daily sports betting picks with a public, unedited track record. We're launching soon — join the list for the launch notification.";

export const metadata: Metadata = {
  // Absolute, or the root layout's `%s · oobee bets` template appends the brand
  // to a title that already opens with it.
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  ...shareCard({ title: TITLE, description: DESCRIPTION, path: "/" }),
};

/**
 * Organization and WebSite, which is all a one-page pre-launch site can
 * honestly claim.
 *
 * The two are linked by `@id` rather than nested so the publisher is one entity
 * a crawler can resolve, not a copy inside another node. Deliberately absent:
 * SearchAction (there is no search endpoint to point it at) and any
 * aggregateRating or Offer — describing a product nobody can buy yet is the
 * kind of structured data that earns a manual action rather than a rich result.
 */
function structuredData(): string {
  const locale = localeConfig(getLocale());
  const organizationId = appUrl("/#organization");

  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: SITE.name,
        url: appUrl("/"),
        description: SITE.description,
        email: SITE.supportEmail,
        logo: {
          "@type": "ImageObject",
          url: appUrl("/icons/icon-512.png"),
          width: 512,
          height: 512,
        },
        // The same claim the twitter:site meta tag already makes.
        sameAs: [`https://x.com/${SITE.twitter.replace(/^@/, "")}`],
      },
      {
        "@type": "WebSite",
        "@id": appUrl("/#website"),
        name: SITE.name,
        url: appUrl("/"),
        description: SITE.description,
        inLanguage: locale.tag,
        publisher: { "@id": organizationId },
      },
    ],
  });
}


/* ----------------------------------------------------------------- copy
   Owner-written (website design notes), lightly edited for punctuation. */

const INTRO =
  "While our framework is in its final stages of development, explore this page. Sign up for our email list and you will be the first through the door on all oobee bets products and releases.";

// Told question first: the question is the hook, the evening is the answer.
const STORY = {
  quote: "Have you guys used this for sports betting?",
  story:
    "That was Ben’s only question when our founders, Anthony and Kashi, walked into his college apartment and showed him the SSA framework. They had not tried it up to that point, but the rest is history, and oobee bets was born.",
};

type Service = {
  title: string;
  when: "At launch" | "In the near future";
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  body: string;
};

const SERVICES: Service[] = [
  {
    title: "The pick list",
    when: "At launch",
    icon: ListOrdered,
    body: "Purchase access to the most likely outcomes of sports games according to oobee’s framework, published as our pick list.",
  },
  {
    title: "The community",
    when: "At launch",
    icon: MessagesSquare,
    body: "Join the oobee bets community to discuss your success, and what has been working for you with oobee’s picks.",
  },
  {
    title: "oobee, your betting assistant",
    when: "In the near future",
    icon: Sparkles,
    body: "A chat assistant you can have conversations with and tailor your personal betting scheme to. oobee will learn how you bet, and the most efficient picks for your tendencies.",
  },
];

export default async function PrelaunchPage() {
  // Signed in, the app is home: the logo and every "/" link land on the feed.
  if (await getAuth()) redirect("/home");

  return (
    <>
      <script
        type="application/ld+json"
        // Serialised by JSON.stringify from values we control — no user input
        // reaches this, and Next renders script children verbatim.
        dangerouslySetInnerHTML={{ __html: structuredData() }}
      />

      {/* ---------------------------------------------------- sign up */}
      {/* overflow-x-clip: the app window deliberately runs off the right edge,
          and must not make the page scroll sideways. */}
      <section id="signup" aria-labelledby="signup-heading" className="overflow-x-clip">
        <div className="shell grid items-center gap-14 pb-24 pt-14 sm:pb-32 sm:pt-20 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] lg:gap-14 lg:pt-24 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
          <div>
            {/* Delays are staggered by hand rather than through the motion
                components: this is the one page every visitor loads, and a CSS
                keyframe already in the theme costs nothing to ship. */}
            <div className="animate-rise">
              <div className="flex items-center gap-2.5">
                <span className="ripple size-2.5" aria-hidden="true">
                  <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
                </span>
                <span className="text-sm font-medium uppercase tracking-[0.2em] text-brand">
                  Launching soon
                </span>
              </div>
            </div>

            <h1
              id="signup-heading"
              className="animate-rise mt-6 text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-7xl lg:text-6xl xl:text-[4.25rem]"
              style={{ animationDelay: "60ms" }}
            >
              Every pick we make,{" "}
              {/* Its own line at every width, so a wrap never strands half the
                  white clause beside the cyan one. */}
              <span className="block text-brand">settled in public.</span>
            </h1>

            <p
              className="animate-rise mt-6 max-w-xl text-pretty text-base leading-relaxed text-fg-muted sm:text-lg"
              style={{ animationDelay: "120ms" }}
            >
              {INTRO}
            </p>

            {/* No field up here: the button takes the visitor to the one form,
                at the foot of the page, with the cursor already in it. */}
            <div className="animate-rise mt-9 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6" style={{ animationDelay: "180ms" }}>
              <Button asChild size="lg" className="w-full sm:w-auto">
                <JoinLink id="hero-cta">
                  Join the waitlist
                  <ArrowDown aria-hidden="true" />
                </JoinLink>
              </Button>
              <p className="whitespace-nowrap text-sm text-fg-muted">
                Already have an account?{" "}
                <Link href="/login" className="text-brand underline-offset-4 hover:underline">
                  Sign in
                </Link>
              </p>
            </div>
          </div>

          <AppShowcase />
        </div>
      </section>

      {/* ------------------------------------------------ how it works */}
      <section id="how" aria-labelledby="how-heading" className="border-t border-border">
        <div className="shell grid gap-12 pb-12 pt-24 sm:pt-32 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <h2 id="how-heading" className="text-4xl font-semibold tracking-[-0.03em] sm:text-5xl lg:sticky lg:top-24 lg:self-start">
            How it works
          </h2>

          <div>
            {/* The problem first: without it, "settled in public" is a
                promise about nothing. */}
            <p className="max-w-[22ch] text-balance text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-fg sm:text-5xl">
              Everyone&rsquo;s a genius <span className="text-brand">after the game.</span>
            </p>
            <p className="mt-6 max-w-[52ch] text-pretty text-base leading-relaxed text-fg-muted sm:text-lg">
              Tipsters screenshot the winners and quietly delete the rest. We built oobee bets so
              that can&rsquo;t happen. Here is one game, followed from the news to the final score.
            </p>

            <div className="mt-10 sm:mt-14">
              <HowItWorks />
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- about us */}
      <section id="about" aria-labelledby="about-heading" className="border-t border-border">
        <div className="shell grid gap-12 py-24 sm:py-32 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <h2 id="about-heading" className="text-4xl font-semibold tracking-[-0.03em] sm:text-5xl lg:sticky lg:top-24 lg:self-start">
            About us
          </h2>

          <div>
            <StoryReveal {...STORY} />

            <ul className="mt-20 grid grid-cols-3 gap-3 sm:mt-28 sm:gap-6" aria-label="The team">
              {TEAM.map((m) => (
                <TeamCard key={m.name} member={m} />
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------- our services */}
      <section id="services" aria-labelledby="services-heading" className="border-t border-border">
        <div className="shell grid gap-12 py-24 sm:py-32 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <h2 id="services-heading" className="text-4xl font-semibold tracking-[-0.03em] sm:text-5xl lg:sticky lg:top-24 lg:self-start">
            Our services
          </h2>

          <div>
            <p className="max-w-[30ch] text-balance text-2xl font-medium leading-snug tracking-[-0.02em] text-fg sm:text-[2.125rem] sm:leading-[1.2]">
              oobee bets offers sports betting insights based on our novel{" "}
              <span className="text-brand">SSA framework.</span>
            </p>
            <p className="mt-6 max-w-[62ch] text-pretty text-base leading-relaxed text-fg-muted sm:text-lg">
              We didn&rsquo;t start out in sports betting. We saw an opportunity for a new
              framework to handle new types of data, for all types of predictive modeling.
            </p>
            {/* TODO(owner): how the idea for the SSA framework came about goes here. */}

            <ol className="mt-16 border-t border-border sm:mt-20">
              {SERVICES.map((s) => (
                <ServiceRow key={s.title} service={s} />
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- close */}
      <section id="join" aria-labelledby="close-heading" className="border-t border-border">
        <div className="shell grid gap-6 py-24 sm:py-32 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:items-end lg:gap-16">
          <h2 id="close-heading" className="max-w-[17ch] text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
            Every pick, settled in public. <span className="text-brand">Be first through the door.</span>
          </h2>
          {/* The page's one form: the hero's button, the Sign up tab and the
              phone's sticky bar all lead here. */}
          <JoinWaitlistForm formToken={issueFormToken()} />
        </div>
      </section>

      <StickyJoin />
    </>
  );
}

function TeamCard({ member }: { member: TeamMember }) {
  return (
    <li>
      <div className="relative aspect-[4/5] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
        {member.photo ? (
          <Image
            src={member.photo}
            alt={`${member.name}${member.role ? `, ${member.role.toLowerCase()} of ${SITE.name}` : ""}`}
            fill
            sizes="(min-width: 1024px) 18rem, 33vw"
            className="object-cover"
          />
        ) : (
          // No headshot yet: the initial, set large and quiet, holds the
          // frame at the size the photo will take.
          <span
            aria-hidden="true"
            className="absolute inset-0 grid place-items-center text-6xl font-semibold tracking-[-0.04em] text-fg-subtle/60 sm:text-8xl"
          >
            {member.name.charAt(0)}
          </span>
        )}
      </div>
      <p className="mt-3 text-base font-semibold tracking-tight text-fg sm:mt-4 sm:text-lg">{member.name}</p>
      {member.role && <p className="text-sm text-fg-muted">{member.role}</p>}
      {member.bio && <p className="mt-2 text-sm leading-relaxed text-fg-muted">{member.bio}</p>}
    </li>
  );
}

function ServiceRow({ service }: { service: Service }) {
  const Icon = service.icon;
  const soon = service.when !== "At launch";
  return (
    <li className="grid gap-4 border-b border-border py-10 sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] sm:gap-10 sm:py-12">
      <div>
        <h3 className="flex items-center gap-3 text-xl font-semibold tracking-tight text-fg sm:text-2xl">
          <Icon className="size-5 shrink-0 text-brand" aria-hidden />
          {service.title}
        </h3>
        <p
          className={cn(
            "mt-3 inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium",
            soon ? "border-border-strong text-fg-muted" : "border-brand/40 text-brand",
          )}
        >
          <span className={cn("size-1.5 rounded-full", soon ? "bg-fg-muted" : "bg-brand")} aria-hidden="true" />
          {service.when}
        </p>
      </div>
      <div>
        <p className="max-w-[56ch] text-pretty text-base leading-relaxed text-fg-muted sm:text-lg">{service.body}</p>
        {soon && <AssistantPreview />}
      </div>
    </li>
  );
}

/**
 * What talking to oobee could look like. The assistant doesn't exist yet, and
 * the preview says so on its face: the exchange is written to show the idea,
 * not quoted from a product.
 */
function AssistantPreview() {
  return (
    <figure className="mt-8 max-w-md rounded-[var(--radius-card)] border border-border bg-surface p-4 sm:p-5">
      <div className="space-y-3 text-sm leading-relaxed">
        <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-surface-3 px-3.5 py-2.5 text-fg">
          I mostly bet NFL totals, small stakes. What on today&rsquo;s list fits how I bet?
        </p>
        <div className="flex max-w-[90%] items-start gap-2.5">
          <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full border-[3px] border-brand" aria-hidden="true" />
          <p className="rounded-2xl rounded-tl-md border border-brand/25 bg-brand/[0.06] px-3.5 py-2.5 text-fg">
            You&rsquo;ve done best on unders in divisional games. Two picks today match that &mdash;
            want them ranked by confidence?
          </p>
        </div>
      </div>
      <figcaption className="mt-4 border-t border-border pt-3 text-xs text-fg-muted">
        Concept preview. The assistant isn&rsquo;t live yet.
      </figcaption>
    </figure>
  );
}
