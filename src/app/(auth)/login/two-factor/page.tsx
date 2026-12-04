import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { readLoginChallenge } from "@/lib/two-factor";
import { LoginCodeForm } from "@/components/two-factor";

export const metadata: Metadata = {
  title: "Two-factor sign-in",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * The second step of signing in to an account with two-factor on: the password
 * was right (loginAction), and this asks for the code. Without a sign-in
 * waiting on one — expired, used up, or never started — it's back to /login.
 */
export default async function TwoFactorLoginPage() {
  if (await getAuth()) redirect("/home");
  if (!(await readLoginChallenge())) redirect("/login");

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Two-factor sign-in</h1>
      <p className="mt-2 text-sm text-fg-muted">Enter the 6-digit code from your authenticator app.</p>
      <div className="mt-8">
        <LoginCodeForm />
      </div>
      <p className="mt-8 text-center text-xs text-fg-subtle">
        No phone and no recovery codes? Ask an admin to reset your two-factor, or{" "}
        <Link href="/login" className="underline hover:text-fg-muted">
          sign in as someone else
        </Link>
        .
      </p>
    </>
  );
}
