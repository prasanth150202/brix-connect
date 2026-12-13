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

  const mark = logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- arbitrary reseller-hosted logo
    <img src={logo} alt={wl.name} className="size-12 rounded-2xl bg-white/90 object-contain p-1.5" />
  ) : (
    <div className="grid size-12 place-items-center rounded-2xl bg-accent font-display text-xl font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
      {wl.name.slice(0, 1)}
    </div>
  );

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-accent/30 blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-24 size-96 rounded-full bg-white/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          {mark}
          <span className="font-display text-xl font-semibold tracking-tight">{wl.name}</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight">
            Every conversation,
            <br />
            <span className="text-accent">one calm place.</span>
          </h2>
          <p className="mt-5 text-base text-white/65">
            Automate the repetitive replies, hand the important ones to your team, and keep every customer chat in a single inbox.
          </p>
        </div>
        <p className="relative text-xs text-white/40">© {new Date().getFullYear()} {wl.name}</p>
      </section>
      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <div className="mb-6 lg:hidden">{logo ? mark : <div className="grid size-12 place-items-center rounded-2xl bg-brand font-display text-xl font-bold text-white">{wl.name.slice(0, 1)}</div>}</div>
            <span aria-hidden="true" className="mb-4 block h-1 w-8 rounded-full bg-accent" />
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Welcome back</h1>
            <p className="mt-2 text-sm text-muted">
              Log in to {wl.name}.{wl.signupEnabled ? " New here? The same form creates your account." : ""}
            </p>
          </div>
          <div className="card-shadow rounded-2xl border border-border bg-surface p-6">
            <LoginForm needsName={!!session && !session.user.name} />
          </div>
          {terms || privacy ? (
            <p className="mt-6 text-xs text-muted">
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
    </div>
  );
}
