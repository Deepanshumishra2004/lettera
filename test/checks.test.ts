import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, calendarFile, checkAnswer, checkDraft, checkExplanation, datesIn, daysUntil, isDate, readDeadline, references, splitLines, unsupported } from "../lib/checks.ts";

const letter = "Date: 18 December 2026\nClaim No. NHI/2026/004518 of Smt. Kamla for Rs. 84,500. You may write to help@a.example within 30 days from the date of this letter.\nPeriod 15 November 2026 to 15 December 2026\nDue date 05/01/2027";

test("letter splits into lines without breaking abbreviations", () => {
  assert.deepEqual(splitLines(letter), [
    "Date: 18 December 2026", "Claim No. NHI/2026/004518 of Smt. Kamla for Rs. 84,500.",
    "You may write to help@a.example within 30 days from the date of this letter.",
    "Period 15 November 2026 to 15 December 2026", "Due date 05/01/2027"]);
});
test("dates", () => {
  assert.equal(addDays("2026-12-18", 30), "2027-01-17");
  assert.equal(daysUntil("2027-01-17", "2026-12-25"), 23);
  assert.ok(isDate("2026-12-31") && !isDate("2026-02-30") && !isDate("soon"));
  assert.deepEqual(datesIn("5th Jan, 2027"), ["2027-01-05"]);
  assert.deepEqual(datesIn("January 5, 2027"), ["2027-01-05"]);
  assert.deepEqual(datesIn("अंतिम तिथि ०५.०१.२०२७"), ["2027-01-05"]);
  assert.deepEqual(datesIn("5 जनवरी 2027 और 05-01-27"), ["2027-01-05"]);
  assert.deepEqual(datesIn("Period 15 November 2026 to 15 December 2026"), ["2026-11-15", "2026-12-15"]);
  assert.deepEqual(datesIn("Consumer No. 5512 0098 731, 312 units, Rs. 2,847.00"), []);
});
test("deadline comes from the printed lines", () => {
  assert.deepEqual(readDeadline({ type: "days", line: 3, days: 30, start_line: 1 }, letter), { date: "2027-01-17", quote: splitLines(letter)[2], sure: true });
  assert.equal(readDeadline({ type: "days", line: 3, days: 60, start_line: 1 }, letter)?.sure, false);
  assert.equal(readDeadline({ type: "days", line: 3, days: 30, start_line: 0 }, letter)?.date, "2027-01-17");
  assert.equal(readDeadline({ type: "days", line: 1, days: 15, start_line: 0 }, "Reply within 15 days of receipt.\nDate: 18 December 2026")?.date, null);
  assert.deepEqual(readDeadline({ type: "date", line: 5 }, letter), { date: "2027-01-05", quote: "Due date 05/01/2027", sure: true });
  assert.equal(readDeadline({ type: "date", line: 4 }, letter)?.sure, false);
  assert.equal(readDeadline({ type: "date", line: 99 }, letter), null);
  assert.equal(readDeadline({ type: "none" }, letter), null);
});
test("miscopied numbers and addresses are caught", () => {
  assert.deepEqual(unsupported("Rs 84,500, claim 004518, ८४५००", letter), []);
  assert.deepEqual(unsupported("NHI/2020/004518 help@b.example", letter), ["2020", "help@b.example"]);
  const e = checkExplanation({ kind: "information", title: "t", summary: "The company will not pay your claim of Rs 84,500", points: [{ text: "They want Rs 48,500 back", line: 2 }, { text: "ask a friend", line: 0 }, { text: "text", line: 1 }], amount: { value: 48500, line: 2 } }, letter, "en");
  assert.equal(e.amount, null);
  assert.deepEqual(e.points, []);
  for (const summary of ["summary", "...", "The company will not pay your claim of Rs 48,500", "कंपनी ने आपके अस्पताल के पैसे देने से मना कर दिया है"]) {
    assert.throws(() => checkExplanation({ kind: "information", title: "t", summary }, letter, "en"), summary);
  }
  assert.throws(() => checkExplanation({ kind: "refusal", title: "t", summary: "The company will not pay your claim" }, letter, "en"));
  assert.equal(checkAnswer({ answer: "7 days is too late", line: 0 }, letter, "Can I go after 7 days?", "en").found, false);
});
test("the reply never invents a reason", () => {
  const parts = { reason: "They never told me.", request: "Please look at my case again." };
  const blank = checkDraft(parts, letter, "", true);
  assert.equal(blank.subject, "Regarding Claim No. NHI/2026/004518");
  assert.ok(blank.body.includes("your letter dated 18 December 2026.\nClaim No. NHI/2026/004518"));
  assert.ok(blank.body.includes("because [write your reason]") && !blank.body.includes("never told me"));
  assert.ok(checkDraft(parts, letter, "unhone bataya nahi", true).body.includes("I do not agree with this decision. They never told me."));
  assert.ok(checkDraft(parts, letter, "", false).body.includes("[Write what you want to tell them.]"));
  assert.ok(checkDraft({ request: "..." }, letter, "", true).body.includes("share the papers it was based on"));
  assert.throws(() => checkDraft({ request: "Please review claim NHI/2020/004518 again." }, letter, "", true));
  assert.throws(() => checkDraft({ request: "Please find attached my records." }, letter, "", true));
});
test("reference numbers keep the letter's own names", () => {
  assert.deepEqual(references("Consumer No. | 5512 0098 731\nquoting your Consumer No.\nBill date | 20 December 2026"), ["Consumer No. 5512 0098 731"]);
  assert.deepEqual(references("Claim No. NHI/2026/004518 dated 1 May\nPolicy No. NH-7730921"), ["Claim No. NHI/2026/004518", "Policy No. NH-7730921"]);
  assert.deepEqual(references("उपभोक्ता संख्या: 551200"), ["उपभोक्ता संख्या 551200"]);
  assert.deepEqual(references("No numbers here"), []);
});
test("calendar file is safe and folded", () => {
  const f = calendarFile({ id: "a", date: "2027-01-17", title: "बीमा का जवाब, भेजें; अभी".repeat(4), notes: "a\nEND:VEVENT", now: new Date(0) });
  assert.ok(f.includes("DTSTART:20270117T100000") && !f.includes("\nEND:VEVENT\r\nEND:VEVENT"));
  assert.ok(f.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
});
