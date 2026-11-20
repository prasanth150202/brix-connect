/** Price display shared by server and client components. Amounts are in the smallest currency unit. */
export function money(amount: number, currency: string) {
  if (amount === 0) return "Free";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount / 100);
}

export const limitLabel = (v: number | null) => (v === null ? "Unlimited" : v.toLocaleString());

export const STATUS_LABEL: Record<string, string> = {
  none: "No subscription",
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment overdue",
  cancelled: "Cancelled",
};

/** "Unlimited contacts", "1 channel", "5 team members". */
export function limitPhrase(v: number | null, singular: string, plural: string) {
  if (v === null) return `Unlimited ${plural}`;
  return `${v.toLocaleString()} ${v === 1 ? singular : plural}`;
}
