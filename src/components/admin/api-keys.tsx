"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Check, Copy, KeyRound, Loader2, ShieldAlert, Trash2 } from "lucide-react";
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
import { createApiKeyAction, revokeApiKeyAction, type CreateKeyState } from "@/app/actions/api-keys";
import { cn } from "@/lib/utils";

/**
 * The interactive parts of /admin/api-keys: making a key (and showing it, the
 * one time it can be shown), revoking one, and copy buttons for the setup
 * commands beside them.
 */

export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("shrink-0", className)}
      aria-label={copied ? "Copied" : label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          toast.error("Couldn't copy — your browser blocked it. Select the text instead.");
        }
      }}
    >
      {copied ? <Check className="text-hit" aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );
}

/** A command or a secret: monospace, selectable in one click, with a copy button. */
export function CopyBlock({ text, label, wrap = false }: { text: string; label: string; wrap?: boolean }) {
  return (
    <div className="flex items-start gap-1 rounded-lg border border-border bg-black/40 py-1 pl-3 pr-1">
      <code
        className={cn(
          "min-w-0 flex-1 select-all py-1.5 font-mono text-xs leading-relaxed text-fg",
          wrap ? "break-all whitespace-pre-wrap" : "overflow-x-auto whitespace-pre",
        )}
      >
        {text}
      </code>
      <CopyButton text={text} label={label} />
    </div>
  );
}

export function CreateKeyForm({
  expiries,
  defaultExpiry,
  atLimit,
}: {
  expiries: { value: string; label: string }[];
  defaultExpiry: string;
  atLimit: boolean;
}) {
  const [state, action, pending] = useActionState<CreateKeyState, FormData>(createApiKeyAction, null);
  // The new key, kept until dismissed. Not derived from `state` alone, so a
  // later failed attempt doesn't wipe a key that hasn't been copied yet.
  const [made, setMade] = useState<{ token: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [last, setLast] = useState(state);
  if (last !== state) {
    setLast(state);
    if (state?.ok) {
      setMade({ token: state.token, name: state.name });
      setName("");
    }
  }

  useEffect(() => {
    if (state && !state.ok) toast.error(state.error);
  }, [state]);

  const fe = state && !state.ok ? state.fieldErrors : undefined;

  if (made) {
    return (
      <div className="space-y-4" role="status">
        <div className="flex items-start gap-3 rounded-lg border border-pending/30 bg-pending-dim px-4 py-3">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-medium text-fg">Copy “{made.name}” now. It won&rsquo;t be shown again.</p>
            <p className="mt-0.5 text-fg-muted">
              It can do anything you can do here. Keep it out of chats, code and screenshots; if it leaks, revoke it below.
            </p>
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-fg-muted">Your key</p>
          <CopyBlock text={made.token} label="Copy the key" wrap />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-fg-muted">For your shell profile (~/.zshrc or ~/.bashrc)</p>
          <CopyBlock text={`export OOBEE_ADMIN_API_KEY=${made.token}`} label="Copy the export line" wrap />
        </div>
        <Button type="button" variant="outline" onClick={() => setMade(null)}>
          I&rsquo;ve saved it
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <Label htmlFor="key-name">Name</Label>
        <Input
          id="key-name"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={60}
          placeholder="Claude on my laptop"
          className="mt-1.5"
          aria-invalid={Boolean(fe?.name)}
          aria-describedby={fe?.name ? "key-name-error" : undefined}
        />
        {fe?.name && (
          <p id="key-name-error" className="mt-1.5 text-xs text-miss">
            {fe.name[0]}
          </p>
        )}
      </div>
      <div>
        <Label htmlFor="key-expiry">Expires</Label>
        <select
          id="key-expiry"
          name="expiry"
          defaultValue={defaultExpiry}
          className="mt-1.5 block h-10 rounded-lg border border-border bg-surface px-3 text-sm text-fg"
        >
          {expiries.map((e) => (
            <option key={e.value} value={e.value}>
              {e.value === "never" ? "Never" : `In ${e.label}`}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={pending || atLimit} title={atLimit ? "Revoke a key you no longer use first" : undefined}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
        Create key
      </Button>
    </form>
  );
}

/**
 * The toast is raised from the action's answer, not from an effect on it: a
 * revoked key's row has no Revoke button, so the re-rendered list unmounts
 * this before an effect would run, and the confirmation went with it.
 */
export function RevokeKeyButton({ keyId, name, owner }: { keyId: string; name: string; owner: string | null }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const revoke = () => {
    const fd = new FormData();
    fd.set("keyId", keyId);
    setOpen(false);
    start(async () => {
      try {
        const r = await revokeApiKeyAction(null, fd);
        if (r?.ok) toast.success(r.message ?? "Revoked");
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
        aria-label={`Revoke ${name}`}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
        Revoke
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Revoke “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {owner ? `It's ${owner}'s key. ` : ""}It stops working at once: anything using it, Claude included, gets
            &ldquo;unauthorized&rdquo; from then on. This can&rsquo;t be undone; make a new key instead.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </AlertDialogCancel>
            <Button type="button" variant="danger" onClick={revoke}>
              Revoke
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
