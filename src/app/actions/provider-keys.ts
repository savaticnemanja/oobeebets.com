"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentApiKeyId } from "@/db/actor-scope";
import { requireAdmin } from "@/lib/auth";
import {
  PROVIDERS,
  PROVIDER_IDS,
  canStoreKeys,
  checkProviderKey,
  removeProviderKey,
  saveProviderKey,
} from "@/lib/provider-keys";
import type { ActionState } from "@/lib/validation";

/**
 * Setting and removing the data providers' API keys, from /admin/data-feeds.
 * Console only, like admin API keys: an admin API key can't read or replace
 * them.
 */

const NOT_WITH_A_KEY = "Data-feed keys are managed in the console, signed in.";

const providerSchema = z.enum(PROVIDER_IDS as [string, ...string[]], { message: "Unknown provider" });

const saveSchema = z.object({
  provider: providerSchema,
  key: z
    .string()
    .trim()
    .min(8, "That's too short to be an API key")
    .max(200, "That's too long to be an API key")
    .regex(/^[\x21-\x7e]+$/, "An API key has no spaces or special characters"),
});

export async function saveProviderKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actor = await requireAdmin();
  if (currentApiKeyId()) return { ok: false, error: NOT_WITH_A_KEY };
  if (!canStoreKeys()) {
    return { ok: false, error: "The server has no PROVIDER_KEYS_SECRET (or FORM_TOKEN_SECRET) to encrypt keys with." };
  }

  const parsed = saveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the key" };
  const provider = parsed.data.provider as keyof typeof PROVIDERS;
  const { label } = PROVIDERS[provider];

  const check = await checkProviderKey(provider, parsed.data.key);
  if (!check.ok && check.invalid) return { ok: false, error: `${check.error} Nothing was changed.` };

  await saveProviderKey(actor, provider, parsed.data.key);
  revalidatePath("/admin", "layout");
  return {
    ok: true,
    message: check.ok
      ? `${label} key saved and working — the feed uses it from now on.`
      : `${label} key saved, but it couldn't be checked: ${check.error}`,
  };
}

export async function removeProviderKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actor = await requireAdmin();
  if (currentApiKeyId()) return { ok: false, error: NOT_WITH_A_KEY };

  const parsed = providerSchema.safeParse(formData.get("provider"));
  if (!parsed.success) return { ok: false, error: "Unknown provider" };
  const provider = parsed.data as keyof typeof PROVIDERS;

  const removed = await removeProviderKey(actor, provider);
  if (!removed) return { ok: false, error: "There was no saved key to remove." };

  revalidatePath("/admin", "layout");
  const envSet = Boolean(process.env[PROVIDERS[provider].env]?.trim());
  return {
    ok: true,
    message: envSet
      ? `Removed. ${PROVIDERS[provider].label} uses the key from the server's .env again.`
      : `Removed. The ${PROVIDERS[provider].label} feed is off until a key is added.`,
  };
}
