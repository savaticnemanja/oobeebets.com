"use client";

import { useState, useTransition } from "react";
import { Loader2, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/misc";
import { resetUserTwoFactorAction } from "@/app/actions/admin";

/**
 * Takes two-factor off someone who has lost their phone and recovery codes,
 * from their admin page. The toast comes from the answer itself: once it's
 * reset the page re-renders without this control, before an effect would run.
 */
export function ResetTwoFactorControl({ userId, username, isAdmin }: { userId: string; username: string; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const reset = () => {
    setOpen(false);
    const fd = new FormData();
    fd.set("userId", userId);
    start(async () => {
      try {
        const r = await resetUserTwoFactorAction(null, fd);
        if (r?.ok) toast.success(r.message ?? "Two-factor reset.");
        else if (r) toast.error(r.error);
      } catch {
        toast.error("That didn't go through — check your connection and try again.");
      }
    });
  };

  return (
    <>
      <Button type="button" variant="ghost" size="sm" className="text-miss hover:text-miss" onClick={() => setOpen(true)} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ShieldOff aria-hidden="true" />}
        Reset two-factor
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Reset @{username}&rsquo;s two-factor?</AlertDialogTitle>
          <AlertDialogDescription>
            Only for someone who has lost their phone and their recovery codes. Make sure it&rsquo;s really them asking.
            Two-factor goes off, they&rsquo;re signed out everywhere
            {isAdmin ? ", their API keys are revoked, and they can't use the admin panel until they set it up again" : ""}
            . They sign in with their password and set it up again.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </AlertDialogCancel>
            <Button type="button" variant="danger" onClick={reset}>
              Reset two-factor
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
