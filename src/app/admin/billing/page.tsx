import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { RazorpayForm } from "./razorpay-form";
import { publicBaseUrl } from "@/lib/env";

export const metadata: Metadata = { title: "Billing" };

export default async function AdminBilling() {
  const { session } = await requireAdmin("billing");
  const [settings] = await db.select().from(schema.billingSettings).where(eq(schema.billingSettings.whitelabelId, session.whitelabel.id));
  const base = publicBaseUrl() ?? "https://YOUR-DOMAIN";

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Client billing" description="Charge your clients for their bot accounts. Payments go straight to your own Razorpay account." />
      <Card>
        <h2 className="font-semibold">1. Plans</h2>
        <p className="mt-1 text-sm text-muted">
          Define what you sell (price, trial, limits, features) on the{" "}
          <Link href="/admin/plans" className="text-link hover:underline">
            Plans
          </Link>{" "}
          page. You can also assign any plan to an account by hand (for clients who pay you offline) from Bot Accounts → Manage.
        </p>
      </Card>
      <Card>
        <h2 className="font-semibold">2. Razorpay account</h2>
        <p className="mt-1 text-sm text-muted">
          In the Razorpay Dashboard: Account &amp; Settings → API Keys. Use test keys first; switch to live keys when you&apos;re ready.
        </p>
        <div className="mt-4">
          <RazorpayForm keyId={settings?.keyId ?? ""} configured={!!settings} />
        </div>
      </Card>
      <Card>
        <h2 className="font-semibold">3. Razorpay webhook</h2>
        <p className="mt-1 text-sm text-muted">
          In Razorpay: Account &amp; Settings → Webhooks → Add new webhook. Use this URL, the same secret you entered above, and select all
          <code> subscription.*</code> events.
        </p>
        <pre className="mt-3 overflow-x-auto rounded-md bg-gray-900 p-3 text-xs text-gray-100">{`${base}/api/webhooks/razorpay/${session.whitelabel.id}`}</pre>
      </Card>
    </div>
  );
}
