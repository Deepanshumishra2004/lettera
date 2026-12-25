"use client";
import { useEffect, useRef, useState } from "react";
import { calendarFile, daysUntil, type Lang, type Point } from "../lib/checks.ts";
import { deletePaper, loadPapers, post, Problem, readPhoto, request, savePaper, showDate, today, type Paper } from "./client.ts";
import { words, type Words } from "./words.ts";

type Fail = (e: unknown) => void;
/** randomUUID exists only on https and localhost. */
const newId = () => crypto.randomUUID?.() ??
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
const message = (w: Words, code: string) => (w as Record<string, any>)[`e_${code}`] ?? w.e_failed;

export default function App() {
  const [papers, setPapers] = useState<Paper[] | null>(null);
  const [lang, setLang] = useState<Lang>("hi");
  const [open, setOpen] = useState("");
  const [stage, setStage] = useState<"" | "sending" | "reading" | "explaining">("");
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [letterLang, setLetterLang] = useState("en-IN");
  const job = useRef<AbortController | null>(null);
  const latest = useRef<Paper[]>([]);
  const waiting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const w = words[lang];

  useEffect(() => {
    loadPapers().then((p) => { latest.current = p; setPapers(p); }, (e) => { setLoadFailed(true); fail(e); });
    if (localStorage.getItem("lettera.lang") === "en") setLang("en");
    const go = () => { setOpen(location.hash.slice(1)); setError(""); scrollTo(0, 0); };
    go();
    addEventListener("hashchange", go);
    // Leaving the page: save what is still waiting.
    const leave = () => { for (const id of [...waiting.current.keys()]) flush(id); };
    addEventListener("pagehide", leave);
    return () => { removeEventListener("hashchange", go); removeEventListener("pagehide", leave); };
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const fail: Fail = (e) => {
    if ((e as Error)?.name === "AbortError") return;
    setError(e instanceof Problem ? e.message : "failed");
  };
  const show = (p: Paper[]) => { latest.current = p; setPapers(p); };
  // One request at a time, so an older save can never overwrite a newer one.
  const inOrder = <T,>(work: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(work);
    queue.current = run.catch(() => {});
    return run;
  };
  function flush(id: string) {
    clearTimeout(waiting.current.get(id));
    waiting.current.delete(id);
    inOrder(async () => {
      const p = latest.current.find((x) => x.id === id);
      if (p) await savePaper(p);
    }).catch(fail);
  }
  function change(id: string, c: Change) {
    show(latest.current.map((p) => (p.id === id ? { ...p, ...(typeof c === "function" ? c(p) : c) } : p)));
    clearTimeout(waiting.current.get(id));
    waiting.current.set(id, setTimeout(() => flush(id), 600));
  }
  async function remove(id: string) {
    clearTimeout(waiting.current.get(id));
    waiting.current.delete(id);
    try {
      await inOrder(() => deletePaper(id));
      show(latest.current.filter((p) => p.id !== id));
      location.hash = "";
    } catch (e) { fail(e); }
  }
  const switchLang = (l: Lang) => { setLang(l); try { localStorage.setItem("lettera.lang", l); } catch {} };

  async function add(getPhoto: () => Promise<Blob>, language: string) {
    if (job.current) return;
    const ctl = (job.current = new AbortController());
    setError("");
    try {
      setStage("sending");
      const letter = await readPhoto(await getPhoto(), language, ctl.signal, setStage);
      setStage("explaining");
      const about = await (await post("/api/explain", { letter, lang }, ctl.signal)).json();
      const paper: Paper = {
        id: newId(), created: Date.now(), lang, letter, about,
        deadline: about.deadline?.date ?? "", saved: false, done: false, draft: null, approved: false, chat: [],
      };
      show([paper, ...latest.current]);
      flush(paper.id);
      location.hash = paper.id;
    } catch (e) { fail(e); } finally { job.current = null; setStage(""); }
  }

  const paper = papers?.find((p) => p.id === open);
  return (
    <main>
      <header>
        <a className="name" href="#">{lang === "hi" ? "लेटेरा" : "Lettera"}</a>
        <div className="pick" role="group" aria-label="Language">
          <button aria-pressed={lang === "hi"} onClick={() => switchLang("hi")}>हिंदी</button>
          <button aria-pressed={lang === "en"} onClick={() => switchLang("en")}>English</button>
        </div>
      </header>
      <div role="alert">{error && <p className="error">{message(w, error)}</p>}</div>
      {stage ? (
        <section className="busy" aria-live="polite">
          <div className="sheet" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          <h1>{w[stage]}</h1><p>{w.wait}</p>
          <button onClick={() => job.current?.abort()}>{w.cancel}</button>
        </section>
      ) : paper ? (
        <PaperView key={paper.id} paper={paper} w={w} fail={fail} clear={() => setError("")}
          change={(c) => change(paper.id, c)} remove={() => remove(paper.id)} />
      ) : loadFailed ? <button onClick={() => location.reload()}>{w.again}</button> : papers && (
        <Home papers={papers} w={w} lang={lang} letterLang={letterLang} setLetterLang={setLetterLang}
          add={(f) => add(async () => f, letterLang)}
          sample={(n) => add(async () => (await request(`/samples/${n}.jpg`)).blob(), "en-IN")} />
      )}
    </main>
  );
}

function Home({ papers, w, lang, letterLang, setLetterLang, add, sample }: {
  papers: Paper[]; w: Words; lang: Lang; letterLang: string; setLetterLang: (s: string) => void; add: (f: File) => void; sample: (n: string) => void;
}) {
  const waiting = papers.filter((p) => !p.done).sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.created - b.created);
  const [first, ...rest] = waiting;
  const done = papers.filter((p) => p.done);
  const picker = (label: string, big: boolean, camera: boolean) => (
    <label className={big ? "button main" : "button"}>{label}
      <input type="file" accept="image/*" {...(camera && { capture: "environment" as const })}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />
    </label>
  );
  const row = (p: Paper) => (
    <li key={p.id}><a href={`#${p.id}`}><b lang={p.lang}>{p.about.title}</b><span>{p.done ? w.done : p.deadline ? w.left(daysUntil(p.deadline, today())) : w.noDeadline}</span></a></li>
  );
  return (
    <>
      {first ? (
        <section className="letter next">
          <h2>{w.next}</h2>
          <h1 lang={first.lang}>{first.about.title}</h1>
          <p className="days">{first.deadline ? w.left(daysUntil(first.deadline, today())) : w.noDeadline}</p>
          <a className="button main" href={`#${first.id}`}>{w.open}</a>
        </section>
      ) : <h1 className="tag">{w.tag}</h1>}
      <section className="snap">
        {picker(w.snap, !first, true)}{picker(w.choose, false, false)}
        <div className="pick" role="group" aria-label={w.letterIn}><span>{w.letterIn}</span>
          <button aria-pressed={letterLang === "en-IN"} onClick={() => setLetterLang("en-IN")}>{w.english}</button>
          <button aria-pressed={letterLang === "hi-IN"} onClick={() => setLetterLang("hi-IN")}>{w.hindi}</button>
        </div>
        <p className="samples">{w.samples}{" "}
          <button className="link" onClick={() => sample("insurance")}>{w.insurance}</button>
          <button className="link" onClick={() => sample("electricity")}>{w.electricity}</button></p>
        <p className="small">{w.privacy}</p>
      </section>
      {rest.length > 0 && <section><h2>{w.others}</h2><ul className="list">{rest.map(row)}</ul></section>}
      {done.length > 0 && <section><h2>{w.done}</h2><ul className="list">{done.map(row)}</ul></section>}
    </>
  );
}

type Change = Partial<Paper> | ((p: Paper) => Partial<Paper>);

function PaperView({ paper, w, change, remove, fail, clear }: {
  paper: Paper; w: Words; change: (c: Change) => void; remove: () => void; fail: Fail; clear: () => void;
}) {
  const { about, letter, lang } = paper;
  const [busy, setBusy] = useState<"" | "ask" | "draft">("");
  const [question, setQuestion] = useState("");
  const [reason, setReason] = useState("");
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const spoken = [about.summary, ...about.actions.filter((a) => a.found).map((a) => a.text),
    paper.deadline && `${words[lang].remind}: ${showDate(paper.deadline, lang)}.`].filter(Boolean).join(" ").slice(0, 2400);

  async function ask(q: string) {
    if (!q.trim() || busy) return;
    clear(); setBusy("ask");
    try {
      const a = await (await post("/api/ask", { letter, question: q.trim(), lang })).json();
      change((p) => ({ chat: [...p.chat, { q: q.trim(), ...a }].slice(-20) }));
      setQuestion("");
    } catch (e) { setQuestion(q); fail(e); } finally { setBusy(""); }
  }
  async function write() {
    if (busy) return;
    clear(); setBusy("draft");
    try {
      const draft = await (await post("/api/draft", { letter, lang, reason, refused: about.refused ? "yes" : "no" })).json();
      change({ draft, approved: false });
    } catch (e) { fail(e); } finally { setBusy(""); }
  }
  function toCalendar() {
    const file = calendarFile({ id: paper.id, date: paper.deadline, title: `Lettera: ${about.title}`, notes: about.actions.filter((a) => a.found).map((a) => a.text).join("\n") || about.summary, now: new Date() });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([file], { type: "text/calendar" }));
    a.download = "lettera-reminder.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    change({ saved: true });
  }
  const d = paper.draft;
  const full = d ? `${d.subject ? d.subject + "\n\n" : ""}${d.body}` : "";
  const gaps = /\[[^\]\n]+\]/.test(full);
  const edit = (part: object) => { setCopied(false); change((p) => ({ draft: p.draft && { ...p.draft, says: "", ...part }, approved: false })); };
  const quote = (p: Point) => <Quote quote={p.quote} found={p.found} w={w} />;

  return (
    <>
      <a className="back" href="#">← {w.back}</a>
      <section className="letter" lang={lang}>
        <h1>{about.title}</h1>
        <p className="lead">{about.summary}</p>
        <Voice text={spoken} lang={lang} w={w} fail={fail} />
        {about.amount && <p className="amount"><span>{w.amount}</span> <b>₹{about.amount.value.toLocaleString("en-IN")}</b></p>}
      </section>

      {about.actions.length > 0 && <section><h2>{w.todo}</h2>
        <ol className="steps" lang={lang}>{about.actions.map((a, i) => <li key={i}>{a.text}{quote(a)}</li>)}</ol></section>}

      <section className="date">
        <h2>{w.remind}</h2>
        {paper.deadline ? <p><b>{showDate(paper.deadline, w === words.hi ? "hi" : "en")}</b> <span className="days">{w.left(daysUntil(paper.deadline, today()))}</span></p>
          : about.deadline ? <><Quote quote={about.deadline.quote} found w={w} /><p>{w.countDate}</p></> : <p>{w.noDate}</p>}
        {about.deadline && paper.deadline === about.deadline.date && (about.deadline.sure
          ? <><Quote quote={about.deadline.quote} found w={w} /><p>{w.checkDate}</p></> : <p className="warn">{w.unsure}</p>)}
        <div className="row">
          <input type="date" aria-label={w.remind} value={paper.deadline} onChange={(e) => change({ deadline: e.target.value, saved: false })} />
          <button disabled={!paper.deadline} onClick={toCalendar}>{w.saveDate}</button>
        </div>
        {paper.saved && <p role="status">{w.saved}</p>}
      </section>

      {(about.points.length > 0 || about.hardWords.length > 0) && <section>
        {about.points.length > 0 && <><h2>{w.know}</h2><ul className="plain" lang={lang}>{about.points.map((p, i) => <li key={i}>{p.text}{quote(p)}</li>)}</ul></>}
        {about.hardWords.length > 0 && <><h2>{w.hard}</h2><dl lang={lang}>{about.hardWords.map((h, i) => <div key={i}><dt>{h.word}</dt><dd>{h.meaning}</dd></div>)}</dl></>}
      </section>}

      <section>
        <h2>{w.ask}</h2>
        {paper.chat.map((c, i) => <div className="qa" key={i} lang={lang}><b>{c.q}</b><p>{c.answer}</p>{c.quote && <Quote quote={c.quote} found w={w} />}<Voice text={c.answer} lang={lang} w={w} fail={fail} /></div>)}
        <Microphone w={w} disabled={!!busy} fail={fail} clear={clear} heard={ask} />
        <form className="row" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
          <input aria-label={w.ask} placeholder={w.askHint} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} />
          <button disabled={!!busy || !question.trim()}>{w.send}</button>
        </form>
        <p role="status">{busy === "ask" && `${w.thinking}…`}</p>
      </section>

      <section>
        {!d ? <>
          <h2>{w.reply}</h2>
          <label>{about.refused ? w.whyNo : about.needsReply ? w.whatSay : w.whatWrong}<textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="row"><Microphone w={w} label={w.sayIt} disabled={!!busy} fail={fail} clear={clear} heard={(t) => setReason((r) => `${r} ${t}`.trim())} /></div>
          <button className={about.needsReply ? "main" : ""} disabled={!!busy} onClick={write}>{busy === "draft" ? `${w.writing}…` : about.needsReply ? w.write : w.billReply}</button>
          <p className="small">{w.replyWhy}</p>
        </> : <>
          <h2>{w.reply}</h2>
          {d.says && <p><b>{w.means}</b> <span lang={lang}>{d.says}</span></p>}
          <label>{w.subject}<input value={d.subject} onChange={(e) => edit({ subject: e.target.value })} /></label>
          <label>{w.body}<textarea rows={12} value={d.body} onChange={(e) => edit({ body: e.target.value })} /></label>
          {paper.approved ? <>
            <p role="status"><b>{w.ready}</b></p>
            <div className="row">
              <button className="main" onClick={async () => { try { await navigator.clipboard.writeText(full); setCopied(true); } catch { fail(new Problem("copy")); } }}>{copied ? w.copied : w.copy}</button>
              {typeof navigator !== "undefined" && "share" in navigator && <button onClick={() => navigator.share({ title: d.subject, text: full }).catch(() => {})}>{w.share}</button>}
            </div>
          </> : <>
            {gaps && <p className="warn">{w.gaps}</p>}
            <div className="row"><button className="main" disabled={gaps} onClick={() => change({ approved: true })}>{w.yes}</button>
              <button disabled={!!busy} onClick={write}>{busy === "draft" ? `${w.writing}…` : w.rewrite}</button></div>
          </>}
        </>}
      </section>

      <section>
        <button onClick={() => { change({ done: !paper.done }); if (!paper.done) location.hash = ""; }}>{paper.done ? w.undone : w.markDone}</button>
        <details><summary>{w.wholeText}</summary><pre>{letter}</pre></details>
        <p className="small">{w.notLegal}</p>
        {asking ? <div className="row"><b>{w.removeSure}</b><button onClick={remove}>{w.yesRemove}</button><button onClick={() => setAsking(false)}>{w.no}</button></div>
          : <button className="link" onClick={() => setAsking(true)}>{w.remove}</button>}
      </section>
    </>
  );
}

function Quote({ quote, found, w }: { quote: string; found: boolean; w: Words }) {
  return found ? <span className="quote"><span>{w.proof}</span> <q>{quote}</q></span> : <span className="quote warn">{w.noProof}</span>;
}

let stopPlaying: (() => void) | null = null;

function Voice({ text, lang, w, fail }: { text: string; lang: Lang; w: Words; fail: Fail }) {
  const [state, setState] = useState<"" | "loading" | "playing">("");
  const cache = useRef<{ text: string; url: string } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => { stop.current?.(); if (cache.current) URL.revokeObjectURL(cache.current.url); }, []);

  async function toggle() {
    if (state) { stop.current?.(); return; }
    stopPlaying?.();
    // Created during the tap, so phones allow it to play once the voice arrives.
    const audio = new Audio();
    const ctl = new AbortController();
    const end = () => { ctl.abort(); audio.pause(); setState(""); if (stopPlaying === end) stopPlaying = null; };
    stop.current = stopPlaying = end;
    audio.onended = end;
    setState("loading");
    try {
      if (cache.current?.text !== text) {
        const blob = await (await post("/api/speak", { text, lang }, ctl.signal)).blob();
        if (cache.current) URL.revokeObjectURL(cache.current.url);
        cache.current = { text, url: URL.createObjectURL(blob) };
      }
      if (ctl.signal.aborted) return;
      audio.src = cache.current.url;
      await audio.play();
      setState("playing");
    } catch (e) {
      if (ctl.signal.aborted) return;
      end();
      fail(e instanceof Problem ? e : new Problem("voice"));
    }
  }
  return <button className="voice" onClick={toggle}>{state === "loading" ? `${w.loadingVoice}…` : state ? w.stop : w.listen}</button>;
}

function Microphone({ w, label, disabled, heard, fail, clear }: { w: Words; label?: string; disabled: boolean; heard: (q: string) => void; fail: Fail; clear: () => void }) {
  const [state, setState] = useState<"" | "on" | "sending">("");
  const rec = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (rec.current?.state === "recording") rec.current.stop(); }; }, []);

  async function start() {
    clear(); stopPlaying?.();
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { fail(new Problem("mic")); return; }
    const off = () => stream.getTracks().forEach((t) => t.stop());
    if (gone.current) return off();
    try {
      const r = (rec.current = new MediaRecorder(stream));
      const parts: Blob[] = [];
      const limit = setTimeout(() => r.state === "recording" && r.stop(), 25_000);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = async () => {
        clearTimeout(limit); off();
        if (gone.current) return;
        setState("sending");
        try {
          const form = new FormData();
          form.append("audio", new Blob(parts, { type: (r.mimeType || "audio/webm").replace("video/", "audio/") }), "question");
          const { text } = await (await request("/api/listen", { method: "POST", body: form })).json();
          if (!text) throw new Problem("heard");
          if (!gone.current) heard(text);
        } catch (e) { fail(e); } finally { setState(""); }
      };
      r.start();
      setState("on");
    } catch { off(); fail(new Problem("mic")); }
  }
  return <button className={state === "on" ? "main" : ""} disabled={disabled || state === "sending"} onClick={() => (state === "on" ? rec.current?.stop() : start())}>
    {state === "on" ? w.stopRec : state ? `${w.thinking}…` : label ?? w.speakQ}</button>;
}
