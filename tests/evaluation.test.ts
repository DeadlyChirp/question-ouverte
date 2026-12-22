import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { examine } from "../src/core/checks/index.ts";
import { sameResult } from "../src/core/compare.ts";
import { read } from "../src/core/model.ts";
import { openPublished, type NodeEngine } from "./engine.ts";

/** The queries the model really wrote (eval/raw), on the published files. No model is called. */
const lines = <T>(path: string): T[] => readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
const questions = lines<{ id: string; kind: string; question: string; reference: string | null }>("eval/questions.jsonl");
const load = (file: string) => new Map(lines<{ id: string; text: string }>(`eval/raw/${file}.jsonl`).map((r) => [r.id, r.text]));
const answers = load("gemma-4-26b-a4b-it");
/** The answers given with the first prompt, kept as history. */
const first = load("gemma-4-26b-a4b-it-prompt-1");
interface Count { id?: string; n: number; checked: number; alone: number }
const results = JSON.parse(readFileSync("src/data/eval.json", "utf8")) as { groups: Count[]; before: Count; outside: { question: string; right: number } };

let e: NodeEngine;
beforeAll(async () => {
  e = await openPublished();
});
const of = (id: string, from = answers) => ({ ...questions.find((q) => q.id === id)!, sql: read(from.get(id)!).sql });
const bare = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "_n")));

describe("the repair, on the queries of the model", () => {
  const repaired = ["prix-lyon", "maison-35", "m2-toulouse", "ventes-marseille", "total-paris", "ventes-maison-44", "moyenne-creuse", "compare-villes", "mois-nantes", "studio-paris", "top-gironde", "m2-villes", "tues-departementale", "tues-par-route", "accidents-mortels", "age-communale"];
  // A question without a known trap: the model counted people instead of accidents.
  const simple = "accidents";
  it.each([...[...repaired, simple].map((id) => [id, "", answers] as const), ["tues-poids-lourd", ", first prompt", first] as const])("gives the result of the reference: %s%s", async (id, _, from) => {
    const q = of(id, from);
    const reference = await e.run(q.reference!);
    const r = await examine(e, q.sql, q.question);
    expect(r.repaired).not.toBeNull();
    expect(sameResult(reference, r.askedRows)).toBe(false);
    expect(sameResult(reference, bare(r.rows))).toBe(true);
  });
  it("leaves the right queries alone", async () => {
    for (const from of [answers, first])
      for (const q of questions.filter((x) => x.kind === "simple" && !(from === answers && x.id === simple))) {
        const r = await examine(e, read(from.get(q.id)!).sql, q.question);
        expect([q.id, r.repaired]).toEqual([q.id, null]);
      }
  });
  it("the numbers on the page are the ones of these answers", () => {
    const all = questions.filter((q) => q.kind === "simple").length;
    expect(results.groups.find((g) => g.id === "piege")).toMatchObject({ alone: 1, checked: repaired.length + 1 });
    expect(results.groups.find((g) => g.id === "simple")).toMatchObject({ alone: all - 1, checked: all });
    expect(results.before).toMatchObject({ n: 34, alone: 15, checked: 31 });
  });
});

describe("the numbers of the model alone, as printed on the page", () => {
  type Proof = { row: Record<string, unknown>; unit: string; refused: boolean } | null;
  const { sheet } = JSON.parse(readFileSync("src/data/eval.json", "utf8")) as { sheet: { id: string; wrong: boolean; seen: boolean; proof: Proof }[] };
  const again = async (sql: string, question: string, d: { unite: string }): Promise<Proof> => {
    const r = await examine(e, sql, question, d);
    return { row: bare([r.askedRows[0]])[0], unit: d.unite, refused: r.repaired !== null || r.withheld !== null };
  };
  const near = (p: Proof) => p && { ...p, row: Object.fromEntries(Object.entries(p.row).map(([k, v]) => [k, typeof v === "number" ? Number(v.toPrecision(10)) : v])) };
  it("the sheet is what the engine gives now", async () => {
    for (const x of sheet.filter((x) => x.proof)) {
      const d = read(answers.get(x.id)!);
      expect([x.id, near(await again(d.sql, of(x.id).question, d))]).toEqual([x.id, near(x.proof)]);
    }
  });
  it("so are the numbers of the list of questions", async () => {
    const stored = JSON.parse(readFileSync("src/data/stored.json", "utf8")) as { question: string; draft: { possible: boolean; sql: string; unite: string }; proof: Proof }[];
    for (const s of stored) expect([s.question, near(s.proof)]).toEqual([s.question, s.draft.possible ? near(await again(s.draft.sql, s.question, s.draft)) : null]);
  });
  it("the sheet adds up to the table", () => {
    const refused = sheet.filter((x) => x.proof?.refused).length;
    const unseen = sheet.filter((x) => x.wrong && !x.seen).length;
    const errors = sheet.filter((x) => !x.proof).length;
    expect({ all: sheet.length, right: sheet.filter((x) => !x.wrong).length, refused, unseen, errors }).toEqual({ all: 34, right: 14, refused: 17, unseen: 2, errors: 1 });
    // A refused number was always wrong here: the red never marks a right one
    expect(sheet.filter((x) => x.proof?.refused && !x.wrong)).toEqual([]);
  });
});

describe("the question wrongly refused on the live page", () => {
  it("is answered with the query that the model writes now, and stays out of the 40", async () => {
    const sql = "SELECT COUNT(*) AS nb_accidents FROM caracteristiques WHERE code_departement = '59' AND date_accident BETWEEN '2025-01-01' AND '2025-12-31' AND num_acc IN (SELECT num_acc FROM usagers WHERE gravite = 'Tué')";
    const r = await examine(e, sql, results.outside.question, { unite: "accidents" });
    expect([r.withheld, r.repaired, Number(r.rows[0].nb_accidents), results.outside.right]).toEqual([null, null, 72, 72]);
    expect(questions).toHaveLength(40);
    expect(questions.map((q) => q.question)).not.toContain(results.outside.question);
  });
});

describe("the false answer seen on the live page", () => {
  // The answer shown was « Labarde, 4 438 617 €/m² », 16 sales. Its query was not kept: this one gives the same city, figure and count.
  const sql = "SELECT ville, avg(valeur_fonciere) AS prix_moyen FROM dvf GROUP BY ville ORDER BY prix_moyen DESC LIMIT 1";
  it("is withheld, and the cause comes first", async () => {
    const r = await examine(e, sql, "Quelle est la ville la plus chère ?", { unite: "€/m²", phrase: "La ville la plus chère est {ville}.", hypothese: "On compare le prix moyen au mètre carré." });
    expect({ ville: r.rows[0].ville, prix: Math.round(Number(r.rows[0].prix_moyen)), ventes: r.rows[0]._n }).toEqual({ ville: "Labarde", prix: 4_438_617, ventes: 16 });
    expect(r.withheld).toMatchObject({ id: "unite", status: "fail", facts: { cause: "absent" } });
    expect(r.verdicts[0].id).toBe("unite");
  });
  it("never counts more sales than the file holds", async () => {
    const r = await examine(e, sql, "Quelle est la ville la plus chère ?");
    const [all] = await e.run("SELECT count(DISTINCT id_mutation) AS n FROM dvf");
    const f = r.verdicts.find((v) => v.id === "repetition")!.facts;
    expect(Number(f.units)).toBeLessThanOrEqual(Number(all.n));
    expect(Number(f.shared)).toBeGreaterThan(0);
  });
});

describe("numbers that a reader can add up", () => {
  it.each(["prix-lyon", "m2-toulouse", "m2-villes", "studio-paris"])("%s", async (id) => {
    const q = of(id);
    const r = await examine(e, q.sql, q.question);
    const f = Object.fromEntries(r.verdicts.map((v) => [v.id, v.facts])) as Record<string, Record<string, number>>;
    const proof = r.verdicts.find((v) => v.id === "repetition")!.proof!;
    const sum = (k: string): number => proof.reduce((a, x) => a + Number(x[k]), 0);
    expect([sum("lignes"), sum("unites")]).toEqual([f.repetition.rows, f.repetition.units]);
    expect(f.partage.sales).toBe(f.repetition.units);
    const kept = f.partage.sales - f.partage.blocks;
    expect(f.perdues.rows - f.perdues.lost).toBe(kept);
    expect(r.rows.reduce((a, x) => a + Number(x._n), 0)).toBe(kept);
  });
});
