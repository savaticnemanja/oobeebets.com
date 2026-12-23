import "server-only";
import { headers } from "next/headers";
import { z } from "zod";
import { actorScope } from "@/db/actor-scope";
import { AuthError, clientIp, rateLimit } from "@/lib/auth";
import { authenticateApiKey } from "@/lib/api-keys";
import { SITE } from "@/lib/site";
import { BadInput, NotFound, OPERATIONS, findOperation, type Operation } from "./operations";

/**
 * /api/admin/v1: the admin console over HTTP, for an admin's API key.
 *
 * Only a key opens it — `Authorization: Bearer oob_admin_…`. A session cookie
 * does not: a browser sends cookies to any site that asks, so an API that
 * took them could be driven by another page the admin happens to have open.
 * The key is checked here (lib/api-keys.ts), then the operation runs inside
 * the actor scope, where getAuth() is that key's admin.
 *
 * Every answer is JSON:
 *   { ok: true, data } for a read, { ok: true, message } for a write,
 *   { ok: false, error, fieldErrors? } when refused.
 *
 *   400 the input doesn't fit the operation's parameters
 *   401 no key, or one that is unknown, revoked, expired, or no longer an admin's
 *   404 no such operation, or (reads) no such thing
 *   405 GET for a write, or POST for a read
 *   422 the console's own rules refused it ("Slate is published — …")
 *   429 over 300 requests a minute on one key
 */

const PER_MINUTE = 300;
const MAX_BODY_BYTES = 256 * 1024;

type Json = Record<string, unknown>;

function reply(body: Json, status = 200, extra?: Record<string, string>): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

const refuse = (status: number, error: string, extra?: Json, hdrs?: Record<string, string>) =>
  reply({ ok: false, error, ...extra }, status, hdrs);

function bearer(request: Request): string | null {
  const h = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)\s*$/i.exec(h);
  return m ? m[1] : null;
}

export type ApiCaller = NonNullable<Awaited<ReturnType<typeof authenticateApiKey>>>;

/** The key on the request, checked and rate-limited — or the response refusing it. */
export async function authenticate(request: Request): Promise<{ caller: ApiCaller } | { response: Response }> {
  const token = bearer(request);
  if (!token) {
    return {
      response: refuse(401, "Send your API key: Authorization: Bearer oob_admin_… (make one at /admin/api-keys).", undefined, {
        "WWW-Authenticate": 'Bearer realm="oobee-admin"',
      }),
    };
  }
  const ip = clientIp(await headers());
  const caller = await authenticateApiKey(token, ip);
  if (!caller) {
    return {
      response: refuse(401, "That API key is unknown, revoked or expired, or its owner is no longer an admin.", undefined, {
        "WWW-Authenticate": 'Bearer realm="oobee-admin", error="invalid_token"',
      }),
    };
  }
  if (!(await rateLimit("api:key", caller.keyId, PER_MINUTE, 60_000))) {
    return { response: refuse(429, `Over ${PER_MINUTE} requests a minute on this key — slow down.`, undefined, { "Retry-After": "60" }) };
  }
  return { caller };
}

/* ---------------------------------------------------------------- catalog */

/** Zod's JSON Schema, minus what only makes it longer for a reader: zod's long uuid regex and the max-safe-integer bounds. */
function tidy(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(tidy);
  if (!schema || typeof schema !== "object") return schema;
  const out: Json = {};
  for (const [k, v] of Object.entries(schema as Json)) {
    if (k === "$schema") continue;
    if (k === "pattern" && (schema as Json).format === "uuid") continue;
    if ((k === "maximum" || k === "minimum") && Math.abs(Number(v)) === Number.MAX_SAFE_INTEGER) continue;
    out[k] = tidy(v);
  }
  return out;
}

function describe(o: Operation) {
  return {
    name: o.name,
    kind: o.kind,
    method: o.kind === "read" ? "GET" : "POST",
    path: `/api/admin/v1/${o.name}`,
    summary: o.summary,
    ...(o.notes ? { notes: o.notes } : {}),
    confirm: Boolean(o.confirm),
    input: tidy(z.toJSONSchema(o.input, { io: "input", unrepresentable: "any" })),
  };
}

export function catalog(caller: ApiCaller): Response {
  return reply({
    ok: true,
    data: {
      api: "oobee bets admin API",
      version: "v1",
      site: SITE.url,
      you: { username: caller.auth.user.username, email: caller.auth.user.email, key: caller.keyName },
      conventions: {
        auth: "Authorization: Bearer <key>. The key acts as you; everything is in the audit log under your name, marked with the key.",
        reads: "GET /api/admin/v1/<name>?param=value",
        writes: "POST /api/admin/v1/<name> with a JSON body",
        answers: "{ ok: true, data } or { ok: true, message }; refused: { ok: false, error, fieldErrors? } with 400/401/404/405/422/429",
        confirm: "confirm: true means public, emails people, or not quietly undoable — ask the human before calling it.",
        times: `ISO 8601, UTC. Slate days are YYYY-MM-DD in the site's betting-day time zone (${process.env.NEXT_PUBLIC_SLATE_TZ ?? "America/New_York"}).`,
      },
      operations: OPERATIONS.map(describe),
    },
  });
}

/* --------------------------------------------------------------- dispatch */

async function readInput(request: Request, method: "GET" | "POST"): Promise<{ input: unknown } | { response: Response }> {
  if (method === "GET") {
    const params = new URL(request.url).searchParams;
    return { input: Object.fromEntries([...params.keys()].map((k) => [k, params.get(k)])) };
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return { response: refuse(413, `Body over ${MAX_BODY_BYTES / 1024} KB.`) };
  if (!raw.trim()) return { input: {} };
  try {
    return { input: JSON.parse(raw) };
  } catch {
    return { response: refuse(400, "The body isn't valid JSON.") };
  }
}

function fieldErrors(err: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of err.issues) (out[issue.path.join(".") || "_"] ??= []).push(issue.message);
  return out;
}

export async function dispatch(request: Request, name: string, method: "GET" | "POST"): Promise<Response> {
  const auth = await authenticate(request);
  if ("response" in auth) return auth.response;
  const { caller } = auth;

  const o = findOperation(name);
  if (!o) return refuse(404, `No operation "${name}". GET /api/admin/v1 lists them all.`);

  const want = o.kind === "read" ? "GET" : "POST";
  if (method !== want) return refuse(405, `${o.name} is a ${o.kind}: use ${want}.`, undefined, { Allow: want });

  const body = await readInput(request, method);
  if ("response" in body) return body.response;
  const parsed = o.input.safeParse(body.input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    // Inside a list, "is missing" alone doesn't say which entry.
    const where = first && first.path.length > 1 ? `${first.path.join(".")} ` : "";
    return refuse(400, first ? `${where}${first.message}` : "Check the parameters", { fieldErrors: fieldErrors(parsed.error) });
  }

  try {
    const out = await actorScope.run({ apiKeyId: caller.keyId, auth: caller.auth }, () => o.run(parsed.data));
    if (o.kind === "read") return reply({ ok: true, data: out as unknown });

    // A write answers as the console's actions do.
    const state = out as { ok: boolean; message?: string; error?: string; fieldErrors?: Record<string, string[]> } | null;
    if (!state || state.ok) return reply({ ok: true, message: state?.message ?? "Done." });
    return refuse(422, state.error ?? "Refused.", state.fieldErrors ? { fieldErrors: state.fieldErrors } : undefined);
  } catch (err) {
    if (err instanceof BadInput) return refuse(400, err.message);
    if (err instanceof NotFound) return refuse(404, err.message);
    if (err instanceof AuthError) return refuse(403, err.message);
    // Anything else is a real failure: let it reach onRequestError (the tracker).
    throw err;
  }
}
