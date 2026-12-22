/**
 * Sends the evaluation questions to a model and stores the raw answers, so that every figure can be computed again without calling it.
 * Needs `npx wrangler dev --config scripts/lab/wrangler.jsonc --port 5184` in another terminal.
 * Usage: node scripts/ask-model.ts <model> [--ids a,b,c | --kind piege] [--warned] [--file eval/questions.jsonl]
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { messages, modelInput, neurons, outputOf, type Model } from "../src/core/model.ts";

const HARD_STOP = 1900;
const args = process.argv.slice(2);
const model = args[0] as Model;
const option = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const warned = args.includes("--warned");
const file = option("--file") ?? "eval/questions.jsonl";
const ids = option("--ids")?.split(",");
const kind = option("--kind");
const english = file.includes("-en");
const out = `eval/raw/${model.split("/").pop()}${warned ? "-warned" : ""}${english ? "-en" : ""}.jsonl`;
const spentFile = "eval/raw/spent.json";

const lines = (path: string): Record<string, unknown>[] => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : []);
const done = new Set(lines(out).map((l) => l.id));
let spent: { total: number; calls: number } = existsSync(spentFile) ? JSON.parse(readFileSync(spentFile, "utf8")) : { total: 0, calls: 0 };

for (const q of lines(file)) {
  if (done.has(q.id) || (ids && !ids.includes(String(q.id))) || (kind && q.kind !== kind)) continue;
  if (spent.total > HARD_STOP) throw new Error(`stopped: ${spent.total.toFixed(0)} neurons spent`);
  const input = modelInput(model, messages(String(q.question), { warned, english }));
  const at = Date.now();
  const res = await fetch("http://localhost:5184/lab", { method: "POST", body: JSON.stringify({ model, input }) });
  const raw = (await res.json()) as Record<string, unknown>;
  if (raw.failed) {
    console.error(q.id, raw.failed);
    if (/allocation|neurons|4006/i.test(String(raw.failed))) process.exit(3);
    continue;
  }
  const o = outputOf(raw);
  const cost = neurons(model, o.input, o.output);
  spent = { total: spent.total + cost, calls: spent.calls + 1 };
  writeFileSync(spentFile, JSON.stringify(spent) + "\n");
  appendFileSync(out, JSON.stringify({ id: q.id, model, date: new Date().toISOString().slice(0, 10), ms: Date.now() - at, input: o.input, output: o.output, neurons: +cost.toFixed(2), text: o.text }) + "\n");
  console.log(q.id, o.input, o.output, cost.toFixed(1), "total", spent.total.toFixed(0), o.text.replace(/\s+/g, " ").slice(0, 150));
}
