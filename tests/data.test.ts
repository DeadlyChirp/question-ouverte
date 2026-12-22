import { beforeAll, describe, expect, it } from "vitest";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { PERIOD, TABLES } from "../src/core/contract/index.ts";
import { buildMarks, Ledger, LENGTH, medianOfSingles, progressAt, readSales } from "../src/core/field.ts";
import hero from "../src/data/hero.json" with { type: "json" };
import { openPublished, type NodeEngine } from "./engine.ts";

/** The published files themselves, with the engine of the page. */
let e: NodeEngine;
beforeAll(async () => {
  e = await openPublished();
});

describe("the reveal", () => {
  it("shows the numbers that DuckDB finds in the published file", async () => {
    const bytes = gunzipSync(readFileSync("public/data/hero.bin.gz"));
    const sales = readSales(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const ledger = new Ledger(sales, buildMarks(sales));
    const marks = [ledger.at(0, 0), ledger.at(1, 0), ledger.at(1, 1)];
    for (const [i, step] of hero.etapes.entries()) {
      const [live] = await e.run(step.sql);
      expect(Number(live.moyenne)).toBeCloseTo(step.moyenne, 4);
      expect(marks[i].mean).toBeCloseTo(step.moyenne, 3);
      expect([Number(live.n), marks[i].n]).toEqual([step.n, step.n]);
    }
    expect(hero.etapes.map((s) => Math.round(s.moyenne))).toEqual([3_088_277, 692_668, 571_581]);
    const [last] = await e.run(hero.etapes[2].sql);
    expect(medianOfSingles(sales)).toBeCloseTo(hero.etapes[2].mediane!, 4);
    expect(Number(last.mediane)).toBeCloseTo(hero.etapes[2].mediane!, 4);
  });
  it("falls from the first number to the last without going back up by a euro, frame by frame", () => {
    const bytes = gunzipSync(readFileSync("public/data/hero.bin.gz"));
    const sales = readSales(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const ledger = new Ledger(sales, buildMarks(sales));
    let last = Infinity;
    let rises = 0;
    for (let t = 0; t <= LENGTH; t += 1000 / 60) {
      const { merge, removal } = progressAt(t);
      const { mean } = ledger.at(merge, removal);
      if (mean - last >= 1) rises++;
      last = mean;
    }
    expect(rises).toBe(0);
  });
  it("adds up as displayed: rounded sum divided by lines gives the rounded average", () => {
    for (const s of hero.etapes) expect(Math.round(Math.round(s.somme) / s.n)).toBe(Math.round(s.moyenne));
  });
});

describe("sales of one single flat", () => {
  // Counted apart from this code, on the raw files: exactly one flat line and no house line in the whole sale.
  it.each([["Paris", 29_886, 571_581], ["Lyon", 6_743, 286_589], ["Bordeaux", 3_442, 238_089]])("%s", async (city, n, mean) => {
    const [r] = await e.run(`SELECT count(valeur_fonciere) AS n, avg(valeur_fonciere) AS m FROM (SELECT DISTINCT ON (id_mutation) * FROM dvf WHERE ville = '${city}' AND type_local = 'Appartement' AND year(date_mutation) = 2025 AND logements_vente = 1)`);
    expect([Number(r.n), Math.round(Number(r.m))]).toEqual([n, mean]);
  });
});

describe("the contract tells the truth about the files", () => {
  it("names every column, and no other", async () => {
    for (const t of TABLES) {
      const cols = (await e.run(`DESCRIBE SELECT * FROM ${t.name}`)).map((r) => [r.column_name, r.column_type]);
      expect(cols).toEqual(t.columns.map((c) => [c.name, c.type]));
    }
  });
  it("lists the values that exist", async () => {
    for (const t of TABLES)
      for (const c of t.columns.filter((x) => x.values)) {
        const found = (await e.run(`SELECT DISTINCT ${c.name} AS v FROM ${t.name} WHERE ${c.name} IS NOT NULL`)).map((r) => String(r.v));
        expect(found.filter((v) => !c.values!.includes(v))).toEqual([]);
      }
  });
  it("covers the period it says", async () => {
    const [d] = await e.run("SELECT min(date_mutation)::VARCHAR AS a, max(date_mutation)::VARCHAR AS b FROM dvf");
    expect([d.a, d.b]).toEqual([PERIOD.dvf.from, PERIOD.dvf.to]);
    const [x] = await e.run("SELECT min(date_accident)::VARCHAR AS a, max(date_accident)::VARCHAR AS b FROM caracteristiques");
    expect([x.a, x.b]).toEqual([PERIOD.accidents.from, PERIOD.accidents.to]);
  });
  it("covers the departments it says", async () => {
    const codes = async (table: string) => (await e.run(`SELECT DISTINCT code_departement AS d FROM ${table} ORDER BY 1`)).map((r) => String(r.d));
    const found = await codes("caracteristiques");
    const mainland = Array.from({ length: 95 }, (_, i) => String(i + 1).padStart(2, "0")).flatMap((d) => (d === "20" ? ["2A", "2B"] : [d]));
    expect([...mainland, "971", "972", "973", "974", "976"].filter((d) => !found.includes(d))).toEqual([]);
    const about = TABLES.find((t) => t.name === "caracteristiques")!.columns.find((c) => c.name === "code_departement")!.about;
    expect([about.fr, about.en].map((x) => Number(/(\d+) codes/.exec(x)?.[1]))).toEqual([found.length, found.length]);
    expect(await codes("dvf")).toHaveLength(12);
    // The other three tables hold the same accidents.
    for (const t of ["lieux", "vehicules", "usagers"]) {
      const [r] = await e.run(`SELECT count(DISTINCT code_departement) AS n FROM caracteristiques WHERE num_acc IN (SELECT num_acc FROM ${t})`);
      expect(Number(r.n)).toBe(found.length);
    }
  });
  it("counts the fatal accidents of the Nord as the raw files do", async () => {
    // Asked on the live page and wrongly refused; 72 was counted apart from this code, on the raw files.
    const [r] = await e.run("SELECT count(DISTINCT num_acc) AS n FROM usagers JOIN caracteristiques USING (num_acc) WHERE gravite = 'Tué' AND code_departement = '59'");
    expect(Number(r.n)).toBe(72);
  });
  it("repeats the price on every row of a sale, without exception", async () => {
    const [r] = await e.run("SELECT count(*) AS n FROM (SELECT id_mutation FROM dvf GROUP BY 1 HAVING count(DISTINCT valeur_fonciere) > 1)");
    expect(r.n).toBe(0);
  });
  it("has one row per accident, per vehicle and per person, and several per road", async () => {
    const [r] = await e.run(`SELECT (SELECT count(*) - count(DISTINCT num_acc) FROM caracteristiques) AS a, (SELECT count(*) - count(DISTINCT id_vehicule) FROM vehicules) AS v,
      (SELECT count(*) - count(DISTINCT id_usager) FROM usagers) AS u, (SELECT count(*) - count(DISTINCT num_acc) FROM lieux) AS l`);
    expect([r.a, r.v, r.u]).toEqual([0, 0, 0]);
    expect(Number(r.l)).toBeGreaterThan(0);
  });
});
