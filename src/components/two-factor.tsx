"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, KeyRound, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CopyButton } from "@/components/admin/api-keys";
import {
  beginTwoFactorSetupAction,
  confirmTwoFactorSetupAction,
  disableTwoFactorAction,
  regenerateRecoveryCodesAction,
  verifyLoginCodeAction,
  type CodesState,
} from "@/app/actions/two-factor";
import type { ActionState } from "@/lib/validation";

/**
 * Two-factor's forms: the code at sign-in (/login/two-factor), and setting it
 * up, new recovery codes and turning it off (/settings/two-factor).
 */

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg border border-miss/30 bg-miss-dim px-4 py-3 text-sm text-miss">
      {children}
    </p>
  );
}

function FieldError({ errors, id }: { errors?: string[]; id: string }) {
  if (!errors?.length) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-miss">
      {errors[0]}
    </p>
  );
}

/** Six digits from the app, a recovery code, or (`either`) whichever they have. */
function CodeInput({
  id,
  label = "Code from your authenticator app",
  errors,
  kind = "app",
  autoFocus,
}: {
  id: string;
  label?: string;
  errors?: string[];
  kind?: "app" | "recovery" | "either";
  autoFocus?: boolean;
}) {
  const app = kind === "app";
  return (
    <div>
      <Label htmlFor={id}>{kind === "recovery" ? "Recovery code" : label}</Label>
      <Input
        id={id}
        name="code"
        required
        autoFocus={autoFocus}
        autoComplete={app ? "one-time-code" : "off"}
        inputMode={app ? "numeric" : "text"}
        pattern={app ? "[0-9 ]{6,7}" : undefined}
        maxLength={app ? 7 : 20}
        placeholder={kind === "recovery" ? "xxxxx-xxxxx" : "123456"}
        spellCheck={false}
        className="mt-1.5 font-mono tracking-widest"
        aria-invalid={Boolean(errors)}
        aria-describedby={errors ? `${id}-error` : undefined}
      />
      <FieldError errors={errors} id={`${id}-error`} />
    </div>
  );
}

/* --------------------------------------------------------------- sign-in */

export function LoginCodeForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(verifyLoginCodeAction, null);
  const [recovery, setRecovery] = useState(false);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  // A refusal without a field (expired, too many tries) means starting over.
  const over = state && !state.ok && !fe;

  return (
    <form action={action} className="space-y-4">
      {over && (
        <Alert>
          {state.error}{" "}
          <Link href="/login" className="font-medium underline">
            Sign in again
          </Link>
        </Alert>
      )}
      <CodeInput key={recovery ? "r" : "a"} id="code" kind={recovery ? "recovery" : "app"} errors={fe?.code} autoFocus />
      <Button type="submit" className="w-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        Verify
      </Button>
      <button
        type="button"
        onClick={() => setRecovery((r) => !r)}
        className="w-full text-center text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline"
      >
        {recovery ? "Use the code from your app instead" : "Lost your phone? Use a recovery code"}
      </button>
    </form>
  );
}

/* ----------------------------------------------------------------- setup */

export function BeginSetupButton({
  label = "Set up two-factor",
  variant = "default",
}: {
  label?: string;
  variant?: "default" | "ghost";
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={variant}
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await beginTwoFactorSetupAction();
          if (r && !r.ok) toast.error(r.error);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
      {label}
    </Button>
  );
}

/** Shown once, straight after they're made: copy, download, or write them down. */
export function RecoveryCodes({ codes, email }: { codes: string[]; email: string }) {
  const text = codes.join("\n");
  const file = `oobee bets recovery codes for ${email}\nEach works once, in place of a code from your authenticator app.\n\n${text}\n`;
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-lg border border-pending/30 bg-pending-dim px-4 py-3 text-sm">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden="true" />
        <div>
          <p className="font-medium text-fg">Save these recovery codes now. They won&rsquo;t be shown again.</p>
          <p className="mt-0.5 text-fg-muted">
            If you lose your phone, each one signs you in once instead of a code. Keep them somewhere safe, like a
            password manager.
          </p>
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-border bg-black/40 px-4 py-3 font-mono text-sm text-fg">
        {codes.map((c) => (
          <li key={c} className="select-all">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={text} label="Copy the codes" className="h-9 border border-border px-3" />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([file], { type: "text/plain" }));
            const a = Object.assign(document.createElement("a"), { href: url, download: "oobee-bets-recovery-codes.txt" });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download aria-hidden="true" />
          Download
        </Button>
      </div>
    </div>
  );
}

/**
 * Setting it up: `scan` is step 1 (the QR code, rendered on the server), then
 * the code and password. Once it's on, the whole section becomes the recovery
 * codes and nothing else — no QR code still on show, no "start over" that
 * would only be refused.
 */
export function SetupFlow({ scan, email, next }: { scan: React.ReactNode; email: string; next: string | null }) {
  const [state, action, pending] = useActionState<CodesState, FormData>(confirmTwoFactorSetupAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <p role="status" className="flex gap-3 rounded-lg border border-hit/30 bg-hit-dim px-4 py-3 text-sm text-hit">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Two-factor is on. Every other device has been signed out.</span>
        </p>
        <RecoveryCodes codes={state.codes} email={email} />
        {/* A full load: the page under this still shows the setup it was. */}
        <Button asChild className="rounded-full">
          <a href={next ?? "/settings/two-factor"}>{next === "/admin" ? "I've saved them — open the admin panel" : "I've saved them"}</a>
        </Button>
      </div>
    );
  }

  return (
    <>
      <ol className="space-y-6">
        {scan}
        <li className="space-y-3">
          <p>
            <span className="font-medium text-fg">2. Enter the code it shows</span>, and your password.
          </p>
          <form action={action} className="space-y-4 text-fg">
            {state && !state.ok && !fe && <Alert>{state.error}</Alert>}
            <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
            <CodeInput id="setup-code" label="The 6-digit code the app shows" errors={fe?.code} />
            <div>
              <Label htmlFor="setup-password">Your password</Label>
              <Input
                id="setup-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="mt-1.5"
                aria-invalid={Boolean(fe?.password)}
                aria-describedby={fe?.password ? "setup-password-error" : "setup-password-hint"}
              />
              {fe?.password ? (
                <FieldError errors={fe.password} id="setup-password-error" />
              ) : (
                <p id="setup-password-hint" className="mt-1.5 text-xs text-fg-subtle">
                  To confirm it&rsquo;s you. Turning it on signs out every other device.
                </p>
              )}
            </div>
            <Button type="submit" className="rounded-full" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
              Turn on two-factor
            </Button>
          </form>
        </li>
      </ol>
      <div className="pt-2">
        <BeginSetupButton key="restart" label="Start over with a new code" variant="ghost" />
      </div>
    </>
  );
}

/* ------------------------------------------------------- with it switched on */

export function RegenerateCodesForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<CodesState, FormData>(regenerateRecoveryCodesAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const router = useRouter();
  const [shown, setShown] = useState<string[] | null>(null);
  const [last, setLast] = useState(state);
  if (last !== state) {
    setLast(state);
    if (state?.ok) setShown(state.codes);
  }

  if (shown) {
    return (
      <div className="space-y-3">
        <RecoveryCodes codes={shown} email={email} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setShown(null);
            router.refresh(); // the "codes left" count
          }}
        >
          I&rsquo;ve saved them
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      {state && !state.ok && !fe && <Alert>{state.error}</Alert>}
      <div className="min-w-48 flex-1">
        <CodeInput id="regen-code" label="Code from your app, or a recovery code" kind="either" errors={fe?.code} />
      </div>
      <Button type="submit" variant="outline" className="rounded-full" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
        New recovery codes
      </Button>
    </form>
  );
}

export function DisableTwoFactorForm({ email, isAdmin }: { email: string; isAdmin: boolean }) {
  // The toast is raised as the answer arrives: done, the page re-renders as
  // "off" and this form is gone before an effect on the state would run.
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await disableTwoFactorAction(prev, fd);
    if (r?.ok) toast.success(r.message ?? "Two-factor is off.");
    return r;
  }, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && !fe && <Alert>{state.error}</Alert>}
      {isAdmin && (
        <p className="flex gap-3 rounded-lg border border-pending/30 bg-pending-dim px-4 py-3 text-sm text-fg">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden="true" />
          <span>
            Admins need two-factor. Turning it off locks the admin panel and stops your API keys until you turn it on
            again.
          </span>
        </p>
      )}
      <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      <div>
        <Label htmlFor="off-password">Your password</Label>
        <Input
          id="off-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1.5"
          aria-invalid={Boolean(fe?.password)}
          aria-describedby={fe?.password ? "off-password-error" : undefined}
        />
        <FieldError errors={fe?.password} id="off-password-error" />
      </div>
      <CodeInput id="off-code" label="Code from your app, or a recovery code" kind="either" errors={fe?.code} />
      <Button type="submit" variant="danger" className="rounded-full" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        Turn off two-factor
      </Button>
    </form>
  );
}
