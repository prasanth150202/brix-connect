import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDate, formatDateTime, formatDay, formatRecent } from "./dates";

const lateEvening = "2026-12-23T19:30:00Z"; // already the 24th in India

test("dates are shown in the named time zone, not the machine's", () => {
  assert.equal(formatDateTime(lateEvening, "Asia/Kolkata"), "24 Dec 2026, 1:00 am");
  assert.equal(formatDateTime(lateEvening, "UTC"), "23 Dec 2026, 7:30 pm");
  assert.equal(formatDate(new Date(lateEvening), "Asia/Kolkata"), "24 Dec 2026");
});

test("the inbox shows a time for today and a day otherwise, judged in the account's time zone", () => {
  assert.equal(formatRecent(lateEvening, "Asia/Kolkata", new Date("2026-12-24T04:00:00Z")), "1:00 am");
  assert.equal(formatRecent(lateEvening, "UTC", new Date("2026-12-24T04:00:00Z")), "23 Dec");
});

test("a calendar day never shifts", () => {
  assert.equal(formatDay("2026-09-01"), "1 Sep");
});

test("an unknown time zone falls back to UTC", () => {
  assert.equal(formatDateTime(lateEvening, "Nowhere/Land"), "23 Dec 2026, 7:30 pm");
});
