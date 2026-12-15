"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Eye, EyeOff, KeyRound, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/misc";
import { removeProviderKeyAction, saveProviderKeyAction } from "@/app/actions/provider-keys";
import type { ActionState } from "@/lib/validation";

/**
 * The interactive parts of /admin/data-feeds: entering a provider's key
 * (checked with the provider before it's saved) and removing a saved one.
 * The saved key is never sent back to the browser — only its last four.
 */

export function ProviderKeyForm({ provider, label, hasKey }: { provider: string; label: string; hasKey: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProviderKeyAction, null);
  const [show, setShow] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // A saved key hides the field again (adjusting state during render, not in an effect).
  const [last, setLast] = useState(state);
  if (last !== state) {
    setLast(state);
    if (state?.ok) setShow(false);
  }

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message ?? "Saved");
      form.current?.reset();
    } else {
      toast.error(state.error);
    }
  }, [state]);

  const id = `key-${provider}`;
  return (
    <form ref={form} action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="provider" value={provider} />
      <div className="min-w-64 flex-1">
        <Label htmlFor={id}>{hasKey ? `Replace the ${label} key` : `${label} key`}</Label>
        <div className="relative mt-1.5">
          <Input
            id={id}
            name="key"
            type={show ? "text" : "password"}
            required
            minLength={8}
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the new key"
            className="pr-10 font-mono"
            aria-invalid={state ? !state.ok : undefined}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-fg-subtle hover:text-fg"
            aria-label={show ? "Hide the key" : "Show the key"}
          >
            {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
        {pending ? "Checking…" : hasKey ? "Check and replace" : "Check and save"}
      </Button>
    </form>
  );
}

/** Raised from the action's answer, not an effect: the button unmounts once the key is gone. */
export function RemoveProviderKeyButton({ provider, label, envSet }: { provider: string; label: string; envSet: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const remove = () => {
    const fd = new FormData();
    fd.set("provider", provider);
    setOpen(false);
    start(async () => {
      try {
        const r = await removeProviderKeyAction(null, fd);
        if (r?.ok) toast.success(r.message ?? "Removed");
        else if (r) toast.error(r.error);
      } catch {
        toast.error("That didn't go through — check your connection and try again.");
      }
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-miss hover:text-miss"
        onClick={() => setOpen(true)}
        disabled={pending}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
        Remove saved key
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Remove the saved {label} key?</AlertDialogTitle>
          <AlertDialogDescription>
            {envSet
              ? "The feed goes back to the key in the server's .env at once."
              : "There's no key in the server's .env to fall back to, so the feed switches off until a key is added again."}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </AlertDialogCancel>
            <Button type="button" variant="danger" onClick={remove}>
              Remove
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
