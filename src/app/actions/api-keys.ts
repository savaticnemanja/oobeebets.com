"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentApiKeyId } from "@/db/actor-scope";
import { requireAdmin } from "@/lib/auth";
import {
  API_KEY_EXPIRY_VALUES,
  MAX_KEYS_PER_ADMIN,
  countLiveKeys,
  issueApiKey,
  revokeApiKey,
} from "@/lib/api-keys";
import { fieldErrorsFrom, type ActionState } from "@/lib/validation";

/**
 * Making and revoking admin API keys, from /admin/api-keys. Console only: a
 * key can't make or revoke keys (the API doesn't offer it, and these refuse
 * to run under one), so it can't mint itself quiet replacements. It can still
 * do anything else an admin can, promoting an account included — what it does
 * is on the audit log under the key, and revoking it stops it.
 */

const NOT_WITH_A_KEY = "API keys are managed in the console, signed in.";

export type CreateKeyState =
  | { ok: true; message: string; token: string; hint: string; name: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }
  | null;

const createSchema = z.object({
  name: z.string().trim().min(1, "Name it — what or who will use it").max(60, "At most 60 characters"),
  expiry: z.enum(API_KEY_EXPIRY_VALUES, { message: "Pick when it expires" }),
});

export async function createApiKeyAction(_prev: CreateKeyState, formData: FormData): Promise<CreateKeyState> {
  const actor = await requireAdmin();
  if (currentApiKeyId()) return { ok: false, error: NOT_WITH_A_KEY };

  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fields", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  if ((await countLiveKeys(actor.user.id)) >= MAX_KEYS_PER_ADMIN) {
    return { ok: false, error: `You have ${MAX_KEYS_PER_ADMIN} live keys — revoke one you no longer use first.` };
  }

  const key = await issueApiKey(actor, parsed.data.name, parsed.data.expiry);
  revalidatePath("/admin/api-keys");
  return { ok: true, message: "Key created — copy it now.", token: key.token, hint: key.hint, name: parsed.data.name };
}

export async function revokeApiKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actor = await requireAdmin();
  if (currentApiKeyId()) return { ok: false, error: NOT_WITH_A_KEY };

  const id = z.string().uuid().safeParse(formData.get("keyId"));
  if (!id.success) return { ok: false, error: "Bad key id" };

  const revoked = await revokeApiKey(actor, id.data);
  if (!revoked) return { ok: false, error: "That key is already revoked." };

  revalidatePath("/admin/api-keys");
  revalidatePath("/admin/activity");
  return { ok: true, message: `Revoked “${revoked.name}”. It stops working now.` };
}
