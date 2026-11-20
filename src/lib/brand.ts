const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(v: unknown): v is string {
  return typeof v === "string" && HEX.test(v);
}

/** CSS custom properties for a white-label. Values are re-validated so stored data can't inject CSS. */
export function brandCss(colors: { primary?: string; accent?: string; link?: string } | null | undefined): string {
  const out: string[] = [];
  if (isHexColor(colors?.primary)) out.push(`--brand-primary:${colors.primary}`);
  if (isHexColor(colors?.accent)) out.push(`--brand-accent:${colors.accent}`);
  if (isHexColor(colors?.link)) out.push(`--brand-link:${colors.link}`);
  return out.length ? `:root{${out.join(";")}}` : "";
}

/** Only allow http(s) URLs for user-supplied links and images. */
export function safeUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
