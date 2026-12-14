/**
 * Money in the store is always a whole number of minor units (paise, cents), so there's no
 * floating point in totals. These two functions are the only place amounts meet people.
 */

/** "249", "249.5", "1,299.00" → 24900, 24950, 129900. null when it isn't a plain amount of at most two decimals. */
export function parseMinor(input: string): number | null {
  const m = /^(\d{0,9})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/,/g, ""));
  if (!m || (m[1] === "" && m[2] === undefined)) return null;
  return Number(m[1] || "0") * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export function formatMinor(minor: number, currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
}
