import type { Metadata } from "next";
import { ConfirmWaitlistForm } from "@/components/confirm-waitlist-form";

export const metadata: Metadata = {
  title: "Confirm your place",
  robots: { index: false, follow: false },
};

/**
 * Where the waitlist's confirmation email lands. Opening it does nothing; the
 * button does (see confirmWaitlistAction) — so a mail scanner that follows
 * every link in an inbox can't confirm an address for someone a bot typed in.
 *
 * It lives in the launch group, not (auth), so the person arriving from the
 * email lands on the same page world they signed up on: the launch header,
 * the aurora, the type. The URL is unchanged.
 */
export default async function ConfirmWaitlistPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="shell pb-24 pt-14 sm:pb-32 sm:pt-20 lg:pt-28">
      <div className="max-w-2xl">
        <ConfirmWaitlistForm token={token ?? ""} />
      </div>
    </div>
  );
}
