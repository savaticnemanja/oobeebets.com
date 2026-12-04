import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { toString as qrSvg } from "qrcode";
import { getAuth, needsTwoFactorForAdmin } from "@/lib/auth";
import { getTwoFactorState } from "@/lib/two-factor";
import { RECOVERY_CODE_COUNT, otpauthUri } from "@/lib/totp";
import { safeNextPath } from "@/lib/safe-next";
import { SITE } from "@/lib/site";
import { formatDate } from "@/lib/i18n/format";
import { DocPage, DocSection } from "@/components/doc-page";
import { CopyButton } from "@/components/admin/api-keys";
import { BeginSetupButton, DisableTwoFactorForm, RegenerateCodesForm, SetupFlow } from "@/components/two-factor";

export const metadata: Metadata = {
  title: "Two-factor",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Two-factor sign-in, from Settings → Security. Required of admins: /admin
 * sends one here (?next=/admin) until it's on, and back once it is. Off, set
 * up (scan, then confirm with a code and the password), or on (recovery
 * codes, turning it off).
 */
export default async function TwoFactorSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; low?: string }>;
}) {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=/settings/two-factor");
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const state = await getTwoFactorState(auth.user.id);
  const admin = auth.user.role === "admin";

  const qr = state.pendingSecret
    ? await qrSvg(otpauthUri(state.pendingSecret, auth.user.email, SITE.name), {
        type: "svg",
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#000000", light: "#ffffff" },
      })
    : null;

  return (
    <DocPage title="Two-factor" back={{ href: "/settings", label: "Settings" }}>
      {needsTwoFactorForAdmin(auth) && (
        <div className="border-b border-border px-4 py-4">
          <p
            role="status"
            className="flex gap-3 rounded-lg border border-pending/30 bg-pending-dim px-4 py-3 text-sm text-fg"
          >
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden="true" />
            <span>
              Admins need two-factor sign-in. Set it up here to open the admin panel; it takes a minute and an
              authenticator app.
            </span>
          </p>
        </div>
      )}

      {auth.twoFactor ? (
        <>
          <DocSection title="On">
            <p className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0 text-hit" aria-hidden="true" />
              <span>
                On since <span className="text-fg">{state.enabledAt ? formatDate(state.enabledAt) : "—"}</span>. Signing
                in asks for a code from your authenticator app after your password.
              </span>
            </p>
          </DocSection>

          <DocSection id="recovery" title="Recovery codes">
            <p>
              <span className="text-fg">
                {state.recoveryCodesLeft} of {RECOVERY_CODE_COUNT}
              </span>{" "}
              left. Each signs you in once if you lose your phone. Making new ones voids the old.
            </p>
            {(params.low === "1" || state.recoveryCodesLeft <= 3) && (
              <p className="flex gap-3 rounded-lg border border-pending/30 bg-pending-dim px-4 py-3 text-sm text-fg">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden="true" />
                <span>You&rsquo;re running low. Make new ones now, while you can still sign in.</span>
              </p>
            )}
            <div className="pt-1 text-fg">
              <RegenerateCodesForm email={auth.user.email} />
            </div>
          </DocSection>

          <DocSection title="Turn off">
            <p>Signing in will take your password alone again.</p>
            <div className="pt-1 text-fg">
              <DisableTwoFactorForm email={auth.user.email} isAdmin={admin} />
            </div>
          </DocSection>
        </>
      ) : state.pendingSecret && qr ? (
        <DocSection title="Set it up">
          <SetupFlow
            email={auth.user.email}
            next={next}
            scan={
              <li className="space-y-3">
                <p>
                  <span className="font-medium text-fg">1. Scan this with an authenticator app</span> — 1Password, Google
                  Authenticator, Authy, or the one built into your password manager.
                </p>
                <div
                  role="img"
                  aria-label="QR code for your authenticator app"
                  className="size-44 rounded-lg bg-white p-2 [&>svg]:size-full"
                  dangerouslySetInnerHTML={{ __html: qr }}
                />
                <div>
                  <p className="text-xs text-fg-subtle">Can&rsquo;t scan it? Enter this key in the app instead:</p>
                  <div className="mt-1.5 flex items-center gap-1">
                    <code className="select-all rounded-md border border-border bg-black/40 px-3 py-1.5 font-mono text-sm text-fg">
                      {state.pendingSecret.match(/.{1,4}/g)?.join(" ")}
                    </code>
                    <CopyButton text={state.pendingSecret} label="Copy the key" />
                  </div>
                </div>
              </li>
            }
          />
        </DocSection>
      ) : (
        <DocSection title="Off">
          <p>
            With two-factor on, signing in takes your password <em>and</em> a 6-digit code from an app on your phone, so
            a stolen password alone can&rsquo;t get into your account.
            {admin ? " Admins need it to open the admin panel." : ""}
          </p>
          <div className="pt-1">
            <BeginSetupButton key="start" />
          </div>
        </DocSection>
      )}
    </DocPage>
  );
}
