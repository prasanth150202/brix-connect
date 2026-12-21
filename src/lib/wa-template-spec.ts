/**
 * WhatsApp message template authoring: what a person fills in, the checks we run before calling
 * Meta, and the JSON Meta expects. Pure (no database, no network) so the form and the tests share it.
 *
 * Only rules Meta documents are enforced here. Anything else (for example whether a body may start
 * with a variable) is left to Meta, and its error is shown to the user as it comes.
 * Rules: developers.facebook.com, WhatsApp message templates / components.
 * Image, video and document headers are not supported: Meta needs the sample uploaded with its
 * Resumable Upload API first.
 */

export const TEMPLATE_CATEGORIES = ["MARKETING", "UTILITY"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export type TemplateButton =
  | { type: "QUICK_REPLY"; text: string }
  | { type: "URL"; text: string; url: string; example?: string }
  | { type: "PHONE_NUMBER"; text: string; phone: string };

export type TemplateSpec = {
  name: string;
  language: string;
  category: TemplateCategory;
  /** Text header, at most one `{{1}}` variable. */
  header?: { text: string; example?: string };
  body: string;
  /** One sample value per body variable, in order. */
  bodyExamples: string[];
  footer?: string;
  buttons: TemplateButton[];
};

export const LIMITS = {
  nameMax: 512,
  body: 1024,
  header: 60,
  footer: 60,
  buttonText: 40,
  url: 2000,
  buttons: 10,
  quickReplies: 10,
  urlButtons: 2,
  phoneButtons: 1,
} as const;

/** Positional variables {{1}}, {{2}}… in order of appearance. */
export function variablesIn(text: string): number[] {
  return [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
}

/** `{{ 1 }}` -> `{{1}}`: the form Meta expects. */
export const normalizeVariables = (text: string) => text.replace(/\{\{\s*(\d+)\s*\}\}/g, "{{$1}}");

/** True when the text uses {{1}}…{{n}} each at least once with no gaps. */
function sequential(nums: number[]): boolean {
  const max = nums.length ? Math.max(...nums) : 0;
  for (let i = 1; i <= max; i++) if (!nums.includes(i)) return false;
  return true;
}

export function variableCount(text: string): number {
  const nums = variablesIn(text);
  return nums.length ? Math.max(...nums) : 0;
}

/** Everything wrong with a template, in plain words. Empty means it can be submitted. */
export function validateTemplateSpec(spec: TemplateSpec): string[] {
  const errors: string[] = [];
  const name = spec.name.trim();
  if (!name) errors.push("Give the template a name.");
  else if (!/^[a-z0-9_]+$/.test(name)) errors.push("The name can only use lowercase letters, numbers and underscores, e.g. order_update.");
  else if (name.length > LIMITS.nameMax) errors.push(`The name can be at most ${LIMITS.nameMax} characters.`);

  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(spec.language.trim())) errors.push("Choose a language, e.g. en_US.");
  if (!TEMPLATE_CATEGORIES.includes(spec.category)) errors.push("Choose a category: Marketing or Utility.");

  const body = spec.body.trim();
  if (!body) errors.push("Write the message body.");
  else {
    if (body.length > LIMITS.body) errors.push(`The body can be at most ${LIMITS.body} characters.`);
    const vars = variablesIn(body);
    if (!sequential(vars)) errors.push("Body variables must be numbered {{1}}, {{2}}… with no gaps.");
    else {
      if (/\}\}\{\{/.test(body)) errors.push("Two variables can't sit directly next to each other. Put some text between them.");
      const n = variableCount(body);
      const examples = spec.bodyExamples.slice(0, n);
      if (n > 0 && (examples.length < n || examples.some((e) => !e.trim()))) errors.push(`Give an example value for each of the ${n} body variable${n === 1 ? "" : "s"}.`);
    }
  }

  if (spec.header) {
    const h = spec.header.text.trim();
    if (!h) errors.push("The header is empty. Remove it or write some text.");
    else {
      if (h.length > LIMITS.header) errors.push(`The header can be at most ${LIMITS.header} characters.`);
      const hv = variablesIn(h);
      if (hv.length > 1 || (hv.length === 1 && hv[0] !== 1)) errors.push("The header can have at most one variable, written {{1}}.");
      else if (hv.length === 1 && !spec.header.example?.trim()) errors.push("Give an example value for the header variable.");
    }
  }

  if (spec.footer !== undefined && spec.footer.trim()) {
    if (spec.footer.trim().length > LIMITS.footer) errors.push(`The footer can be at most ${LIMITS.footer} characters.`);
    if (variablesIn(spec.footer).length) errors.push("The footer can't contain variables.");
  }

  if (spec.buttons.length > LIMITS.buttons) errors.push(`At most ${LIMITS.buttons} buttons.`);
  const count = (t: TemplateButton["type"]) => spec.buttons.filter((b) => b.type === t).length;
  if (count("QUICK_REPLY") > LIMITS.quickReplies) errors.push(`At most ${LIMITS.quickReplies} quick-reply buttons.`);
  if (count("URL") > LIMITS.urlButtons) errors.push(`At most ${LIMITS.urlButtons} link buttons.`);
  if (count("PHONE_NUMBER") > LIMITS.phoneButtons) errors.push("At most 1 call button.");
  spec.buttons.forEach((b, i) => {
    const label = `Button ${i + 1}`;
    const text = b.text.trim();
    if (!text) errors.push(`${label} needs text.`);
    else if (text.length > LIMITS.buttonText) errors.push(`${label}: the text can be at most ${LIMITS.buttonText} characters.`);
    if (b.type === "URL") {
      const url = b.url.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) errors.push(`${label}: the link must start with http:// or https://.`);
      else if (url.length > LIMITS.url) errors.push(`${label}: the link is too long.`);
      const uv = variablesIn(url);
      if (uv.length > 1 || (uv.length === 1 && !/\{\{1\}\}$/.test(url))) errors.push(`${label}: a link can have one variable, {{1}}, at the very end.`);
      else if (uv.length === 1 && !b.example?.trim()) errors.push(`${label}: give an example value for the link variable.`);
    }
    if (b.type === "PHONE_NUMBER" && !/^\+?\d{6,15}$/.test(b.phone.replace(/[\s()-]/g, ""))) errors.push(`${label}: enter a phone number with country code, e.g. +919876543210.`);
  });
  return errors;
}

/** The components array for POST /{waba}/message_templates (or an edit). Call only after validating. */
export function buildMetaComponents(spec: TemplateSpec): Record<string, unknown>[] {
  const components: Record<string, unknown>[] = [];
  if (spec.header?.text.trim()) {
    const text = normalizeVariables(spec.header.text.trim());
    components.push({
      type: "HEADER",
      format: "TEXT",
      text,
      ...(variablesIn(text).length ? { example: { header_text: [spec.header.example?.trim() ?? ""] } } : {}),
    });
  }
  const body = normalizeVariables(spec.body.trim());
  const n = variableCount(body);
  components.push({
    type: "BODY",
    text: body,
    ...(n > 0 ? { example: { body_text: [spec.bodyExamples.slice(0, n).map((e) => e.trim())] } } : {}),
  });
  if (spec.footer?.trim()) components.push({ type: "FOOTER", text: spec.footer.trim() });
  if (spec.buttons.length) {
    // Meta wants quick replies grouped together, all first or all last: put them last.
    const rank = (b: TemplateButton) => (b.type === "QUICK_REPLY" ? 1 : 0);
    const ordered = [...spec.buttons].sort((a, b) => rank(a) - rank(b));
    components.push({
      type: "BUTTONS",
      buttons: ordered.map((b) => {
        if (b.type === "QUICK_REPLY") return { type: "QUICK_REPLY", text: b.text.trim() };
        if (b.type === "PHONE_NUMBER") return { type: "PHONE_NUMBER", text: b.text.trim(), phone_number: b.phone.replace(/[^\d]/g, "") };
        const url = normalizeVariables(b.url.trim());
        return { type: "URL", text: b.text.trim(), url, ...(variablesIn(url).length ? { example: [b.example?.trim() ?? ""] } : {}) };
      }),
    });
  }
  return components;
}

/** Turn what Meta stored back into the form's shape, so an existing template can be edited. */
export function specFromComponents(
  base: Pick<TemplateSpec, "name" | "language" | "category">,
  components: unknown[],
): { spec: TemplateSpec; unsupported: string[] } {
  type C = {
    type?: string;
    format?: string;
    text?: string;
    example?: { header_text?: string[]; body_text?: string[][] };
    buttons?: { type?: string; text?: string; url?: string; phone_number?: string; example?: string[] }[];
  };
  const list = components as C[];
  const unsupported: string[] = [];
  const spec: TemplateSpec = { ...base, body: "", bodyExamples: [], buttons: [] };
  for (const c of list) {
    if (c.type === "HEADER") {
      if (c.format === "TEXT") spec.header = { text: c.text ?? "", example: c.example?.header_text?.[0] };
      else unsupported.push(`${(c.format ?? "media").toLowerCase()} header`);
    } else if (c.type === "BODY") {
      spec.body = c.text ?? "";
      spec.bodyExamples = c.example?.body_text?.[0] ?? [];
    } else if (c.type === "FOOTER") spec.footer = c.text ?? "";
    else if (c.type === "BUTTONS") {
      for (const b of c.buttons ?? []) {
        if (b.type === "QUICK_REPLY") spec.buttons.push({ type: "QUICK_REPLY", text: b.text ?? "" });
        else if (b.type === "URL") spec.buttons.push({ type: "URL", text: b.text ?? "", url: b.url ?? "", example: b.example?.[0] });
        else if (b.type === "PHONE_NUMBER") spec.buttons.push({ type: "PHONE_NUMBER", text: b.text ?? "", phone: b.phone_number ?? "" });
        else unsupported.push(`${(b.type ?? "other").toLowerCase()} button`);
      }
    } else if (c.type) unsupported.push(c.type.toLowerCase());
  }
  return { spec, unsupported };
}

/** What sending a stored template has to supply, read from the components Meta returned. */
export type TemplateInputs = {
  /** The header is text with a {{1}} to fill. */
  headerVariable: boolean;
  /** How many body variables ({{1}}…) there are. */
  bodyCount: number;
  /** Positions (0-based, among all buttons) of link buttons with a {{1}} to fill, in order. */
  urlButtonIndexes: number[];
  /** Parts we can't send yet (media headers, copy-code buttons, carousels…). Empty means sendable. */
  unsupported: string[];
};

export function templateInputs(components: unknown[]): TemplateInputs {
  type C = { type?: string; format?: string; text?: string; buttons?: { type?: string; url?: string }[] };
  const out: TemplateInputs = { headerVariable: false, bodyCount: 0, urlButtonIndexes: [], unsupported: [] };
  for (const c of components as C[]) {
    if (c.type === "HEADER") {
      if (c.format === "TEXT") out.headerVariable = variableCount(c.text ?? "") > 0;
      else out.unsupported.push(`${(c.format ?? "media").toLowerCase()} header`);
    } else if (c.type === "BODY") out.bodyCount = variableCount(c.text ?? "");
    else if (c.type === "BUTTONS") {
      (c.buttons ?? []).forEach((b, i) => {
        if (b.type === "URL") {
          if (variableCount(b.url ?? "") > 0) out.urlButtonIndexes.push(i);
        } else if (b.type !== "QUICK_REPLY" && b.type !== "PHONE_NUMBER") out.unsupported.push(`${(b.type ?? "other").toLowerCase()} button`);
      });
    } else if (c.type !== "FOOTER" && c.type) out.unsupported.push(c.type.toLowerCase());
  }
  return out;
}
