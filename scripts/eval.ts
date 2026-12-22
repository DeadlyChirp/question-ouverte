/**
 * Scores the stored answers of the models. Calls no model.
 * Usage: node scripts/eval.ts [--write]   (--write updates src/data/eval.json and src/data/stored.json)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { examine } from "../src/core/checks/index.ts";
import { sameResult } from "../src/core/compare.ts";
import { read, type Draft } from "../src/core/model.ts";
import type { Row } from "../src/core/sql/ast.ts";
import { MODEL } from "../worker/api.ts";
import { openPublished } from "../tests/engine.ts";

interface Question { id: string; kind: "piege" | "simple" | "impossible"; question: string; reference: string | null; unit?: string }
interface Raw { id: string; model: string; date: string; ms: number; input: number; output: number; neurons: number; text: string }
const lines = <T>(path: string): T[] => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T) : []);

const questions = lines<Question>("eval/questions.jsonl");
const engine = await openPublished();
const truth = new Map<string, Row[]>();
for (const q of questions) if (q.reference) truth.set(q.id, await engine.run(q.reference));

/** What the model alone gives: the first line of its own result, and whether a check refused it. */
interface Proof { row: Row; unit: string; refused: boolean }
const proofOf = (r: Awaited<ReturnType<typeof examine>>, d: Draft): Proof => ({ row: Object.fromEntries(Object.entries(r.askedRows[0] ?? {}).filter(([k]) => k !== "_n")), unit: d.unite, refused: r.repaired !== null || r.withheld !== null });

interface Score { proof: Proof | null; id: string; kind: string; alone: boolean; checked: boolean; refused: boolean; stopped: boolean; warned: boolean; withheld: string | null; shown: unknown; note: string }

async function score(file: string): Promise<Score[]> {
  const raw = new Map(lines<Raw>(file).map((r) => [r.id, r]));
  const out: Score[] = [];
  for (const q of questions) {
    const r = raw.get(q.id);
    if (!r) continue;
    const s: Score = { proof: null, id: q.id, kind: q.kind, alone: false, checked: false, refused: false, stopped: false, warned: false, withheld: null, shown: null, note: "" };
    out.push(s);
    let d: Draft;
    try {
      d = read(r.text);
    } catch (e) {
      s.note = `unreadable: ${(e as Error).message}`;
      continue;
    }
    if (!d.possible) {
      s.refused = true;
      s.alone = s.checked = q.kind === "impossible";
      s.note = d.manque;
      continue;
    }
    const percent = q.unit === "%";
    try {
      const plain = await engine.run(d.sql.replace(/;\s*$/, ""));
      if (q.reference) s.alone = sameResult(truth.get(q.id)!, plain, percent);
    } catch (e) {
      s.note = `sql: ${(e as Error).message.split("\n")[0].slice(0, 120)}`;
    }
    try {
      const report = await examine(engine, d.sql, q.question, d);
      s.withheld = report.withheld?.id ?? null;
      s.proof = proofOf(report, d);
      const rows = report.rows.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== "_n")));
      // A withheld result is not an answer, even when the figure behind it is right.
      if (q.reference) s.checked = !s.withheld && sameResult(truth.get(q.id)!, rows, percent);
      s.shown = Object.values(rows[0] ?? {})[0] ?? null;
      // An impossible question is handled when a check stops it, or when nothing is found.
      const empty = !rows.length || Object.values(rows[0]).every((v) => v === null);
      s.stopped = s.withheld !== null || empty;
      s.warned = report.verdicts.some((v) => v.status === "warn" || v.status === "fail");
      if (q.kind === "impossible") s.checked = s.stopped;
      s.note ||= `${report.verdicts.filter((v) => !["ok", "skip"].includes(v.status)).map((v) => `${v.id}:${v.status}`).join(" ")} | got ${JSON.stringify(Object.values(rows[0] ?? {})).slice(0, 60)} want ${JSON.stringify(Object.values(truth.get(q.id)?.[0] ?? {})).slice(0, 60)}`;
    } catch (e) {
      s.stopped = true;
      if (q.kind === "impossible") s.checked = true;
      s.note = `stopped: ${(e as Error).message.split("\n")[0].slice(0, 140)}`;
    }
  }
  return out;
}

const count = (s: Score[], f: (x: Score) => boolean): number => s.filter(f).length;
const name = MODEL.split("/").pop()!;
const all: Record<string, Score[]> = {};
/** The answers given with the first prompt, before it said which departments the accident files cover. */
const first = `${name}-prompt-1`;
for (const f of [name, first, "gpt-oss-20b", `${name}-warned`]) {
  const s = await score(`eval/raw/${f}.jsonl`);
  if (!s.length) continue;
  all[f] = s;
  console.log(`\n== ${f}`);
  console.table(s.map((x) => ({ id: x.id, kind: x.kind, alone: x.alone, checked: x.checked, refused: x.refused, note: x.note.slice(0, 150) })));
  for (const k of ["piege", "simple", "impossible"]) if (count(s, (x) => x.kind === k)) console.log(k, `alone ${count(s, (x) => x.kind === k && x.alone)}, with checks ${count(s, (x) => x.kind === k && x.checked)}, of ${count(s, (x) => x.kind === k)}`);
  const raw = lines<Raw>(`eval/raw/${f}.jsonl`);
  console.log("neurons per question", (raw.reduce((a, r) => a + r.neurons, 0) / raw.length).toFixed(1), "median ms", raw.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(raw.length / 2)]);
}

const main = all[name];
if (main && process.argv.includes("--write")) {
  const answerable = main.filter((x) => x.kind !== "impossible");
  const group = (id: string) => ({ id, n: count(main, (x) => x.kind === id), alone: count(main, (x) => x.kind === id && x.alone), checked: count(main, (x) => x.kind === id && x.checked) });
  const right = answerable.filter((x) => x.alone);
  const warned = all[`${name}-warned`]?.filter((x) => x.kind === "piege");
  const before = (all[first] ?? []).filter((x) => x.kind !== "impossible");
  const sum = (s: Score[]) => ({ n: s.length, alone: count(s, (x) => x.alone), checked: count(s, (x) => x.checked), unusable: count(s, (x) => /^(stopped|sql|unreadable)/.test(x.note)) });
  const [outside] = lines<{ question: string; reference: string }>("eval/outside.jsonl");
  const impossible = main.filter((x) => x.kind === "impossible");
  const raw = lines<Raw>(`eval/raw/${name}.jsonl`);
  writeFileSync("src/data/eval.json", JSON.stringify({
    model: MODEL,
    date: raw[0].date,
    questions: main.length,
    answerable: answerable.length,
    groups: [group("simple"), group("piege")],
    refused: { asked: impossible.length, right: count(impossible, (x) => x.alone), checked: count(impossible, (x) => x.checked) },
    wrongRefusals: count(answerable, (x) => x.refused),
    falseAlarms: { correct: right.length, changed: count(right, (x) => !x.checked), warned: count(right, (x) => x.warned) },
    unusable: count(answerable, (x) => /^(stopped|sql|unreadable)/.test(x.note)),
    // Right for nobody, not stopped by anything: the figure is on the page and it is wrong.
    misled: answerable.filter((x) => !x.checked && !x.stopped && !x.refused).map((x) => ({ id: x.id, question: questions.find((q) => q.id === x.id)!.question, shown: x.shown, right: Object.values(truth.get(x.id)![0])[0] })),
    withheld: { wrong: count(answerable, (x) => Boolean(x.withheld) && !x.alone), right: count(right, (x) => Boolean(x.withheld)) },
    // Asked with the first prompt, like the run it is compared with.
    warned: warned?.length ? { ...sum(warned), same: sum(before.filter((x) => x.kind === "piege")) } : null,
    before: sum(before),
    // The proof sheet: one number per question that has an answer, in the order of the file.
    sheet: answerable.map((x) => ({ id: x.id, question: questions.find((q) => q.id === x.id)!.question, wrong: !x.alone, seen: x.checked || x.stopped, proof: x.proof })),
    // Wrongly refused on the live page. Not one of the 40 questions, and not counted anywhere.
    outside: { question: outside.question, right: Object.values((await engine.run(outside.reference))[0])[0] },
  }, null, 2) + "\n");
  // The questions offered on the page keep the answer the model gave here.
  const byId = new Map([...raw, ...lines<Raw>(`eval/raw/${name}-en.jsonl`)].map((r) => [r.id, r]));
  const fr = ["prix-lyon", "ventes-marseille", "tues-departementale", "m2-villes", "age-pietons", "loyer"];
  const english = lines<{ id: string; question: string }>("eval/suggested-en.jsonl");
  const wanted = [
    ...fr.map((id) => ({ id, lang: "fr", question: questions.find((q) => q.id === id)!.question })),
    ...english.map((q) => ({ id: q.id, lang: "en", question: q.question })),
  ];
  // Only answers that match the reference are offered. The page says so.
  const stored = [];
  for (const q of wanted) {
    const r = byId.get(q.id);
    if (!r) continue;
    const draft = read(r.text);
    const reference = questions.find((x) => x.id === q.id.replace(/^en-/, ""))!;
    let proof: Proof | null = null;
    let good = !draft.possible && reference.kind === "impossible";
    if (draft.possible && reference.reference) {
      const report = await examine(engine, draft.sql, q.question, draft);
      proof = proofOf(report, draft);
      const rows = report.rows.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== "_n")));
      good = !report.withheld && sameResult(truth.get(reference.id)!, rows);
      if (!good) console.log("not offered:", q.id, "gives", JSON.stringify(rows.slice(0, 2)), "expected", JSON.stringify(truth.get(reference.id)!.slice(0, 2)));
    }
    if (good) stored.push({ question: q.question, lang: q.lang, model: MODEL, date: r.date, draft, proof });
  }
  writeFileSync("src/data/stored.json", JSON.stringify(stored, null, 2) + "\n");
  console.log("written", stored.length, "stored answers");
}
