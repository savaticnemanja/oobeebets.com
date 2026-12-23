import type { Metadata } from "next";
import { Download, KeyRound } from "lucide-react";
import { requireAdminPage } from "@/lib/auth";
import {
  API_KEY_EXPIRY,
  API_KEY_EXPIRY_VALUES,
  DEFAULT_API_KEY_EXPIRY,
  MAX_KEYS_PER_ADMIN,
  listApiKeys,
  type ApiKeyRow,
} from "@/lib/api-keys";
import { SITE } from "@/lib/site";
import { PageHeader, Panel } from "@/components/admin/kit";
import { CopyBlock, CreateKeyForm, RevokeKeyButton } from "@/components/admin/api-keys";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "API keys" };

export const dynamic = "force-dynamic";

/**
 * Admin API keys: each admin makes their own, for scripts and for Claude (the
 * oobee-admin skill). A key does what its admin can do here, through
 * /api/admin/v1, and every action it takes is in Activity under their name,
 * marked with the key. Any admin can revoke any key, so whoever spots a leak
 * can stop it.
 */

type KeyState = "active" | "expired" | "revoked";

function stateOf(k: ApiKeyRow, now: number): KeyState {
  if (k.revokedAt) return "revoked";
  if (k.expiresAt && k.expiresAt.getTime() <= now) return "expired";
  return "active";
}

const STATE_BADGE = { active: "hit", expired: "void", revoked: "miss" } as const;

function KeyTable({ rows, showOwner, now }: { rows: ApiKeyRow[]; showOwner?: boolean; now: number }) {
  return (
    // relative: the sr-only header is absolutely positioned, and would escape
    // the scroller (widening the whole page on a phone) without one here.
    <div className="relative -mx-5 overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-fg-subtle">
            <th scope="col" className="px-5 py-2 font-medium">Key</th>
            {showOwner && <th scope="col" className="px-3 py-2 font-medium">Admin</th>}
            <th scope="col" className="px-3 py-2 font-medium">Created</th>
            <th scope="col" className="px-3 py-2 font-medium">Last used</th>
            <th scope="col" className="px-3 py-2 font-medium">Expires</th>
            <th scope="col" className="px-5 py-2 text-right font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((k) => {
            const state = stateOf(k, now);
            return (
              <tr key={k.id} className={state === "active" ? undefined : "text-fg-subtle"}>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className={state === "active" ? "font-medium text-fg" : undefined}>{k.name}</span>
                    {state !== "active" && <Badge variant={STATE_BADGE[state]}>{state}</Badge>}
                  </div>
                  <code className="mt-0.5 block font-mono text-xs text-fg-subtle">{k.hint}…</code>
                </td>
                {showOwner && (
                  <td className="px-3 py-3 text-xs text-fg-muted">
                    {k.owner.displayName?.trim() || `@${k.owner.username}`}
                    <span className="block text-fg-subtle">{k.owner.email}</span>
                  </td>
                )}
                <td className="num px-3 py-3 text-xs text-fg-subtle">
                  <LocalTime at={k.createdAt} format="date" year="2-digit" />
                </td>
                <td className="num px-3 py-3 text-xs text-fg-subtle">
                  {k.lastUsedAt ? (
                    <>
                      <LocalTime at={k.lastUsedAt} format="ago" />
                      {k.lastUsedIp && <span className="block">{k.lastUsedIp}</span>}
                    </>
                  ) : (
                    "Never"
                  )}
                </td>
                <td className="num px-3 py-3 text-xs text-fg-subtle">
                  {state === "revoked" && k.revokedAt ? (
                    <>
                      revoked <LocalTime at={k.revokedAt} format="ago" />
                    </>
                  ) : k.expiresAt ? (
                    <LocalTime at={k.expiresAt} format="date" year="2-digit" />
                  ) : (
                    "Never"
                  )}
                </td>
                <td className="px-5 py-3 text-right">
                  {state === "active" && (
                    <RevokeKeyButton keyId={k.id} name={k.name} owner={showOwner ? k.owner.email : null} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const PROMPTS = [
  "What needs my attention on oobee today?",
  "Settle the picks that are waiting, from the final scores.",
  "Put Chiefs −3 on Sunday's slate at 2 units, 70% confidence, with a short write-up.",
  "Load tonight's bets from slate.csv into Kashi's sheets.",
  "Go through the open reports and dismiss the ones that aren't really abuse.",
  "Invite the next five confirmed people on the waitlist.",
];

export default async function AdminApiKeysPage() {
  const auth = await requireAdminPage();
  const keys = await listApiKeys();
  // eslint-disable-next-line react-hooks/purity -- a server render, once per request: "has it expired" is the point
  const now = Date.now();

  const mine = keys.filter((k) => k.owner.id === auth.user.id);
  const others = keys.filter((k) => k.owner.id !== auth.user.id);
  const liveMine = mine.filter((k) => stateOf(k, now) === "active").length;

  const origin = SITE.url.replace(/\/$/, "");
  const install = [
    "mkdir -p ~/.claude/skills/oobee-admin && \\",
    `curl -fsS -H "Authorization: Bearer $OOBEE_ADMIN_API_KEY" \\`,
    `  ${origin}/api/admin/v1/skill -o ~/.claude/skills/oobee-admin/SKILL.md`,
  ].join("\n");

  return (
    <div>
      <PageHeader
        title="API keys"
        description="Keys that act as you: anything you can do in this console, a key can do through the admin API. Give one to Claude and ask it to do the work."
        info={
          <>
            A key does what you can do here, as you, through /api/admin/v1. Every action it takes is in Activity under
            your name, marked with the key. A key stops working when it&rsquo;s revoked, when it expires, when you stop
            being an admin, or while your two-factor sign-in is off. Any admin can revoke any key. Keys can&rsquo;t make
            or revoke keys; only this page can.
          </>
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          <Panel
            title="New key"
            description={
              liveMine >= MAX_KEYS_PER_ADMIN
                ? `You have ${MAX_KEYS_PER_ADMIN} live keys, the most one admin can hold. Revoke one you no longer use first.`
                : "One per thing that uses it, so you can revoke one without breaking the others."
            }
          >
            <CreateKeyForm
              expiries={API_KEY_EXPIRY_VALUES.map((v) => ({ value: v, label: API_KEY_EXPIRY[v].label }))}
              defaultExpiry={DEFAULT_API_KEY_EXPIRY}
              atLimit={liveMine >= MAX_KEYS_PER_ADMIN}
            />
          </Panel>

          <Panel title="Your keys" description="Live keys, and any revoked or expired in the last 30 days.">
            {mine.length > 0 ? (
              <KeyTable rows={mine} now={now} />
            ) : (
              <p className="flex items-center gap-2 text-sm text-fg-muted">
                <KeyRound className="size-4 text-fg-subtle" aria-hidden="true" />
                No keys yet. Make one above to use the admin API or Claude.
              </p>
            )}
          </Panel>

          {others.length > 0 && (
            <Panel title="Other admins' keys" description="You can revoke these too, if one leaks or its owner has left.">
              <KeyTable rows={others} showOwner now={now} />
            </Panel>
          )}
        </div>

        <Panel title="Use it with Claude" description="Claude Code, with the oobee-admin skill." className="xl:sticky xl:top-8">
          <ol className="space-y-5 text-sm text-fg-muted">
            <li>
              <p>
                <span className="font-medium text-fg">1. Keep the key in your shell.</span> Make a key, then add the
                export line it shows you to <code className="font-mono text-xs">~/.zshrc</code> and open a new terminal.
              </p>
            </li>
            <li>
              <p className="mb-2">
                <span className="font-medium text-fg">2. Install the skill.</span>
              </p>
              <CopyBlock text={install} label="Copy the install command" wrap />
              <Button variant="link" size="sm" asChild className="mt-1 h-auto px-0 text-xs">
                <a href="/api/admin/v1/skill" download="SKILL.md">
                  <Download aria-hidden="true" />
                  Or download SKILL.md
                </a>
              </Button>
            </li>
            <li>
              <p className="mb-2">
                <span className="font-medium text-fg">3. Ask Claude.</span> Start <code className="font-mono text-xs">claude</code>{" "}
                anywhere and ask in plain words. For example:
              </p>
              <ul className="space-y-1.5 text-xs">
                {PROMPTS.map((p) => (
                  <li key={p} className="rounded-md border border-border bg-surface-2 px-2.5 py-1.5 text-fg-muted">
                    &ldquo;{p}&rdquo;
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-fg-subtle">
                Claude asks you before anything public or hard to undo: publishing, settling, emails, role changes and
                suspensions.
              </p>
            </li>
          </ol>
        </Panel>
      </div>
    </div>
  );
}
