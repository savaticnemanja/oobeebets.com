import "server-only";
import { lt } from "drizzle-orm";
import { db } from "@/db";
import { passwordResets, rateLimits, sessions } from "@/db/schema";
import { claim } from "@/lib/sync-claim";
import { purgeUnconfirmed } from "@/lib/waitlist";

/**
 * Deletes sign-ins and reset links that have expired. Nothing reads them —
 * getAuth and the reset form both check the expiry — but they would pile up
 * for good, each one a user agent and IP kept longer than the privacy page
 * says. Once a day, whichever process claims it first.
 */
export async function sweepExpired(): Promise<void> {
  if (!(await claim("sweep:expired", 24 * 60))) return;
  const now = new Date();
  const gone = await db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ id: sessions.id });
  await db.delete(passwordResets).where(lt(passwordResets.expiresAt, now));
  // Attempt counts, keyed by email or IP. Each bucket clears its own on its
  // next use, so a quiet one (unsubscribe, announce) could keep rows for good.
  // No window is longer than an hour; a day leaves room and keeps the privacy
  // page's "no more than a day" true.
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - 24 * 60 * 60 * 1000)));
  if (gone.length > 0) console.log(`[sweep] removed ${gone.length} expired session${gone.length === 1 ? "" : "s"}`);
  // Waitlist addresses nobody confirmed within the week, with their answers.
  const unconfirmed = await purgeUnconfirmed();
  if (unconfirmed > 0) console.log(`[sweep] forgot ${unconfirmed} unconfirmed waitlist address${unconfirmed === 1 ? "" : "es"}`);
}
