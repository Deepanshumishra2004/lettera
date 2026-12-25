// Shared by the API routes: request limits, input checks and plain error replies.
import { SarvamError } from "./sarvam.ts";
import { DbError } from "./db.ts";
import type { Lang } from "./checks.ts";

export class BadRequest extends Error {}

const WINDOW_MS = 10 * 60_000;
const PER_VISITOR = 40;
const PER_SERVER = 400;
const hits = new Map<string, number[]>();

// Kept in memory, so each running server counts on its own. It slows down abuse;
// the hard stop is the credit balance on the Sarvam account.
function allowed(req: Request): boolean {
  const now = Date.now();
  const who = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  for (const [k, times] of hits) {
    const recent = times.filter((t) => now - t < WINDOW_MS);
    if (recent.length) hits.set(k, recent);
    else hits.delete(k);
  }
  const mine = hits.get(who) ?? [];
  const total = [...hits.values()].reduce((n, t) => n + t.length, 0);
  if (mine.length >= PER_VISITOR || total >= PER_SERVER) return false;
  hits.set(who, [...mine, now]);
  return true;
}

const STATUS = { no_key: 503, no_credit: 503, busy: 503, unreadable: 422, too_long: 413, failed: 502 };

export async function handle(req: Request, work: () => Promise<Response>, counted = true): Promise<Response> {
  if (counted && !allowed(req)) return Response.json({ error: "limit" }, { status: 429 });
  try {
    return await work();
  } catch (e) {
    if (e instanceof BadRequest) return Response.json({ error: "bad_request" }, { status: 400 });
    if (e instanceof DbError) return Response.json({ error: e.message }, { status: 503 });
    if (e instanceof SarvamError) {
      // Log the kind of failure only. Sarvam's message could repeat parts of a private letter.
      console.error("sarvam", e.reason, e.status);
      return Response.json({ error: e.reason }, { status: STATUS[e.reason] });
    }
    console.error("unexpected", (e as Error).name);
    return Response.json({ error: "failed" }, { status: 500 });
  }
}

export async function body(req: Request, limits: Record<string, number>, optional: Record<string, number> = {}): Promise<{ lang: Lang } & Record<string, string>> {
  const raw = await req.json().catch(() => null);
  const out: Record<string, string> = { lang: raw?.lang === "en" ? "en" : "hi" };
  for (const [name, max] of Object.entries(limits)) {
    const v = raw?.[name];
    if (typeof v !== "string" || !v.trim() || v.length > max) throw new BadRequest(name);
    out[name] = v;
  }
  for (const [name, max] of Object.entries(optional)) out[name] = typeof raw?.[name] === "string" ? raw[name].slice(0, max) : "";
  return out as { lang: Lang } & Record<string, string>;
}

export async function upload(req: Request, name: string, kind: string, maxBytes: number): Promise<{ file: File; form: FormData }> {
  const form = await req.formData().catch(() => null);
  const file = form?.get(name);
  if (!form || !(file instanceof File) || !file.type.startsWith(kind) || !file.size) throw new BadRequest(name);
  if (file.size > maxBytes) throw new SarvamError("too_long", "file too big");
  return { file, form };
}
