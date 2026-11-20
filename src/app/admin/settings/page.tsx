import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { removeDomain } from "../actions";
import { DomainForm, WhitelabelForm } from "./forms";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettings() {
  const { session, admin } = await requireAdmin("settings");
  const wl = session.whitelabel;
  const domains = await db.select().from(schema.domains).where(eq(schema.domains.whitelabelId, wl.id));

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
            <li key={d.host} className="flex items-center justify-between py-2.5 text-sm">
              <span className="font-mono">
                {d.host} {d.isPrimary ? <Badge>primary</Badge> : null}
              </span>
              {admin.superAdmin && domains.length > 1 ? (
                <form action={removeDomain.bind(null, d.host)}>
                  <button className="text-red-600 hover:underline">Remove</button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        {admin.superAdmin ? <DomainForm /> : null}
      </Card>
    </div>
  );
}
