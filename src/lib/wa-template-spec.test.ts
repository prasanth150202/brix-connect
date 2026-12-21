import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildMetaComponents, specFromComponents, validateTemplateSpec, variableCount, type TemplateSpec } from "./wa-template-spec";

const base: TemplateSpec = {
  name: "order_update",
  language: "en_US",
  category: "UTILITY",
  body: "Hi {{1}}, your order {{2}} has shipped.",
  bodyExamples: ["Asha", "A-1042"],
  buttons: [],
};
const with_ = (over: Partial<TemplateSpec>): TemplateSpec => ({ ...base, ...over });

describe("validateTemplateSpec", () => {
  test("a complete template is valid", () => {
    assert.deepEqual(validateTemplateSpec(base), []);
  });

  test("names: lowercase letters, digits, underscores only", () => {
    for (const bad of ["", "Order Update", "order-update", "Order_update", "ordér"]) assert.ok(validateTemplateSpec(with_({ name: bad })).length, bad);
    assert.deepEqual(validateTemplateSpec(with_({ name: "promo_2026" })), []);
  });

  test("language must look like a Meta language code", () => {
    assert.ok(validateTemplateSpec(with_({ language: "english" })).length);
    assert.deepEqual(validateTemplateSpec(with_({ language: "hi" })), []);
    assert.deepEqual(validateTemplateSpec(with_({ language: "ta" })), []);
  });

  test("every body variable needs a sample, and numbering has no gaps", () => {
    assert.match(validateTemplateSpec(with_({ bodyExamples: ["Asha"] }))[0], /example value for each of the 2/);
    assert.match(validateTemplateSpec(with_({ bodyExamples: ["Asha", " "] }))[0], /example value/);
    assert.match(validateTemplateSpec(with_({ body: "Hi {{1}} {{3}}", bodyExamples: ["a", "b", "c"] }))[0], /no gaps/);
  });

  test("two variables glued together are refused, spaced ones are not", () => {
    assert.match(validateTemplateSpec(with_({ body: "Code {{1}}{{2}}", bodyExamples: ["a", "b"] }))[0], /next to each other/);
    assert.deepEqual(validateTemplateSpec(with_({ body: "Hi {{1}} {{2}}", bodyExamples: ["a", "b"] })), []);
  });

  test("a body without variables needs no samples", () => {
    assert.deepEqual(validateTemplateSpec(with_({ body: "Thanks for shopping with us!", bodyExamples: [] })), []);
  });

  test("length limits: body 1024, header 60, footer 60", () => {
    assert.ok(validateTemplateSpec(with_({ body: "x".repeat(1025), bodyExamples: [] })).length);
    assert.deepEqual(validateTemplateSpec(with_({ body: "x".repeat(1024), bodyExamples: [] })), []);
    assert.ok(validateTemplateSpec(with_({ header: { text: "h".repeat(61) } })).length);
    assert.ok(validateTemplateSpec(with_({ footer: "f".repeat(61) })).length);
    assert.match(validateTemplateSpec(with_({ footer: "Reply {{1}}" }))[0], /footer can't contain variables/);
  });

  test("header: at most one variable, written {{1}}, with a sample", () => {
    assert.match(validateTemplateSpec(with_({ header: { text: "Hello {{1}}" } }))[0], /example value for the header/);
    assert.deepEqual(validateTemplateSpec(with_({ header: { text: "Hello {{1}}", example: "Asha" } })), []);
    assert.match(validateTemplateSpec(with_({ header: { text: "{{1}} and {{2}}", example: "a" } }))[0], /at most one variable/);
  });

  test("button counts and text", () => {
    const qr = (n: number) => Array.from({ length: n }, (_, i) => ({ type: "QUICK_REPLY" as const, text: `Option ${i}` }));
    assert.deepEqual(validateTemplateSpec(with_({ buttons: qr(10) })), []);
    assert.ok(validateTemplateSpec(with_({ buttons: qr(11) })).length);
    const url = (i: number) => ({ type: "URL" as const, text: `Link ${i}`, url: `https://x.co/${i}` });
    assert.ok(validateTemplateSpec(with_({ buttons: [url(1), url(2), url(3)] })).length);
    const ph = { type: "PHONE_NUMBER" as const, text: "Call us", phone: "+919876543210" };
    assert.ok(validateTemplateSpec(with_({ buttons: [ph, ph] })).length);
    assert.ok(validateTemplateSpec(with_({ buttons: [{ type: "QUICK_REPLY", text: "" }] })).length);
    assert.ok(validateTemplateSpec(with_({ buttons: [{ type: "QUICK_REPLY", text: "t".repeat(41) }] })).length);
  });

  test("link buttons: https only, variable only at the end and with a sample", () => {
    const b = (url: string, example?: string) => with_({ buttons: [{ type: "URL", text: "Track", url, example }] });
    assert.ok(validateTemplateSpec(b("ftp://x.co")).length);
    assert.ok(validateTemplateSpec(b("x.co/a")).length);
    assert.deepEqual(validateTemplateSpec(b("https://x.co/track/{{1}}", "A-1042")), []);
    assert.match(validateTemplateSpec(b("https://x.co/track/{{1}}"))[0], /example value for the link/);
    assert.match(validateTemplateSpec(b("https://x.co/{{1}}/more", "a"))[0], /at the very end/);
  });

  test("phone buttons need a country-code number", () => {
    const b = (phone: string) => with_({ buttons: [{ type: "PHONE_NUMBER", text: "Call", phone }] });
    assert.deepEqual(validateTemplateSpec(b("+91 98765 43210")), []);
    assert.ok(validateTemplateSpec(b("call me")).length);
    assert.ok(validateTemplateSpec(b("123")).length);
  });
});

describe("buildMetaComponents", () => {
  test("body with variables matches Meta's documented request shape", () => {
    assert.deepEqual(buildMetaComponents(base), [
      { type: "BODY", text: "Hi {{1}}, your order {{2}} has shipped.", example: { body_text: [["Asha", "A-1042"]] } },
    ]);
  });

  test("a body without variables carries no example", () => {
    assert.deepEqual(buildMetaComponents(with_({ body: "Hello", bodyExamples: [] })), [{ type: "BODY", text: "Hello" }]);
  });

  test("header, footer and every button type", () => {
    const comps = buildMetaComponents({
      ...base,
      body: "Sale!",
      bodyExamples: [],
      header: { text: "Hi {{1}}", example: "Asha" },
      footer: "Reply STOP to opt out",
      buttons: [
        { type: "QUICK_REPLY", text: "Yes" },
        { type: "URL", text: "Shop", url: "https://x.co/s?p={{1}}", example: "summer" },
        { type: "PHONE_NUMBER", text: "Call", phone: "+91 98765-43210" },
      ],
    });
    assert.deepEqual(comps, [
      { type: "HEADER", format: "TEXT", text: "Hi {{1}}", example: { header_text: ["Asha"] } },
      { type: "BODY", text: "Sale!" },
      { type: "FOOTER", text: "Reply STOP to opt out" },
      {
        type: "BUTTONS",
        buttons: [
          { type: "URL", text: "Shop", url: "https://x.co/s?p={{1}}", example: ["summer"] },
          { type: "PHONE_NUMBER", text: "Call", phone_number: "919876543210" },
          { type: "QUICK_REPLY", text: "Yes" },
        ],
      },
    ]);
  });

  test("quick replies are always grouped after the other buttons", () => {
    const comps = buildMetaComponents(
      with_({
        buttons: [
          { type: "QUICK_REPLY", text: "A" },
          { type: "URL", text: "L", url: "https://x.co" },
          { type: "QUICK_REPLY", text: "B" },
        ],
      }),
    );
    const buttons = (comps[1] as { buttons: { type: string }[] }).buttons.map((b) => b.type);
    assert.deepEqual(buttons, ["URL", "QUICK_REPLY", "QUICK_REPLY"]);
  });

  test("{{ 1 }} is normalised to {{1}}", () => {
    const comps = buildMetaComponents(with_({ body: "Hi {{ 1 }}!", bodyExamples: ["Asha"] }));
    assert.equal((comps[0] as { text: string }).text, "Hi {{1}}!");
  });
});

describe("specFromComponents (editing an existing template)", () => {
  test("round trips what buildMetaComponents produced", () => {
    const original: TemplateSpec = {
      ...base,
      header: { text: "Hi {{1}}", example: "Asha" },
      footer: "Thanks",
      buttons: [
        { type: "URL", text: "Track", url: "https://x.co/{{1}}", example: "A1" },
        { type: "QUICK_REPLY", text: "Stop" },
      ],
    };
    const { spec, unsupported } = specFromComponents({ name: base.name, language: base.language, category: base.category }, buildMetaComponents(original));
    assert.deepEqual(unsupported, []);
    assert.deepEqual(spec, original);
  });

  test("reports parts the form can't edit instead of silently dropping them", () => {
    const { unsupported } = specFromComponents({ name: "x", language: "en_US", category: "MARKETING" }, [
      { type: "HEADER", format: "IMAGE" },
      { type: "BODY", text: "Hi" },
      { type: "BUTTONS", buttons: [{ type: "COPY_CODE", text: "Copy" }] },
    ]);
    assert.deepEqual(unsupported, ["image header", "copy_code button"]);
  });

  test("variableCount", () => {
    assert.equal(variableCount("a {{1}} b {{2}} {{2}}"), 2);
    assert.equal(variableCount("none"), 0);
  });
});
