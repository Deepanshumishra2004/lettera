// Sprint 1 check: can Sarvam read and explain a letter correctly?
//   npm run test:letters                      both sample letters
//   npm run test:letters -- insurance a.jpg   your own phone photo of the insurance letter
import { readFile } from "node:fs/promises";
import { draft, explain } from "../lib/letter.ts";
import { listen, readingResult, SarvamError, speak, startReading } from "../lib/sarvam.ts";

const expected = JSON.parse(await readFile("test/letters/expected.json", "utf8"));
const [only, photo] = process.argv.slice(2);
let failures = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got: ${JSON.stringify(got)})`}`);
};

for (const [name, want] of Object.entries<any>(expected)) {
  if (only && only !== name) continue;
  const path = photo ?? `public/samples/${name}.jpg`;
  console.log(`\n${name}: ${path}`);
  try {
    const started = Date.now();
    const type = path.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
    const id = await startReading(new Blob([await readFile(path)], { type }), type === "image/png" ? "letter.png" : "letter.jpg", want.letterLanguage);
    let text: string | null = null;
    while (!(text = await readingResult(id))) {
      if (Date.now() - started > 120_000) throw new Error("reading took over 2 minutes");
      await new Promise((r) => setTimeout(r, 2000));
    }
    console.log(`  read in ${Math.round((Date.now() - started) / 1000)} s`);
    for (const part of want.textMustContain) check(`text has "${part}"`, text.includes(part), text.slice(0, 300));

    for (const lang of ["hi", "en"] as const) {
      const t0 = Date.now();
      const e = await explain(text, lang);
      console.log(`  explained in ${Math.round((Date.now() - t0) / 1000)} s`);
      check(`${lang}: deadline ${want.deadline}, backed by the letter`, e.deadline?.date === want.deadline && !!e.deadline?.sure, e.deadline);
      check(`${lang}: amount ${want.amount}, backed by the letter`, e.amount?.value === want.amount, e.amount);
      check(`${lang}: needs reply = ${want.needsReply}`, e.needsReply === want.needsReply, e.needsReply);
      check(`${lang}: every point is backed by the letter`, [...e.points, ...e.actions].every((p) => p.found), [...e.points, ...e.actions].filter((p) => !p.found));
      if (lang === "hi") check("hi: written in Devanagari", /[\u0900-\u097F]{3}/.test(e.summary), e.summary);
      console.log(`  Read this yourself (${lang}): ${e.title}. ${e.summary}`);
      for (const p of [...e.points, ...e.actions]) console.log(`    - ${p.text}  [${p.quote}]`);
      for (const h of e.hardWords) console.log(`    ${h.word}: ${h.meaning}`);
      if (lang === "hi") {
        if (want.needsReply) {
          const d = await draft(text, "डॉक्टर ने BP की बीमारी policy लेने के बाद बताई थी", true, "hi");
          check("draft leaves a place for the name", d.body.includes("["), d.body);
          check("draft uses the person's reason", /doctor/i.test(d.body), d.body);
          console.log(`  Draft: ${d.subject}\n${d.body}\n  (${d.says})`);
        }
        const audio = await speak(e.summary, "hi");
        const heard = await listen(new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }));
        check("voice out, then voice in, returns words", heard.length > 10, heard);
        console.log(`  Heard back: ${heard}`);
      }
    }
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${e instanceof SarvamError ? `${e.reason}: ${e.message}` : (e as Error).message}`);
  }
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exitCode = failures ? 1 : 0;
