// Code-side checks on what the model says about a letter. The model proposes;
// nothing is shown as certain unless the letter's own words back it up.

export type Lang = "hi" | "en";
export type Point = { text: string; quote: string; found: boolean };
export type Deadline = { date: string | null; quote: string; sure: boolean };

export type Explanation = {
  title: string;
  summary: string;
  points: Point[];
  actions: Point[];
  hardWords: { word: string; meaning: string }[];
  deadline: Deadline | null;
  amount: { value: number; quote: string } | null;
  /** It says no to something, so the person may want to disagree. */
  refused: boolean;
  needsReply: boolean;
};

const latinDigits = (s: string) =>
  s.replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966));

/** The letter as short numbered lines. The model points at a number; code fetches the words. */
export function splitLines(letter: string): string[] {
  return letter
    .split("\n")
    .flatMap((l) => l.split(/(?<=[.।?!])(?<!\b(?:No|Nos|Rs|Smt|Shri|Sri|Dr|Mr|Mrs|Ms|M\/s|Ltd|Pvt|Co|St|Sec|Cl)\.)\s+(?=[A-Z\u0900-\u097F])/i))
    .map((l) => l.trim())
    .filter(Boolean);
}

const lineAt = (letter: string, n: unknown) =>
  (Number.isInteger(n) && splitLines(letter)[(n as number) - 1]) || "";

const numbersIn = (s: string) =>
  (latinDigits(s).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, "")));
const emailsIn = (s: string) => s.toLowerCase().match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];

/** Numbers and email addresses in `text` that `source` does not contain. The model sometimes miscopies them. */
export function unsupported(text: string, source: string): string[] {
  const numbers = new Set(numbersIn(source));
  const emails = new Set(emailsIn(source));
  return [
    ...numbersIn(text).filter((n) => !numbers.has(n)).map(String),
    ...emailsIn(text).filter((e) => !emails.has(e)),
  ];
}

function mustMatch(text: string, source: string) {
  const bad = unsupported(text, source);
  if (bad.length) throw new Error(`${bad.length} number(s) or address(es) not in the letter`);
}

/** Accepts only real calendar dates written YYYY-MM-DD. */
export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `today` to `date`; negative when it has passed. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
}

const MONTHS = [
  "jan|जनवरी", "feb|फरवरी|फ़रवरी", "mar|मार्च", "apr|अप्रैल", "may|मई", "jun|जून",
  "jul|जुलाई", "aug|अगस्त", "sep|सितंबर|सितम्बर", "oct|अक्टूबर|अक्तूबर", "nov|नवंबर|नवम्बर", "dec|दिसंबर|दिसम्बर",
];
const monthNumber = (s: string) =>
  /^\d+$/.test(s) ? Number(s) : MONTHS.findIndex((m) => m.split("|").some((x) => s.startsWith(x))) + 1;

/** Every date printed in the text, in common Indian forms (day before month), as YYYY-MM-DD. */
export function datesIn(text: string): string[] {
  const t = latinDigits(text).toLowerCase();
  const found = new Set<string>();
  const add = (y: string, m: string, d: string) => {
    const date = `${y.length === 2 ? "20" + y : y}-${String(monthNumber(m)).padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (isDate(date)) found.add(date);
  };
  const word = "([\\p{L}\\p{M}]{3,})";
  for (const m of t.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[\\s.,/-]*${word}[\\s.,/-]*(\\d{4}|\\d{2})(?!\\d)`, "gu"))) add(m[3], m[2], m[1]);
  for (const m of t.matchAll(new RegExp(`${word}[\\s.]*(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, "gu"))) add(m[3], m[1], m[2]);
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})(?!\d)/g)) add(m[3], m[2], m[1]);
  for (const m of t.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) add(m[1], m[2], m[3]);
  return [...found];
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown, max = 1200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map(obj) : []);

export const isHindi = (s: string) => {
  const hindi = s.match(/[\u0900-\u097F]/g)?.length ?? 0;
  return hindi > (s.match(/[a-z]/gi)?.length ?? 0) / 2;
};

/** The model sometimes sends back an empty template, or answers in the other language. */
function mustBeReal(text: string, lang: Lang, least: number) {
  if ((text.match(/\p{L}/gu)?.length ?? 0) < least) throw new Error("answer is only a placeholder");
  if (isHindi(text) !== (lang === "hi")) throw new Error("answer is in the wrong language");
}

/** The letter's own date, when exactly one line is labelled with it. */
function letterDate(letter: string): string[] {
  const labelled = splitLines(letter).filter((l) => /^((bill|letter|notice|issue) )?(date|dated|dt|दिनांक|तारीख|तिथि)(?![\p{L}\p{M}])/iu.test(l) && datesIn(l).length === 1);
  return labelled.length === 1 ? datesIn(labelled[0]) : [];
}
const FROM_LETTER_DATE = /(date of (this|the) (letter|notice|communication))|((पत्र|नोटिस) की (तारीख|तिथि|दिनांक))/i;

/** Finds the deadline by reading the dates on the lines the model points at. */
export function readDeadline(raw: unknown, letter: string): Deadline | null {
  const r = obj(raw);
  if (r.type !== "date" && r.type !== "days") return null;
  const quote = lineAt(letter, r.line);
  if (!quote) return null;
  if (r.type === "date") {
    const dates = datesIn(quote);
    return { date: dates[0] ?? null, quote, sure: dates.length === 1 };
  }
  const days = Number(r.days);
  const starts = FROM_LETTER_DATE.test(quote) ? letterDate(letter) : datesIn(lineAt(letter, r.start_line));
  if (!starts.length || !Number.isInteger(days) || days <= 0 || days > 1000) return { date: null, quote, sure: false };
  return { date: addDays(starts[0], days), quote, sure: starts.length === 1 && numbersIn(quote).includes(days) };
}

function readAmount(raw: unknown, letter: string): Explanation["amount"] {
  const r = obj(raw);
  const value = Number(r.value);
  const quote = lineAt(letter, r.line);
  // An amount that is not on its line is wrong, so it is left out.
  return value > 0 && numbersIn(quote).includes(value) ? { value, quote } : null;
}

const readPoints = (raw: unknown, letter: string, max: number): Point[] =>
  list(raw, max)
    .map((p) => {
      const quote = lineAt(letter, p.line);
      return { text: str(p.text), quote, found: !!quote };
    })
    .filter((p) => (p.text.match(/\p{L}/gu)?.length ?? 0) >= 8 && p.found && !unsupported(p.text, letter).length);

/** Turns the model's answer into something safe to show, or throws if unusable. */
export function checkExplanation(raw: unknown, letter: string, lang: Lang): Explanation {
  const r = obj(raw);
  const out: Explanation = {
    title: str(r.title, 120),
    summary: str(r.summary),
    points: readPoints(r.points, letter, 5),
    actions: readPoints(r.actions, letter, 4),
    hardWords: list(r.hard_words, 5)
      .map((w) => ({ word: str(w.word, 80), meaning: str(w.meaning, 400) }))
      .filter((w) => w.word && w.meaning),
    deadline: readDeadline(r.deadline, letter),
    amount: readAmount(r.amount, letter),
    refused: r.kind === "refusal",
    needsReply: r.kind === "refusal" || r.kind === "asks_for_reply",
  };
  if (!out.title || !out.summary) throw new Error("explanation is missing its title or summary");
  mustBeReal(out.summary, lang, 30);
  if (!out.actions.length && r.kind !== "information") throw new Error("no steps given");
  mustMatch(`${out.title} ${out.summary}`, letter);
  return out;
}

export function checkAnswer(raw: unknown, letter: string, question: string, lang: Lang): { answer: string; quote: string; found: boolean } {
  const r = obj(raw);
  const answer = str(r.answer, 2000);
  mustBeReal(answer, lang, 8);
  mustMatch(answer, `${letter}\n${question}`);
  const quote = lineAt(letter, r.line);
  return { answer, quote, found: !!quote };
}

const FRAME = {
  en: {
    hello: "Dear Sir/Madam,", about: "I am writing about your letter", dated: (d: string) => ` dated ${d}`, stop: ".", re: "Regarding", reply: "Regarding your letter",
    ask: "Please look at this again and share the papers it was based on.",
    no: "I do not agree with this decision.", gapNo: "I do not agree with this decision because [write your reason].",
    gap: "[Write what you want to tell them.]", end: "Yours faithfully,\n[Your name]\n[Your phone number]",
  },
  hi: {
    hello: "महोदय/महोदया,", about: "यह चिट्ठी आपके पत्र के बारे में है", dated: (d: string) => ` (तारीख ${d})`, stop: "।", re: "विषय:", reply: "आपके पत्र के बारे में",
    ask: "कृपया इसे फिर से देखें और जिन कागज़ों के आधार पर यह लिखा गया है, वे मुझे दें।",
    no: "मैं इस फैसले से सहमत नहीं हूं।", gapNo: "मैं इस फैसले से सहमत नहीं हूं क्योंकि [अपना कारण लिखें]।",
    gap: "[आप क्या बताना चाहते हैं, यहां लिखें।]", end: "भवदीय,\n[आपका नाम]\n[आपका फोन नंबर]",
  },
};

/** Reference numbers with the names the letter gives them, such as "Claim No. NHI/2026/004518". At most two. */
export function references(letter: string): string[] {
  const value = "([A-Z0-9][A-Z0-9/-]*(?: \\d[A-Z0-9/-]*)*)";
  const english = new RegExp(`\\b(claim|policy|consumer|customer|account|application|complaint|case|file|loan|reference|ref|registration|notice|bill|invoice)\\s*(?:no|number|id)\\b[\\s.:|#]*${value}`, "gi");
  const hindi = new RegExp(`([\\p{L}\\p{M}]+)\\s*(?:संख्या|क्रमांक|नंबर)[\\s.:|]*${value}`, "giu");
  const found = new Map<string, string>();
  for (const line of splitLines(letter)) {
    for (const m of line.matchAll(english)) if (/\d/.test(m[2]) && !found.has(m[2])) found.set(m[2], `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} No. ${m[2]}`);
    for (const m of line.matchAll(hindi)) if (/\d/.test(m[2]) && !found.has(m[2])) found.set(m[2], `${m[1]} संख्या ${m[2]}`);
  }
  return [...found.values()].slice(0, 2);
}

/** Builds the reply. The model words two sentences; facts come from the letter and the reason from the person. */
export function checkDraft(raw: unknown, letter: string, reason: string, refused: boolean): { subject: string; body: string; core: string } {
  const r = obj(raw);
  const letterLang: Lang = isHindi(letter) ? "hi" : "en";
  const f = FRAME[letterLang];
  // Sometimes the model leaves this blank. A standard request does the job.
  const request = (str(r.request).match(/\p{L}/gu)?.length ?? 0) >= 15 ? str(r.request) : f.ask;
  const why = reason ? str(r.reason) : "";
  mustBeReal(request, letterLang, 15);
  if (/\b(attach|enclos|herewith|sending)|संलग्न|भेज रह/i.test(request)) throw new Error("draft says papers are being sent");
  if (reason) mustBeReal(why, letterLang, 5);
  mustMatch(`${request}\n${why}`, `${letter}\n${reason}`);
  const refs = references(letter);
  const [date] = letterDate(letter);
  const printed = date && new Date(date + "T00:00:00Z").toLocaleDateString(letterLang === "hi" ? "hi-IN-u-nu-latn" : "en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const opening = f.about + (printed ? f.dated(printed) : "") + f.stop + (refs.length ? `\n${refs.join("\n")}` : "");
  const middle = why ? [refused && f.no, why].filter(Boolean).join(" ") : refused ? f.gapNo : f.gap;
  return {
    subject: refs.length ? `${f.re} ${refs[0]}` : f.reply,
    body: [f.hello, opening, middle, request, f.end].join("\n\n"),
    core: [why ? middle : refused ? f.no : "", request].filter(Boolean).join(" "),
  };
}

/** The main part of the reply in the person's own language, so they know what they are agreeing to. */
export function checkRetelling(raw: unknown, reply: string, lang: Lang): string {
  const text = str(obj(raw).text, 1500);
  mustBeReal(text, lang, 15);
  mustMatch(text, reply);
  return text;
}

const icsText = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function fold(line: string): string {
  const enc = new TextEncoder();
  let out = "", size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 73) { out += "\r\n "; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

/** A calendar file: 10 AM on the last date, with alerts then and two days before. */
export function calendarFile(p: { id: string; date: string; title: string; notes: string; now: Date }): string {
  const day = p.date.replace(/-/g, "");
  const alarm = (t: string) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(p.title)}`, `TRIGGER:${t}`, "END:VALARM"];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lettera//EN", "BEGIN:VEVENT",
    `UID:${p.id}@lettera`,
    `DTSTAMP:${p.now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART:${day}T100000`, `DTEND:${day}T103000`,
    `SUMMARY:${icsText(p.title)}`, `DESCRIPTION:${icsText(p.notes)}`,
    ...alarm("-P2D"), ...alarm("PT0M"),
    "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}
