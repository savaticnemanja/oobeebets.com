import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is acting, when it is not a browser session: the admin API key a
 * request to /api/admin/v1 came in on. Set for the length of that one request
 * (lib/admin-api/handler.ts) and read in two places:
 *
 *  - getAuth (lib/auth.ts), so the admin actions the API calls see the key's
 *    admin exactly as they would a signed-in one, and
 *  - audit_log.api_key_id's default (schema.ts), so every row written while
 *    a key is acting says so, whichever of the many audit writers wrote it.
 *
 * Kept free of `server-only` and of `@/` imports: schema.ts imports it, and
 * schema.ts is loaded by drizzle-kit and the seed scripts too.
 *
 * One store per process, on globalThis: a module evaluated twice (dev reloads,
 * two bundles) must still read the store the route handler wrote.
 */

export interface ActorScope {
  /** admin_api_keys.id */
  apiKeyId: string;
  /** The key's owner, resolved and checked (still admin, not suspended). Typed
   * loosely here to keep this file free of schema imports; lib/auth.ts reads it
   * back as its own AuthContext. */
  auth: unknown;
}

const g = globalThis as unknown as { __oobeeActorScope?: AsyncLocalStorage<ActorScope> };
export const actorScope: AsyncLocalStorage<ActorScope> = (g.__oobeeActorScope ??= new AsyncLocalStorage<ActorScope>());

/** The API key the current request is acting through, or null for a browser session. */
export function currentApiKeyId(): string | null {
  return actorScope.getStore()?.apiKeyId ?? null;
}
