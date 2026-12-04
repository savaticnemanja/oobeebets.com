import "server-only";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginChallenges, recoveryCodes, sessions, userTwoFactor } from "@/db/schema";
import { SESSION_COOKIE, hashToken } from "@/lib/auth";
import {
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  looksLikeTotp,
  matchStep,
} from "@/lib/totp";

/**
 * Two-factor sign-in: an authenticator app's six-digit codes (lib/totp.ts),
 * with one-time recovery codes for when the phone is gone.
 *
 * Required of admins: getAuth grants admin powers only to an admin with it on,
 * and only on a session that passed it. Anyone else can turn it on too.
 *
 * Signing in with it on is two steps. The password makes a login challenge,
 * not a session (a short-lived cookie, 5 tries); the code turns the challenge
 * into a session marked as having passed the second factor.
 */

export const CHALLENGE_COOKIE = "oobee_2fa";
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const MAX_CHALLENGE_ATTEMPTS = 5;

export interface TwoFactorState {
  enabledAt: Date | null;
  /** A setup begun and not confirmed yet: the secret to show as a QR code. */
  pendingSecret: string | null;
  recoveryCodesLeft: number;
}

export async function getTwoFactorState(userId: string): Promise<TwoFactorState> {
  const [[row], [{ left }]] = await Promise.all([
    db.select().from(userTwoFactor).where(eq(userTwoFactor.userId, userId)).limit(1),
    db
      .select({ left: count() })
      .from(recoveryCodes)
      .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt))),
  ]);
  return {
    enabledAt: row?.enabledAt ?? null,
    pendingSecret: row && !row.enabledAt ? row.secret : null,
    recoveryCodesLeft: left,
  };
}

export async function isTwoFactorOn(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ on: userTwoFactor.enabledAt })
    .from(userTwoFactor)
    .where(and(eq(userTwoFactor.userId, userId), isNotNull(userTwoFactor.enabledAt)))
    .limit(1);
  return Boolean(row);
}

/* ------------------------------------------------------------------ setup */

/** A fresh secret to scan. Replaces an unconfirmed one; never touches one that's on. */
export async function beginSetup(userId: string): Promise<string | null> {
  const secret = generateSecret();
  const [row] = await db
    .insert(userTwoFactor)
    .values({ userId, secret })
    .onConflictDoUpdate({
      target: userTwoFactor.userId,
      set: { secret, lastStep: null, createdAt: new Date() },
      setWhere: isNull(userTwoFactor.enabledAt),
    })
    .returning({ secret: userTwoFactor.secret });
  return row?.secret ?? null;
}

/**
 * Turns it on, if `code` is right for the secret being set up. Marks the
 * session it was done from as verified and signs every other one out: they
 * never passed the second factor, and getAuth would refuse them from now on
 * anyway. Returns the recovery codes — the only time they exist in the clear.
 */
export async function confirmSetup(userId: string, code: string): Promise<string[] | null> {
  const [row] = await db
    .select()
    .from(userTwoFactor)
    .where(and(eq(userTwoFactor.userId, userId), isNull(userTwoFactor.enabledAt)))
    .limit(1);
  if (!row) return null;
  const step = matchStep(row.secret, code);
  if (step === null) return null;

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const codes = generateRecoveryCodes();
  const done = await db.transaction(async (tx) => {
    // Only while still being set up: of two confirmations at once, one wins.
    const [won] = await tx
      .update(userTwoFactor)
      .set({ enabledAt: new Date(), lastStep: step })
      .where(and(eq(userTwoFactor.userId, userId), isNull(userTwoFactor.enabledAt), eq(userTwoFactor.secret, row.secret)))
      .returning({ userId: userTwoFactor.userId });
    if (!won) return false;
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
    if (token) {
      const here = hashToken(token);
      await tx.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.tokenHash, here));
      await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, here)));
    }
    return true;
  });
  return done ? codes : null;
}

export async function disableTwoFactor(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(userTwoFactor).where(eq(userTwoFactor.userId, userId));
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.delete(loginChallenges).where(eq(loginChallenges.userId, userId));
  });
}

export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
  });
  return codes;
}

/* ------------------------------------------------------------ checking a code */

export type CodeCheck =
  | { ok: true; method: "app" | "recovery"; recoveryCodesLeft?: number }
  | { ok: false; reason: "wrong" | "used" };

/**
 * Checks a code from the authenticator, or a recovery code, for an account
 * with two-factor on. Each is spent by an update that only one request can
 * win: an app code moves `lastStep` past its step, a recovery code gets its
 * `usedAt` — so the same code can't be used twice, even at the same moment.
 */
export async function checkCode(userId: string, input: string): Promise<CodeCheck> {
  const [row] = await db
    .select()
    .from(userTwoFactor)
    .where(and(eq(userTwoFactor.userId, userId), isNotNull(userTwoFactor.enabledAt)))
    .limit(1);
  if (!row) return { ok: false, reason: "wrong" };

  if (looksLikeTotp(input)) {
    const step = matchStep(row.secret, input);
    if (step === null) return { ok: false, reason: "wrong" };
    const [won] = await db
      .update(userTwoFactor)
      .set({ lastStep: step })
      .where(
        and(
          eq(userTwoFactor.userId, userId),
          or(isNull(userTwoFactor.lastStep), lt(userTwoFactor.lastStep, step)),
        ),
      )
      .returning({ step: userTwoFactor.lastStep });
    return won ? { ok: true, method: "app" } : { ok: false, reason: "used" };
  }

  const [spent] = await db
    .update(recoveryCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(recoveryCodes.userId, userId),
        eq(recoveryCodes.codeHash, hashRecoveryCode(input)),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .returning({ id: recoveryCodes.id });
  if (!spent) return { ok: false, reason: "wrong" };
  const [{ left }] = await db
    .select({ left: count() })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
  return { ok: true, method: "recovery", recoveryCodesLeft: left };
}

/* ---------------------------------------------------------- sign-in challenge */

/** The password was right and two-factor is on: hold the sign-in here until the code. */
export async function startLoginChallenge(userId: string, next: string | null): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  // One sign-in in flight per account; anything older is stale.
  await db.delete(loginChallenges).where(or(eq(loginChallenges.userId, userId), lt(loginChallenges.expiresAt, new Date())));
  await db.insert(loginChallenges).values({
    tokenHash: hashToken(token),
    userId,
    next,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  (await cookies()).set(CHALLENGE_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
}

export type LoginChallenge = typeof loginChallenges.$inferSelect;

/** This browser's sign-in waiting on a code, if there is one and it hasn't expired or run out of tries. */
export async function readLoginChallenge(): Promise<LoginChallenge | null> {
  const token = (await cookies()).get(CHALLENGE_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select()
    .from(loginChallenges)
    .where(
      and(
        eq(loginChallenges.tokenHash, hashToken(token)),
        gt(loginChallenges.expiresAt, new Date()),
        lt(loginChallenges.attempts, MAX_CHALLENGE_ATTEMPTS),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Counts a try against the challenge before the code is checked, in one
 * update, so parallel guesses can't share a count. False once it's used up.
 */
export async function spendAttempt(tokenHash: string): Promise<boolean> {
  const [row] = await db
    .update(loginChallenges)
    .set({ attempts: sql`${loginChallenges.attempts} + 1` })
    .where(and(eq(loginChallenges.tokenHash, tokenHash), lt(loginChallenges.attempts, MAX_CHALLENGE_ATTEMPTS)))
    .returning({ attempts: loginChallenges.attempts });
  return Boolean(row);
}

export async function clearLoginChallenge(tokenHash?: string): Promise<void> {
  const jar = await cookies();
  const hash = tokenHash ?? (jar.get(CHALLENGE_COOKIE)?.value ? hashToken(jar.get(CHALLENGE_COOKIE)!.value) : null);
  if (hash) await db.delete(loginChallenges).where(eq(loginChallenges.tokenHash, hash));
  jar.delete(CHALLENGE_COOKIE);
}
