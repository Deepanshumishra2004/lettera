// A local stand-in for Sarvam, so the app can be tested without a key or credits.
// Its answers are fixed. It proves the app works, not that Sarvam reads letters well.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const text = (name: string) =>
  readFileSync(`test/letters/${name}.html`, "utf8").replace(/<style>.*?<\/style>/s, "").replace(/<br>|<\/(p|h1|tr|td|small|b)>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
const letters: Record<string, string> = { insurance: text("insurance"), electricity: text("electricity") };
const sizes = Object.keys(letters).map((n) => [n, readFileSync(`public/samples/${n}.jpg`).length] as const);
const polls = new Map<string, number>();

const EXPLAIN: Record<string, object> = {
  insurance: {
    title: "अस्पताल का claim मना हुआ",
    summary: "बीमा कंपनी ने अस्पताल के 84,500 रुपये देने से मना कर दिया है। आप इस फैसले के खिलाफ लिख सकती हैं।",
    points: [{ text: "कंपनी कहती है कि BP की बीमारी पहले से थी और form में नहीं बताई गई।", quote: "The claim is therefore repudiated under Clause 4.1 (Pre-existing Disease)" }],
    actions: [{ text: "Grievance Officer को लिखकर जवाब भेजें।", quote: "submit a written representation with supporting medical records" }, { text: "वकील को पैसे दें।", quote: "This line is not in the letter" }],
    hard_words: [{ word: "Pre-existing Disease", meaning: "ऐसी बीमारी जो policy लेने से पहले से थी।" }],
    deadline: { type: "days", days: 30, quote: "within 30 days from the date of this letter", start: "Date: 18 December 2026" },
    amount: { value: 84500, quote: "your claim for Rs. 84,500" }, kind: "refusal",
  },
  electricity: {
    title: "बिजली का बिल", summary: "आपको 2,847 रुपये का बिजली बिल भरना है। समय पर नहीं भरा तो बिजली कट सकती है।",
    points: [{ text: "इसमें पिछले बिल के 663 रुपये भी हैं।", quote: "Arrears from previous bill" }],
    actions: [{ text: "आखिरी तारीख से पहले बिल भरें।", quote: "supply to the premises is liable to be disconnected" }],
    hard_words: [], deadline: { type: "date", days: 0, quote: "05 January 2027" },
    amount: { value: 2847, quote: "Rs. 2,847.00" }, kind: "payment_due",
  },
};

/** Swaps each quoted phrase for its line number in the letter the app sent. */
const withLines = (v: unknown, prompt: string): unknown => {
  if (Array.isArray(v)) return v.map((x) => withLines(x, prompt));
  if (!v || typeof v !== "object") return v;
  const find = (q: string) => Number(prompt.split("\n").find((l) => l.includes(q))?.split(":")[0] ?? 0);
  return Object.fromEntries(Object.entries(v).map(([k, x]) =>
    k === "quote" ? ["line", find(x)] : k === "start" ? ["start_line", find(x)] : [k, withLines(x, prompt)]));
};

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks);
  const send = (v: unknown, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  const url = req.url ?? "";
  if (!req.headers["api-subscription-key"]) return send({ error: "no key" }, 403);
  if (url.endsWith("/job/parse")) {
    // The app re-encodes photos, so pick by closest size.
    const name = [...sizes].sort((a, b) => Math.abs(a[1] - raw.length) - Math.abs(b[1] - raw.length))[0][0];
    const id = `${process.env.FAKE_LETTER || name}-${Date.now()}`;
    polls.set(id, 0);
    return send({ job_id: id, status: "pending" });
  }
  const job = url.match(/\/job\/([^/]+)\/(status|results)$/);
  if (job?.[2] === "status") {
    const n = (polls.get(job[1]) ?? 0) + 1;
    polls.set(job[1], n);
    return send({ status: n < 2 ? "processing" : "completed" });
  }
  if (job) return send({ documents: [{ pages: [{ page_num: 1, blocks: [{ reading_order: 1, text: letters[job[1].split("-")[0]] }] }] }] });
  if (url === "/v2/chat/completions") {
    const b = JSON.parse(raw.toString());
    if (b.response_format && process.env.FAKE_NO_SCHEMA) return send({ error: "unsupported" }, 400);
    const which = b.messages[1].content.includes("Bijli") ? "electricity" : "insurance";
    const task = b.messages[0].content;
    const out = task.includes("- hard_words") ? EXPLAIN[which]
      : task.includes("- request:") ? { reason: b.messages[1].content.includes("<reason>") ? "The illness began after the policy started." : "", request: "Please look at the case again and share the records you relied on." }
      : task.includes("Translate the text") ? { text: "मैं इस फैसले से सहमत नहीं हूं। कृपया इसे फिर से देखें और कागज़ दें।" }
      : { answer: "इसका मतलब है ऐसी बीमारी जो policy लेने से पहले से थी।", quote: "Clause 4.1 (Pre-existing Disease)" };
    return send({ choices: [{ message: { content: "```json\n" + JSON.stringify(withLines(out, b.messages[1].content)) + "\n```" } }] });
  }
  if (url === "/text-to-speech") {
    const n = 8000, wav = Buffer.alloc(44 + n * 2);
    wav.write("RIFF"); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
    return send({ audios: [wav.toString("base64")] });
  }
  if (url === "/speech-to-text") return send({ transcript: "Pre-existing disease का मतलब क्या है?", language_code: "hi-IN" });
  send({ error: "not found" }, 404);
}).listen(Number(process.env.PORT || 4010), "127.0.0.1", () => console.log("fake Sarvam is running"));
