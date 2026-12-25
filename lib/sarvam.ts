// Everything that talks to Sarvam. Server only: it holds the API key.

export type Reason = "no_key" | "no_credit" | "busy" | "unreadable" | "too_long" | "failed";

export class SarvamError extends Error {
  reason: Reason;
  status: number;
  constructor(reason: Reason, message: string, status = 0) {
    super(message);
    this.reason = reason;
    this.status = status;
  }
}

const base = () => process.env.SARVAM_BASE_URL || "https://api.sarvam.ai";

async function call(path: string, init: RequestInit = {}, timeoutMs = 60_000): Promise<Record<string, any>> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new SarvamError("no_key", "SARVAM_API_KEY is not set");
  let res: Response;
  try {
    res = await fetch(base() + path, {
      ...init,
      headers: { ...init.headers, "api-subscription-key": key },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    throw new SarvamError("busy", `${path}: ${(e as Error).message}`);
  }
  if (!res.ok) {
    const body = (await res.text()).slice(0, 500);
    const reason: Reason =
      res.status === 402 ? "no_credit"
      : res.status === 401 || res.status === 403 ? "no_key"
      : res.status === 429 || res.status >= 500 ? "busy"
      : "failed";
    throw new SarvamError(reason, `${path}: ${res.status} ${body}`, res.status);
  }
  return res.json();
}

const postJson = (path: string, body: unknown, timeoutMs?: number) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, timeoutMs);

// ---- Reading a photo (Document AI, Parse). Always a job that has to be polled.

export async function startReading(photo: Blob, filename: string, language: string): Promise<string> {
  const form = new FormData();
  form.append("file", photo, filename);
  form.append("language", language);
  form.append("output_format", "json");
  form.append("content_type", "mixed");
  const { job_id } = await call("/doc-ai/v1/job/parse", { method: "POST", body: form });
  if (typeof job_id !== "string") throw new SarvamError("failed", "no job_id returned");
  return job_id;
}

/** The letter's text, or null while Sarvam is still working. */
export async function readingResult(jobId: string): Promise<string | null> {
  const path = `/doc-ai/v1/job/${encodeURIComponent(jobId)}`;
  const { status } = await call(`${path}/status`);
  if (status === "failed" || status === "rejected") throw new SarvamError("unreadable", `job ${status}`);
  if (status !== "completed" && status !== "partially_completed") return null;
  const text = lettersFrom(await call(`${path}/results`));
  if (text.replace(/\s/g, "").length < 20) throw new SarvamError("unreadable", "almost no text found");
  return text.slice(0, 30_000);
}

function lettersFrom(result: Record<string, any>): string {
  const pages = (result.documents ?? []).flatMap((d: any) => d.pages ?? []);
  return pages
    .map((p: any) =>
      [...(p.blocks ?? [])]
        .sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0))
        .map((b) => plain(String(b.text ?? "")))
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

/** Tables come back as HTML. Keep each row on one line. */
function plain(s: string): string {
  return s
    .replace(/<\/(tr|p|div|h\d|li)>|<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "  ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n")
    .trim();
}

// ---- Thinking (sarvam-105b)

export type Ask<T> = { name: string; schema: object; system: string; user: string; check: (raw: unknown) => T };

/**
 * Asks for JSON and checks it, trying again when the answer is unusable.
 * In tests, sending the schema without also describing it often gave empty answers.
 */
export async function think<T>({ name, schema, system, user, check }: Ask<T>): Promise<T> {
  let strict = true;
  let problem = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    let reply: Record<string, any>;
    try {
      reply = await postJson("/v2/chat/completions", {
        model: "sarvam-105b",
        messages: [
          { role: "system", content: `${system}\n\nReply with only a JSON object matching this schema:\n${JSON.stringify(schema)}` },
          { role: "user", content: user },
        ],
        temperature: attempt ? 0.4 : 0,
        max_tokens: 2500, // Good answers need under 1,500. A runaway one should fail fast.
        reasoning_effort: "low",
        ...(strict && { response_format: { type: "json_schema", json_schema: { name, schema, strict: true } } }),
      }, 90_000);
    } catch (e) {
      // If the schema is ever refused, the prompt still describes it.
      if (strict && e instanceof SarvamError && (e.status === 400 || e.status === 422)) {
        strict = false;
        continue;
      }
      throw e;
    }
    const content = String(reply.choices?.[0]?.message?.content ?? "");
    try {
      return check(JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)));
    } catch (e) {
      problem = (e as Error).message;
    }
  }
  throw new SarvamError("failed", `${name}: unusable answer (${problem})`);
}

// ---- Listening (Saaras) and speaking (Bulbul)

export async function listen(audio: Blob): Promise<string> {
  const type = audio.type.split(";")[0] || "audio/webm";
  const form = new FormData();
  form.append("file", new Blob([audio], { type }), `question.${type.split("/")[1]}`);
  form.append("model", "saaras:v4");
  form.append("mode", "codemix");
  form.append("language_code", "unknown");
  const { transcript } = await call("/speech-to-text", { method: "POST", body: form });
  return String(transcript ?? "").trim();
}

export async function speak(text: string, lang: "hi" | "en"): Promise<Buffer> {
  const { audios } = await postJson("/text-to-speech", {
    text: text.slice(0, 2500),
    language_code: lang === "hi" ? "hi-IN" : "en-IN",
    pace: 0.95,
    output_audio_codec: "mp3",
  });
  if (!audios?.[0]) throw new SarvamError("failed", "no audio returned");
  return Buffer.from(audios[0], "base64");
}
