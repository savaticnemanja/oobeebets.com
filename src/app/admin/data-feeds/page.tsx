import type { Metadata } from "next";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { requireAdminPage } from "@/lib/auth";
import { getFeedStatus } from "@/lib/odds/sync";
import { PROVIDERS, canStoreKeys, listProviderKeyStatus, type ProviderKeyStatus } from "@/lib/provider-keys";
import { PageHeader, Panel } from "@/components/admin/kit";
import { ProviderKeyForm, RemoveProviderKeyButton } from "@/components/admin/provider-keys";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Data feeds" };

export const dynamic = "force-dynamic";

/**
 * The API keys the site pulls its data with — The Odds API and BALLDONTLIE —
 * set and replaced here instead of in the server's .env. A key saved here
 * wins over .env; removing it falls back to .env (lib/provider-keys.ts).
 */

const SOURCE: Record<ProviderKeyStatus["source"], { label: string; variant: "hit" | "brand" | "pending" }> = {
  admin: { label: "Key set here", variant: "hit" },
  env: { label: "Key from .env", variant: "brand" },
  none: { label: "Off — no key", variant: "pending" },
};

export default async function AdminDataFeedsPage() {
  await requireAdminPage();
  const [statuses, odds] = await Promise.all([listProviderKeyStatus(), getFeedStatus()]);
  const storable = canStoreKeys();

  return (
    <div>
      <PageHeader
        title="Data feeds"
        description="The API keys the site gets its odds, scores and player stats with. Paste a new key to switch to it at once — no redeploy."
        info={
          <>
            A key saved here is used instead of the one in the server&rsquo;s .env; remove it and the .env key is used
            again. Each key is checked with its provider before it&rsquo;s saved, stored encrypted, and never shown
            again — only its last four characters. Every change is in Activity.
          </>
        }
      />

      {!storable && (
        <p className="mb-6 flex items-start gap-2 rounded-lg border border-miss/30 bg-miss-dim px-4 py-3 text-sm text-miss">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Keys can&rsquo;t be saved here yet: set PROVIDER_KEYS_SECRET in the server&rsquo;s .env (any long random
          string) and restart.
        </p>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        {statuses.map((s) => {
          const p = PROVIDERS[s.provider];
          const src = SOURCE[s.source];
          return (
            <Panel
              key={s.provider}
              id={`feed-${s.provider}`}
              title={p.label}
              description={p.feed}
              action={
                <a
                  href={p.site}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-fg-muted transition-colors hover:text-brand"
                >
                  Account
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              }
            >
              <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-fg-subtle">Status</dt>
                <dd>
                  <Badge variant={src.variant}>{src.label}</Badge>
                </dd>
                {s.hint !== null && (
                  <>
                    <dt className="text-fg-subtle">In use</dt>
                    <dd className="font-mono text-xs text-fg">{s.hint ? `…${s.hint}` : "(short key)"}</dd>
                  </>
                )}
                {s.saved && (
                  <>
                    <dt className="text-fg-subtle">Saved</dt>
                    <dd className="text-xs text-fg-muted">
                      <LocalTime at={s.saved.at} format="ago" />
                      {s.saved.by && <> by @{s.saved.by}</>}
                    </dd>
                  </>
                )}
                <dt className="text-fg-subtle">.env fallback</dt>
                <dd className="text-xs text-fg-muted">{s.envSet ? `${p.env} is set` : `${p.env} is empty`}</dd>
                {s.provider === "odds" && s.source !== "none" && (
                  <>
                    <dt className="text-fg-subtle">Credits left</dt>
                    <dd className="num text-xs text-fg-muted">
                      {odds.creditsRemaining !== null ? odds.creditsRemaining.toLocaleString("en-US") : "Not known until the next refresh"}
                    </dd>
                  </>
                )}
              </dl>

              {s.unreadable && (
                <p className="mb-4 rounded-lg border border-miss/30 bg-miss-dim px-3 py-2 text-xs text-miss">
                  The key saved here can&rsquo;t be decrypted (the server&rsquo;s secret changed), so it isn&rsquo;t
                  being used. Enter it again.
                </p>
              )}

              {storable && <ProviderKeyForm provider={s.provider} label={p.label} hasKey={s.source !== "none"} />}

              {s.saved && (
                <div className="mt-3">
                  <RemoveProviderKeyButton provider={s.provider} label={p.label} envSet={s.envSet} />
                </div>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
