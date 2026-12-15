import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, oddsSync, providerKeys, users } from "@/db/schema";
import type { AuthContext } from "@/lib/auth";

/**
 * The data providers' API keys — The Odds API (odds, lines, props, scores)
 * and BALLDONTLIE (player stats) — settable from /admin/data-feeds, so a key
 * can be swapped without editing the server's .env and redeploying.
 *
 * Where a key comes from, first match wins:
 *   1. the provider_keys row an admin saved (encrypted, see below);
 *   2. the server's .env (ODDS_API_KEY / STATS_API_KEY), as before.
 * Removing the saved key falls back to .env, so .env stays a working default.
 *
 * Saved keys are AES-256-GCM encrypted with a key derived from
 * PROVIDER_KEYS_SECRET (or, when that is unset, FORM_TOKEN_SECRET, under its
 * own HKDF label so the two uses never share a key). A database dump or a
 * backup alone doesn't give the provider keys away. Changing that secret makes
 * saved keys unreadable: they are then treated as unset (the .env key, if any,
 * takes over) and the page says to enter them again.
 *
 * Reads are cached in-process for a short while, since the feeds ask on every
 * page that might need fresh data; saving or removing a key clears the cache
 * at once.
 */

export const PROVIDERS = {
  odds: {
    label: "The Odds API",
    feed: "Odds, lines, props and final scores",
    env: "ODDS_API_KEY",
    site: "https://the-odds-api.com/account/",
  },
  stats: {
    label: "BALLDONTLIE",
    feed: "Player stats (/players)",
    env: "STATS_API_KEY",
    site: "https://app.balldontlie.io/",
  },
} as const;
export type Provider = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as Provider[];

const CACHE_MS = 30_000;

/* ------------------------------------------------------------ encryption */

function encryptionKey(): Buffer | null {
  const own = process.env.PROVIDER_KEYS_SECRET?.trim();
  const fallback = process.env.FORM_TOKEN_SECRET?.trim();
  const ikm = own || fallback;
  if (!ikm) return null;
  return Buffer.from(hkdfSync("sha256", ikm, "oobee", "provider-keys:v1", 32));
}

/** True when keys can be saved: there is a secret to encrypt them with. */
export function canStoreKeys(): boolean {
  return encryptionKey() !== null;
}

/** "v1.<iv>.<tag>.<data>", all base64url. */
function encrypt(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

function decrypt(blob: string, key: Buffer): string | null {
  const [v, iv, tag, data] = blob.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------- reading */

export type KeySource = "admin" | "env" | "none";

export interface ResolvedKey {
  key: string | null;
  source: KeySource;
  /** Saved in the console but no longer decryptable (the secret changed). */
  unreadable: boolean;
}

const CACHE = Symbol.for("oobee.providerKeys");
type WithCache = typeof globalThis & { [CACHE]?: Map<Provider, { at: number; value: ResolvedKey }> };
function cache() {
  const g = globalThis as WithCache;
  return (g[CACHE] ??= new Map());
}

function fromEnv(provider: Provider): string | null {
  return process.env[PROVIDERS[provider].env]?.trim() || null;
}

async function resolve(provider: Provider): Promise<ResolvedKey> {
  let row: { ciphertext: string } | undefined;
  try {
    [row] = await db
      .select({ ciphertext: providerKeys.ciphertext })
      .from(providerKeys)
      .where(eq(providerKeys.provider, provider))
      .limit(1);
  } catch (err) {
    // Before the migration has run, or the database is briefly away: .env still works.
    console.error(`[provider-keys] couldn't read the ${provider} key:`, err instanceof Error ? err.message : err);
  }

  let unreadable = false;
  if (row) {
    const k = encryptionKey();
    const plain = k ? decrypt(row.ciphertext, k) : null;
    if (plain) return { key: plain, source: "admin", unreadable: false };
    unreadable = true;
    console.error(`[provider-keys] the saved ${provider} key can't be decrypted — enter it again in /admin/data-feeds`);
  }
  const env = fromEnv(provider);
  return { key: env, source: env ? "env" : "none", unreadable };
}

export async function resolveProviderKey(provider: Provider): Promise<ResolvedKey> {
  const hit = cache().get(provider);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await resolve(provider);
  cache().set(provider, { at: Date.now(), value });
  return value;
}

/** The key to call `provider` with, or null when there is none. */
export async function getProviderKey(provider: Provider): Promise<string | null> {
  return (await resolveProviderKey(provider)).key;
}

/* ---------------------------------------------------------- the console */

export interface ProviderKeyStatus {
  provider: Provider;
  source: KeySource;
  unreadable: boolean;
  /** Last four characters of the key in use. */
  hint: string | null;
  /** Set when an admin saved one, whether or not it's in use. */
  saved: { at: Date; by: string | null } | null;
  /** The .env has a key too (the fallback). */
  envSet: boolean;
}

export function hintOf(key: string): string {
  return key.length > 8 ? key.slice(-4) : "";
}

export async function listProviderKeyStatus(): Promise<ProviderKeyStatus[]> {
  const rows = await db
    .select({
      provider: providerKeys.provider,
      updatedAt: providerKeys.updatedAt,
      by: users.username,
    })
    .from(providerKeys)
    .leftJoin(users, eq(users.id, providerKeys.updatedBy));

  return Promise.all(
    PROVIDER_IDS.map(async (provider) => {
      cache().delete(provider);
      const r = await resolveProviderKey(provider);
      const row = rows.find((x) => x.provider === provider);
      return {
        provider,
        source: r.source,
        unreadable: r.unreadable,
        hint: r.key ? hintOf(r.key) : null,
        saved: row ? { at: row.updatedAt, by: row.by } : null,
        envSet: Boolean(fromEnv(provider)),
      };
    }),
  );
}

export type KeyCheck = { ok: true } | { ok: false; invalid: boolean; error: string };

/**
 * Asks the provider whether `key` works, with calls that cost nothing: The
 * Odds API's sports list is free of credits, and BALLDONTLIE's NBA teams are
 * on every plan. `invalid` means the provider refused the key itself; other
 * failures (rate limit, outage, timeout) say nothing about it.
 */
export async function checkProviderKey(provider: Provider, key: string): Promise<KeyCheck> {
  try {
    let res: Response;
    if (provider === "odds") {
      const url = new URL(`${process.env.ODDS_API_BASE || "https://api.the-odds-api.com/v4"}/sports`);
      url.searchParams.set("apiKey", key);
      res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    } else {
      res = await fetch(`${process.env.STATS_API_BASE || "https://api.balldontlie.io"}/v1/teams`, {
        headers: { Authorization: key },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    }
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, invalid: true, error: `${PROVIDERS[provider].label} rejected that key (${res.status}).` };
    }
    return { ok: false, invalid: false, error: `${PROVIDERS[provider].label} answered ${res.status}.` };
  } catch (err) {
    return {
      ok: false,
      invalid: false,
      error: `Couldn't reach ${PROVIDERS[provider].label}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function audit(actor: AuthContext, action: string, provider: Provider, meta: Record<string, unknown>) {
  await db.insert(auditLog).values({
    actorId: actor.user.id,
    actorEmail: actor.user.email,
    action,
    entity: "provider_key",
    entityId: provider,
    meta: { provider, label: PROVIDERS[provider].label, ...meta },
  });
}

/**
 * A new key means a new account's errors and credit count, maybe: clear the
 * feed's recorded failures and the odds quota so the console shows the new
 * key's own, from its first call.
 */
async function resetFeedState(provider: Provider) {
  // The stats feed's rows are "stats:…" and "gamelog:…"; everything else is the odds feed's.
  const statsKeys = sql`(${oddsSync.key} like 'stats:%' or ${oddsSync.key} like 'gamelog:%')`;
  if (provider === "odds") {
    await db.delete(oddsSync).where(eq(oddsSync.key, "quota"));
    await db.update(oddsSync).set({ lastError: null }).where(sql`not ${statsKeys}`);
  } else {
    await db.update(oddsSync).set({ lastError: null }).where(statsKeys);
  }
}

export async function saveProviderKey(actor: AuthContext, provider: Provider, key: string): Promise<void> {
  const enc = encryptionKey();
  if (!enc) throw new Error("No PROVIDER_KEYS_SECRET or FORM_TOKEN_SECRET to encrypt the key with.");
  const hint = hintOf(key);
  const values = { ciphertext: encrypt(key, enc), hint, updatedAt: new Date(), updatedBy: actor.user.id };
  await db
    .insert(providerKeys)
    .values({ provider, ...values })
    .onConflictDoUpdate({ target: providerKeys.provider, set: values });
  cache().delete(provider);
  await resetFeedState(provider);
  await audit(actor, "provider_key.set", provider, { hint });
}

/** Removes the saved key; the .env one, if any, is used from then on. */
export async function removeProviderKey(actor: AuthContext, provider: Provider): Promise<boolean> {
  const rows = await db
    .delete(providerKeys)
    .where(eq(providerKeys.provider, provider))
    .returning({ hint: providerKeys.hint });
  cache().delete(provider);
  if (rows.length === 0) return false;
  await resetFeedState(provider);
  await audit(actor, "provider_key.removed", provider, { hint: rows[0].hint, fallback: fromEnv(provider) ? "env" : "none" });
  return true;
}
