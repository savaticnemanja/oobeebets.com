"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditLog, users } from "@/db/schema";
import { createSession, getAuth, rateLimit, verifyPassword, type AuthContext } from "@/lib/auth";
import {
  beginSetup,
  checkCode,
  clearLoginChallenge,
  confirmSetup,
  disableTwoFactor,
  MAX_CHALLENGE_ATTEMPTS,
  readLoginChallenge,
  replaceRecoveryCodes,
  spendAttempt,
} from "@/lib/two-factor";
import type { ActionState } from "@/lib/validation";

/**
 * Two-factor: the code at sign-in, and turning it on and off from
 * /settings/two-factor. See lib/two-factor.ts for how it fits together.
 */

const SIGNED_OUT = "Your session expired — sign in again.";
const WRONG = "That code isn't right. Check your authenticator app and try again.";
const USED = "That code was just used. Wait for the next one, then try again.";
/** Per account, across every challenge and form: a guesser needs the password for each challenge too. */
const CODE_LIMIT = 10;
const CODE_WINDOW_MS = 15 * 60 * 1000;

async function audit(userId: string, email: string, action: string, meta?: Record<string, unknown>) {
  await db.insert(auditLog).values({ actorId: userId, actorEmail: email, action, entity: "user", entityId: userId, meta: meta ?? null });
}

function revalidateSecurity() {
  revalidatePath("/settings");
  revalidatePath("/settings/two-factor");
  // The console's own guard reads it too.
  revalidatePath("/admin", "layout");
}

/* --------------------------------------------------------------- sign-in */

export async function verifyLoginCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const challenge = await readLoginChallenge();
  if (!challenge) return { ok: false, error: "This sign-in has expired. Enter your email and password again." };

  const code = String(formData.get("code") ?? "").trim();
  if (!code) return { ok: false, error: "Enter the code", fieldErrors: { code: ["Enter the code"] } };

  // Counted before it's checked: five tries per password.
  if (!(await spendAttempt(challenge.tokenHash))) {
    await clearLoginChallenge(challenge.tokenHash);
    return { ok: false, error: "Too many wrong codes. Enter your email and password again." };
  }
  if (!(await rateLimit("2fa:code", challenge.userId, CODE_LIMIT, CODE_WINDOW_MS))) {
    return { ok: false, error: "Too many tries. Wait 15 minutes, then sign in again." };
  }

  const [user] = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1);
  if (!user || user.suspendedAt) {
    await clearLoginChallenge(challenge.tokenHash);
    return { ok: false, error: "This account can't sign in." };
  }

  const result = await checkCode(user.id, code);
  if (!result.ok) {
    // `attempts` is the count before this one.
    const left = MAX_CHALLENGE_ATTEMPTS - 1 - challenge.attempts;
    if (left <= 0) {
      await clearLoginChallenge(challenge.tokenHash);
      return { ok: false, error: "Too many wrong codes. Enter your email and password again." };
    }
    const error = result.reason === "used" ? USED : `${WRONG} ${left} ${left === 1 ? "try" : "tries"} left.`;
    return { ok: false, error, fieldErrors: { code: [error] } };
  }

  await clearLoginChallenge(challenge.tokenHash);
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  if (result.method === "recovery") {
    await audit(user.id, user.email, "user.recovery_code_used", { left: result.recoveryCodesLeft });
  }
  await createSession(user.id, { mfa: true });

  // Down to the last few recovery codes: straight to where new ones are made.
  if (result.method === "recovery" && (result.recoveryCodesLeft ?? 0) <= 3) redirect("/settings/two-factor?low=1");
  redirect(challenge.next ?? "/home");
}

/* ----------------------------------------------------------------- setup */

export async function beginTwoFactorSetupAction(): Promise<ActionState> {
  const auth = await getAuth();
  if (!auth) return { ok: false, error: SIGNED_OUT };
  if (auth.twoFactor) return { ok: false, error: "Two-factor is already on." };
  await beginSetup(auth.user.id);
  revalidatePath("/settings/two-factor");
  return { ok: true };
}

export type CodesState =
  | { ok: true; message: string; codes: string[] }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }
  | null;

const confirmSchema = z.object({
  code: z.string().trim().min(1, "Enter the 6-digit code from the app"),
  password: z.string().min(1, "Enter your password"),
});

/**
 * Turns it on: the first code from the app proves it was set up right, and
 * the password proves it's the account's owner, not someone at a session
 * they left open (turning it on signs every other device out).
 */
export async function confirmTwoFactorSetupAction(_prev: CodesState, formData: FormData): Promise<CodesState> {
  const auth = await getAuth();
  if (!auth) return { ok: false, error: SIGNED_OUT };
  if (auth.twoFactor) return { ok: false, error: "Two-factor is already on." };

  const parsed = confirmSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), [i.message]]));
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fields", fieldErrors };
  }
  if (!(await rateLimit("2fa:code", auth.user.id, CODE_LIMIT, CODE_WINDOW_MS))) {
    return { ok: false, error: "Too many tries. Wait 15 minutes." };
  }
  if (!(await verifyPassword(parsed.data.password, auth.user.passwordHash))) {
    return { ok: false, error: "That isn't your password", fieldErrors: { password: ["That isn't your password"] } };
  }

  const codes = await confirmSetup(auth.user.id, parsed.data.code);
  if (!codes) {
    const error = "That code doesn't match. Check the app's clock is set automatically, and that you scanned this page's code.";
    return { ok: false, error, fieldErrors: { code: [error] } };
  }

  await audit(auth.user.id, auth.user.email, "user.two_factor_enabled");
  // No revalidation: re-rendering the page would swap the form holding the
  // recovery codes for the "it's on" view before they're saved. The pages
  // that care are dynamic, so the next one loaded is fresh anyway.
  return { ok: true, message: "Two-factor is on.", codes };
}

/* ------------------------------------------------------- with it switched on */

/** The authenticator or a recovery code, for a change made while signed in. */
async function confirmWithCode(auth: AuthContext, code: string): Promise<string | null> {
  if (!code.trim()) return "Enter a code from your authenticator app";
  if (!(await rateLimit("2fa:code", auth.user.id, CODE_LIMIT, CODE_WINDOW_MS))) return "Too many tries. Wait 15 minutes.";
  const r = await checkCode(auth.user.id, code);
  return r.ok ? null : r.reason === "used" ? USED : WRONG;
}

/** New recovery codes; the old ones stop working. */
export async function regenerateRecoveryCodesAction(_prev: CodesState, formData: FormData): Promise<CodesState> {
  const auth = await getAuth();
  if (!auth) return { ok: false, error: SIGNED_OUT };
  if (!auth.twoFactor) return { ok: false, error: "Two-factor isn't on." };

  const bad = await confirmWithCode(auth, String(formData.get("code") ?? ""));
  if (bad) return { ok: false, error: bad, fieldErrors: { code: [bad] } };

  const codes = await replaceRecoveryCodes(auth.user.id);
  await audit(auth.user.id, auth.user.email, "user.recovery_codes_regenerated");
  // Not revalidated, for the reason confirmTwoFactorSetupAction gives; the
  // form refreshes the page once they're saved.
  return { ok: true, message: "New recovery codes. The old ones no longer work.", codes };
}

/**
 * Turns it off: password and a code. An admin can, but it ends their admin
 * powers (and their API keys' use) until they turn it on again — the page
 * says so before they do.
 */
export async function disableTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await getAuth();
  if (!auth) return { ok: false, error: SIGNED_OUT };
  if (!auth.twoFactor) return { ok: false, error: "Two-factor isn't on." };

  const password = String(formData.get("password") ?? "");
  if (!password) return { ok: false, error: "Enter your password", fieldErrors: { password: ["Enter your password"] } };
  // Limited before the password is checked, as changing the password is: else
  // a session left open is a place to guess the password without a limit.
  if (!(await rateLimit("2fa:code", auth.user.id, CODE_LIMIT, CODE_WINDOW_MS))) {
    return { ok: false, error: "Too many tries. Wait 15 minutes." };
  }
  if (!(await verifyPassword(password, auth.user.passwordHash))) {
    return { ok: false, error: "That isn't your password", fieldErrors: { password: ["That isn't your password"] } };
  }
  const bad = await confirmWithCode(auth, String(formData.get("code") ?? ""));
  if (bad) return { ok: false, error: bad, fieldErrors: { code: [bad] } };

  await disableTwoFactor(auth.user.id);
  await audit(auth.user.id, auth.user.email, "user.two_factor_disabled");
  revalidateSecurity();
  return {
    ok: true,
    message:
      auth.user.role === "admin"
        ? "Two-factor is off. The admin panel and your API keys are locked until you turn it on again."
        : "Two-factor is off.",
  };
}
