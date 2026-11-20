import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { requireWhitelabel } from "@/lib/tenant";
import { safeUrl } from "@/lib/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage() {
  const wl = await requireWhitelabel();
  const session = await getSession();
  if (session?.user.name) redirect("/app");

  const logo = safeUrl(wl.logoUrl);
  const terms = safeUrl(wl.termsUrl);
  const privacy = safeUrl(wl.privacyUrl);

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- arbitrary reseller-hosted logo
            <img src={logo} alt={wl.name} className="mx-auto h-14 w-14 rounded-lg object-contain" />
          ) : (
            <div className="mx-auto grid size-14 place-items-center rounded-lg bg-brand text-xl font-semibold text-white">
              {wl.name.slice(0, 1)}
            </div>
          )}
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Log in to {wl.name}</h1>
          {wl.signupEnabled ? <p className="mt-1 text-sm text-muted">New here? The same form creates your account.</p> : null}
        </div>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
          <LoginForm needsName={!!session && !session.user.name} />
        </div>
        {terms || privacy ? (
          <p className="mt-6 text-center text-xs text-muted">
            {terms ? (
              <a href={terms} className="hover:underline" target="_blank" rel="noreferrer">
                Terms of Service
              </a>
            ) : null}
            {terms && privacy ? " · " : null}
            {privacy ? (
              <a href={privacy} className="hover:underline" target="_blank" rel="noreferrer">
                Privacy Policy
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
