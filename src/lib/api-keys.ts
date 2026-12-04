import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminApiKeys, auditLog, userTwoFactor, users } from "@/db/schema";
import type { AuthContext } from "@/lib/auth";
import { hashToken } from "@/lib/auth";

/**
 * Admin API keys: what lets a script, or Claude with the oobee-admin skill, do
 * what an admin does in the console, through /api/admin/v1.
 *
 * A key is a bearer secret, made like a session token (32 random bytes, only
 * the SHA-256 stored) with a fixed prefix, so one pasted somewhere it shouldn't
 * be is recognisable for what it is, by people and by secret scanners.
 *
 * A key acts as the admin who made it, and only while they are one: every
 * request re-checks the owner's role, suspension and two-factor (an admin
 * without it has no admin powers anywhere), so demoting or suspending someone,
 * or their turning two-factor off, stops their keys at once. Both also revoke them outright
 * (revokeUserApiKeys), so being made admin again doesn't bring old keys back.
 */

export const API_KEY_PREFIX = "oob_admin_";
/** The prefix and four characters of the secret: enough to tell keys apart. */
const HINT_LENGTH = API_KEY_PREFIX.length + 4;
/** lastUsedAt is written at most this often per key, not on every request. */
const TOUCH_EVERY_MS = 60_000;

export const API_KEY_EXPIRY = {
  "30d": { label: "30 days", days: 30 },
  "90d": { label: "90 days", days: 90 },
  "1y": { label: "1 year", days: 365 },
  never: { label: "Never", days: null },
} as const;
export type ApiKeyExpiry = keyof typeof API_KEY_EXPIRY;
export const API_KEY_EXPIRY_VALUES = Object.keys(API_KEY_EXPIRY) as ApiKeyExpiry[];
export const DEFAULT_API_KEY_EXPIRY: ApiKeyExpiry = "90d";

/** A ceiling on live keys per admin: past this, a forgotten one should be revoked first. */
export const MAX_KEYS_PER_ADMIN = 10;

function looksLikeKey(token: string): boolean {
  return token.startsWith(API_KEY_PREFIX) && token.length > HINT_LENGTH && token.length < 200;
}

async function audit(actor: AuthContext, action: string, keyId: string, meta: Record<string, unknown>) {
  await db.insert(auditLog).values({
    actorId: actor.user.id,
    actorEmail: actor.user.email,
    action,
    entity: "api_key",
    entityId: keyId,
    meta,
  });
}

/** Live: not revoked, not expired. */
const live = () =>
  and(isNull(adminApiKeys.revokedAt), or(isNull(adminApiKeys.expiresAt), gt(adminApiKeys.expiresAt, new Date())));

export async function countLiveKeys(userId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(adminApiKeys)
    .where(and(eq(adminApiKeys.userId, userId), live()));
  return n;
}

/**
 * Makes a key for `actor` and returns it — the only time the secret exists
 * outside the request that asked for it.
 */
export async function issueApiKey(
  actor: AuthContext,
  name: string,
  expiry: ApiKeyExpiry,
): Promise<{ id: string; token: string; hint: string; expiresAt: Date | null }> {
  const token = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  const hint = token.slice(0, HINT_LENGTH);
  const days = API_KEY_EXPIRY[expiry].days;
  const expiresAt = days === null ? null : new Date(Date.now() + days * 24 * 3600_000);

  const [row] = await db
    .insert(adminApiKeys)
    .values({ userId: actor.user.id, name, tokenHash: hashToken(token), hint, expiresAt })
    .returning({ id: adminApiKeys.id });

  await audit(actor, "api_key.created", row.id, { name, hint, expires: expiresAt?.toISOString() ?? null });
  return { id: row.id, token, hint, expiresAt };
}

/** Revokes one key — any admin's, so a leaked key can be stopped by whoever notices. */
export async function revokeApiKey(actor: AuthContext, id: string): Promise<{ name: string; ownerEmail: string } | null> {
  const [row] = await db
    .update(adminApiKeys)
    .set({ revokedAt: new Date(), revokedBy: actor.user.id })
    .where(and(eq(adminApiKeys.id, id), isNull(adminApiKeys.revokedAt)))
    .returning({ name: adminApiKeys.name, userId: adminApiKeys.userId, hint: adminApiKeys.hint });
  if (!row) return null;

  const [owner] = await db.select({ email: users.email }).from(users).where(eq(users.id, row.userId)).limit(1);
  await audit(actor, "api_key.revoked", id, {
    name: row.name,
    hint: row.hint,
    owner: owner?.email ?? null,
    own: row.userId === actor.user.id,
  });
  return { name: row.name, ownerEmail: owner?.email ?? "" };
}

/** Every live key an account holds, revoked — on demotion and suspension. */
export async function revokeUserApiKeys(userId: string, by: string): Promise<number> {
  const rows = await db
    .update(adminApiKeys)
    .set({ revokedAt: new Date(), revokedBy: by })
    .where(and(eq(adminApiKeys.userId, userId), isNull(adminApiKeys.revokedAt)))
    .returning({ id: adminApiKeys.id });
  return rows.length;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  hint: string;
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  lastUsedIp: string | null;
  revokedAt: Date | null;
  owner: { id: string; email: string; username: string; displayName: string | null };
}

/**
 * Every key, newest first: live ones, and those revoked or expired in the
 * last 30 days, so a key that just stopped working is still on the page to
 * explain why.
 */
export async function listApiKeys(): Promise<ApiKeyRow[]> {
  const recent = new Date(Date.now() - 30 * 24 * 3600_000);
  const rows = await db
    .select({ key: adminApiKeys, owner: { id: users.id, email: users.email, username: users.username, displayName: users.displayName } })
    .from(adminApiKeys)
    .innerJoin(users, eq(users.id, adminApiKeys.userId))
    .where(
      or(
        live(),
        gt(adminApiKeys.revokedAt, recent),
        and(isNull(adminApiKeys.revokedAt), gt(adminApiKeys.expiresAt, recent)),
      ),
    )
    .orderBy(desc(adminApiKeys.createdAt));
  return rows.map(({ key, owner }) => ({
    id: key.id,
    name: key.name,
    hint: key.hint,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    lastUsedIp: key.lastUsedIp,
    revokedAt: key.revokedAt,
    owner,
  }));
}

/**
 * The admin a presented key acts as, or null. Null for a key that is unknown,
 * revoked or expired, and for one whose owner is no longer an admin or is
 * suspended — all the same to the caller, so a probe learns nothing.
 */
export async function authenticateApiKey(
  token: string,
  ip: string,
): Promise<{ auth: AuthContext; keyId: string; keyName: string } | null> {
  if (!looksLikeKey(token)) return null;

  const [row] = await db
    .select({ key: adminApiKeys, user: users })
    .from(adminApiKeys)
    .innerJoin(users, eq(users.id, adminApiKeys.userId))
    .innerJoin(userTwoFactor, eq(userTwoFactor.userId, users.id))
    .where(
      and(
        eq(adminApiKeys.tokenHash, hashToken(token)),
        live(),
        eq(users.role, "admin"),
        isNull(users.suspendedAt),
        isNotNull(userTwoFactor.enabledAt),
      ),
    )
    .limit(1);
  if (!row) return null;

  // "Last used", for the keys page: one write a minute at most, and the
  // condition is in the update itself, so concurrent requests don't each write.
  if (!row.key.lastUsedAt || Date.now() - row.key.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    await db
      .update(adminApiKeys)
      .set({ lastUsedAt: new Date(), lastUsedIp: ip.slice(0, 100) })
      .where(
        and(
          eq(adminApiKeys.id, row.key.id),
          or(isNull(adminApiKeys.lastUsedAt), lt(adminApiKeys.lastUsedAt, new Date(Date.now() - TOUCH_EVERY_MS))),
        ),
      );
  }

  return { auth: { user: row.user, isAdmin: true, twoFactor: true }, keyId: row.key.id, keyName: row.key.name };
}
