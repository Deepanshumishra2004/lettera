// Browser-side helpers: papers, server calls, photo shrinking, voice.
import type { Explanation, Lang } from "../lib/checks.ts";

export type Paper = {
  id: string; created: number; lang: Lang; letter: string; about: Explanation;
  deadline: string; saved: boolean; done: boolean;
  draft: { subject: string; body: string; says: string } | null; approved: boolean;
  chat: { q: string; answer: string; quote: string; found: boolean }[];
};

export class Problem extends Error {}

export async function request(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await fetch(url, init); } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Problem("offline");
  }
  if (!res.ok) throw new Problem((await res.json().catch(() => null))?.error ?? "failed");
  return res;
}
export const post = (url: string, data: object, signal?: AbortSignal) =>
  request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data), signal });

const OLD_KEY = "munshi.papers.v1";

/** Loads this browser's papers, first moving over any that an older version kept in the browser. */
export async function loadPapers(): Promise<Paper[]> {
  let old: Paper[] = [];
  try { old = JSON.parse(localStorage.getItem(OLD_KEY) ?? "[]"); } catch {}
  const { papers } = await (await request("/api/papers")).json();
  if (Array.isArray(old) && old.length) {
    const missing = old.filter((o) => !papers.some((p: Paper) => p.id === o.id));
    for (const p of missing) await savePaper(p);
    localStorage.removeItem(OLD_KEY);
    return [...papers, ...missing];
  }
  return papers;
}
export function savePaper(p: Paper) {
  const body = new Blob([JSON.stringify(p)], { type: "application/json" });
  // keepalive lets a small save finish after the page closes. Browsers refuse it above 64 KB.
  return request(`/api/papers/${p.id}`, { method: "PUT", body, keepalive: body.size < 60_000 });
}
export const deletePaper = (id: string) => request(`/api/papers/${id}`, { method: "DELETE" });

/** Phone photos can be 10 MB. Small enough to send, big enough to read. */
export async function shrink(file: Blob): Promise<Blob> {
  let img: ImageBitmap;
  try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Problem("photo"); }
  const k = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  for (const q of [0.88, 0.7, 0.5]) {
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));
    if (out && out.size < 3_800_000) return out;
  }
  throw new Problem("too_long");
}

export async function readPhoto(photo: Blob, letterLanguage: string, signal: AbortSignal, onStage: (s: "sending" | "reading") => void) {
  onStage("sending");
  const form = new FormData();
  form.append("photo", await shrink(photo), "letter.jpg");
  form.append("letterLanguage", letterLanguage);
  const { id } = await (await request("/api/read", { method: "POST", body: form, signal })).json();
  onStage("reading");
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    signal.throwIfAborted();
    const { text } = await (await request(`/api/read/${id}`, { signal })).json();
    if (text) return text as string;
  }
  throw new Problem("busy");
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const showDate = (date: string, lang: Lang) =>
  new Date(date + "T00:00:00").toLocaleDateString(lang === "hi" ? "hi-IN-u-nu-latn" : "en-IN", { day: "numeric", month: "long", year: "numeric" });
