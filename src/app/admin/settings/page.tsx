import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { removeDomain } from "../actions";
import { DomainForm, VerifyButton, WhitelabelForm } from "./forms";
import { publicBaseUrl } from "@/lib/env";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettings() {
  const { session, admin } = await requireAdmin("settings");
  const wl = session.whitelabel;
  const domains = await db.select().from(schema.domains).where(eq(schema.domains.whitelabelId, wl.id));
  const cnameTarget = process.env.PLATFORM_CNAME_TARGET || new URL(publicBaseUrl() ?? "http://localhost").hostname;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Your brand, sign-up rules and domains." />
      <Card>
        <WhitelabelForm
          initial={{
            name: wl.name,
            logoUrl: wl.logoUrl ?? "",
            faviconUrl: wl.faviconUrl ?? "",
            termsUrl: wl.termsUrl ?? "",
            privacyUrl: wl.privacyUrl ?? "",
            colors: wl.colors,
            signupEnabled: wl.signupEnabled,
            onlyAdminsCreateWorkspaces: wl.onlyAdminsCreateWorkspaces,
            templateStoreEnabled: wl.templateStoreEnabled,
            signupChannels: wl.signupChannels,
          }}
          channelOptions={[...schema.channelType.enumValues]}
        />
      </Card>

      <Card>
        <h2 className="font-semibold">Domains</h2>
        <p className="mt-1 text-sm text-muted">
          Point a CNAME for each domain at this platform, then add it here. Your users log in on these domains.
        </p>
        <ul className="mt-4 divide-y divide-border">
          {domains.map((d) => (
            <li key={d.host} className="space-y-2 py-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-mono">
                  {d.host} {d.isPrimary ? <Badge>primary</Badge> : null}{" "}
                  {d.verifiedAt ? <Badge tone="green">verified</Badge> : <Badge tone="amber">pending DNS</Badge>}
                </span>
                {admin.superAdmin && domains.length > 1 ? (
                  <form action={removeDomain.bind(null, d.host)}>
                    <button className="text-red-600 hover:underline">Remove</button>
                  </form>
                ) : null}
              </div>
              {!d.verifiedAt ? (
                <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="mb-1 font-medium">Add these DNS records at your domain provider, then click Verify:</p>
                  <p>
                    <code>CNAME</code> {d.host} → <code>{cnameTarget}</code>
                  </p>
                  <p>
                    <code>TXT</code> _brix-verify.{d.host} → <code>brix-verify={d.verifyToken}</code>
                  </p>
                  {admin.superAdmin ? <VerifyButton host={d.host} /> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {admin.superAdmin ? <DomainForm /> : null}
      </Card>
    </div>
  );
}
