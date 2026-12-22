import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { examine } from "../src/core/checks/index.ts";
import { sameResult } from "../src/core/compare.ts";
import { read } from "../src/core/model.ts";
import { openPublished, type NodeEngine } from "./engine.ts";

/** The queries the model really wrote (eval/raw), on the published files. No model is called. */
const lines = <T>(path: string): T[] => readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
const questions = lines<{ id: string; kind: string; question: string; reference: string | null }>("eval/questions.jsonl");
const answers = new Map(lines<{ id: string; text: string }>("eval/raw/gemma-4-26b-a4b-it.jsonl").map((r) => [r.id, r.text]));
const results = JSON.parse(readFileSync("src/data/eval.json", "utf8")) as { groups: { id: string; checked: number; alone: number }[] };

let e: NodeEngine;
beforeAll(async () => {
  e = await openPublished();
});
const of = (id: string) => ({ ...questions.find((q) => q.id === id)!, sql: read(answers.get(id)!).sql });
const bare = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "_n")));

describe("the repair, on the queries of the model", () => {
  const repaired = ["prix-lyon", "m2-toulouse", "ventes-marseille", "total-paris", "ventes-maison-44", "moyenne-creuse", "compare-villes", "mois-nantes", "studio-paris", "top-gironde", "m2-villes", "tues-poids-lourd", "tues-departementale", "tues-par-route", "accidents-mortels", "age-communale"];
  it.each(repaired)("gives the result of the reference: %s", async (id) => {
    const q = of(id);
    const reference = await e.run(q.reference!);
    const r = await examine(e, q.sql, q.question);
    expect(r.repaired).not.toBeNull();
    expect(sameResult(reference, r.askedRows)).toBe(false);
    expect(sameResult(reference, bare(r.rows))).toBe(true);
  });
  it("leaves the right queries alone", async () => {
    for (const q of questions.filter((x) => x.kind === "simple")) {
      const r = await examine(e, read(answers.get(q.id)!).sql, q.question);
      expect([q.id, r.repaired]).toEqual([q.id, null]);
    }
  });
  it("the numbers on the page are the ones of these answers", () => {
    expect(results.groups.find((g) => g.id === "piege")).toMatchObject({ alone: 1, checked: repaired.length + 1 });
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
