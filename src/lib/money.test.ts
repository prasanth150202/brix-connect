import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMinor, parseMinor } from "./money";

test("parseMinor turns what a person types into whole minor units", () => {
  const cases: [string, number | null][] = [
    ["249", 24_900],
    ["249.5", 24_950],
    ["249.50", 24_950],
    [" 0.99 ", 99],
    ["1,299.00", 129_900],
    ["0", 0],
    [".5", 50],
  ];
  for (const [input, expected] of cases) assert.equal(parseMinor(input), expected, input);
});

test("parseMinor refuses anything that isn't a plain non-negative amount of at most two decimals", () => {
  for (const bad of ["", "abc", "-5", "1.234", "1e3", "12.5.1", "₹5", "99999999999"]) assert.equal(parseMinor(bad), null, bad);
});

test("parseMinor doesn't suffer from floating point (19.99 and 1.15 are exact)", () => {
  assert.equal(parseMinor("19.99"), 1_999);
  assert.equal(parseMinor("1.15"), 115);
  assert.equal(parseMinor("0.29"), 29);
});

test("formatMinor shows the amount in the currency, including zero", () => {
  assert.equal(formatMinor(24_900, "INR"), "₹249.00");
  assert.equal(formatMinor(0, "INR"), "₹0.00");
  assert.equal(formatMinor(1_999, "USD"), "$19.99");
});
