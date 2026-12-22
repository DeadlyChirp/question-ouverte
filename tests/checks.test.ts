import { beforeAll, describe, expect, it } from "vitest";
import { examine, type Report } from "../src/core/checks/index.ts";
import { entityAsked } from "../src/core/checks/repetition.ts";
import type { NodeEngine } from "./engine.ts";
import { fixture } from "./fixture.ts";

let e: NodeEngine;
beforeAll(async () => {
  e = await fixture();
}, 60_000);

const value = (r: Report, asked = false): number => Number(Object.values((asked ? r.askedRows : r.rows)[0])[0]);
const status = (r: Report, id: string) => r.verdicts.find((v) => v.id === id)?.status;

describe("the price of a flat", () => {
  const q = "Combien coûte un appartement à Paris en 2025 ?";
  const sql = "SELECT avg(valeur_fonciere) AS prix FROM dvf WHERE ville = 'Paris' AND type_local = 'Appartement' AND year(date_mutation) = 2025";
  it("shows the wrong value, then the mean of the sales of one flat", async () => {
    const r = await examine(e, sql, q);
    expect(value(r, true)).toBeCloseTo((100_000 + 300_000 + 4 * 4_000_000 + 1_000_000) / 7, 4);
    expect(value(r)).toBeCloseTo(200_000, 6);
    expect(status(r, "repetition")).toBe("repaired");
    expect(status(r, "partage")).toBe("repaired");
    expect(r.rows[0]._n).toBe(2);
  });
  it("gives the rows and the sales that prove it", async () => {
    const v = (await examine(e, sql, q)).verdicts.find((x) => x.id === "repetition")!;
    expect(v.facts).toMatchObject({ rows: 7, units: 4, entity: "vente" });
    expect(v.proof).toEqual([{ fois: "1", unites: 3, lignes: 3, maximum: 1 }, { fois: "2-9", unites: 1, lignes: 4, maximum: 4 }]);
  });
  it("leaves the same query untouched when it is already right", async () => {
    const good = `${sql} AND logements_vente = 1`;
    const r = await examine(e, good, q);
    expect(r.repaired).toBeNull();
    expect([status(r, "repetition"), status(r, "partage")]).toEqual(["ok", "ok"]);
  });
  it("sees through a query that removes the repetition and keeps the buildings", async () => {
    const r = await examine(e, "WITH v AS (SELECT id_mutation, max(valeur_fonciere) AS p FROM dvf WHERE type_local = 'Appartement' AND ville = 'Paris' GROUP BY id_mutation) SELECT avg(p) AS prix FROM v", q);
    expect([status(r, "repetition"), status(r, "partage")]).toEqual(["ok", "repaired"]);
    expect(value(r)).toBeCloseTo(200_000, 6);
  });
  it("repairs a price per square metre", async () => {
    const r = await examine(e, "SELECT avg(valeur_fonciere / surface_reelle_bati) AS prix_m2 FROM dvf WHERE type_local = 'Appartement' AND ville = 'Paris'", "Quel est le prix au m² à Paris ?");
    expect(value(r)).toBeCloseTo((5000 + 10_000) / 2, 6);
  });
  it("repairs each group on its own", async () => {
    const r = await examine(e, "SELECT ville, median(valeur_fonciere) AS prix FROM dvf GROUP BY ville ORDER BY prix DESC", "Prix médian d'un logement par ville");
    expect(r.rows.map((x) => [x.ville, x.prix])).toEqual([["Lyon", 500_000], ["Paris", 200_000]]);
  });
});

describe("the total of the sales", () => {
  it("counts each price once and keeps the buildings", async () => {
    const r = await examine(e, "SELECT sum(valeur_fonciere) AS total FROM dvf WHERE ville = 'Paris'", "Quel est le montant total des ventes à Paris ?");
    expect(value(r)).toBe(5_400_000);
    expect(status(r, "partage")).toBe("skip");
  });
  it("keeps the groups when a sale is in two of them", async () => {
    const r = await examine(e, "SELECT type_local, sum(valeur_fonciere) AS total FROM dvf WHERE type_local IS NOT NULL GROUP BY 1 ORDER BY 1", "Montant total des ventes par type de local");
    expect(r.rows.map((x) => [x.type_local, x.total])).toEqual([["Appartement", 5_400_000], ["Dépendance", 100_000], ["Maison", 1_500_000]]);
  });
});

describe("counting", () => {
  it("counts sales, not rows, when the question asks for sales", async () => {
    const r = await examine(e, "SELECT count(*) AS n FROM dvf WHERE ville = 'Paris'", "Combien de ventes à Paris ?");
    expect([value(r, true), value(r)]).toEqual([9, 4]);
  });
  it("counts rows when the question asks for flats", async () => {
    const r = await examine(e, "SELECT count(*) AS n FROM dvf WHERE ville = 'Paris' AND type_local = 'Appartement'", "Combien d'appartements vendus à Paris ?");
    expect(r.repaired).toBeNull();
    expect(value(r)).toBe(7);
  });
  it("counts a person once, however many vehicles the accident has", async () => {
    const r = await examine(e, "SELECT count(*) AS n FROM usagers u JOIN vehicules v ON u.num_acc = v.num_acc WHERE u.gravite = 'Tué' AND v.categorie = 'Moto ou scooter'", "Combien de personnes tuées dans un accident avec une moto ?");
    expect([value(r, true), value(r)]).toEqual([4, 2]);
  });
  it("repairs a conditional sum", async () => {
    const r = await examine(e, "SELECT sum(CASE WHEN u.gravite = 'Tué' THEN 1 ELSE 0 END) AS tues FROM usagers u JOIN lieux l ON u.num_acc = l.num_acc", "Combien de tués sur les routes ?");
    expect([value(r, true), value(r)]).toEqual([5, 3]);
  });
  it("repairs both sides of a percentage", async () => {
    const r = await examine(e, "SELECT 100.0 * count(*) FILTER (WHERE u.gravite = 'Tué') / count(*) AS part FROM usagers u JOIN lieux l USING (num_acc)", "Quelle part des usagers est tuée ?");
    expect(value(r)).toBeCloseTo(50, 6);
  });
  it("averages an age over people, not over the rows of a join", async () => {
    const r = await examine(e, "SELECT avg(u.age) AS age FROM usagers u JOIN lieux l ON u.num_acc = l.num_acc WHERE u.gravite = 'Tué'", "Quel est l'âge moyen des personnes tuées ?");
    expect([value(r, true), value(r)]).toEqual([(70 + 20 + 20 + 30 + 30) / 5, 40]);
  });
  it("says so when the query cannot count what is asked", async () => {
    const r = await examine(e, "SELECT count(*) AS n FROM caracteristiques", "Combien de personnes tuées ?");
    expect(r.verdicts[0]).toMatchObject({ status: "warn", facts: { cause: "unit" } });
  });
});

describe("the other checks", () => {
  it("reports missing prices, per sale once the repetition is gone", async () => {
    const r = await examine(e, "SELECT avg(valeur_fonciere) AS p FROM dvf WHERE ville = 'Lyon'", "Montant moyen d'une vente à Lyon");
    expect(r.verdicts.find((v) => v.id === "perdues")).toMatchObject({ status: "warn", facts: { rows: 2, lost: 1 } });
  });
  it("rejects a figure picked at random among several", async () => {
    const r = await examine(e, "SELECT count(*) AS n FROM usagers WHERE role = 'Piéton' UNION ALL SELECT count(*) AS n FROM usagers LIMIT 1", "combien de personnes ?");
    expect(r.verdicts.find((v) => v.id === "structure")).toMatchObject({ status: "fail", facts: { found: 2, kept: 1 } });
  });
  it("accepts a LIMIT that cuts nothing or that follows an ORDER BY", async () => {
    for (const sql of ["SELECT count(*) AS n FROM usagers LIMIT 10", "SELECT gravite, count(*) AS n FROM usagers GROUP BY 1 ORDER BY 2 DESC LIMIT 1"])
      expect((await examine(e, sql, "combien de personnes ?")).verdicts.find((v) => v.id === "structure")!.status).toBe("skip");
  });
  it("warns about small groups", async () => {
    expect(status(await examine(e, "SELECT count(*) AS n FROM caracteristiques", "Combien d'accidents ?"), "taille")).toBe("warn");
  });
  it("refuses a year the files do not cover", async () => {
    expect(status(await examine(e, "SELECT count(DISTINCT id_mutation) AS n FROM dvf", "Combien de ventes en 2019 ?"), "periode")).toBe("fail");
  });
  it("notices an average far from the median", async () => {
    const r = await examine(e, "SELECT avg(valeur_fonciere) AS p FROM dvf WHERE ville = 'Paris'", "Montant moyen d'une vente à Paris");
    expect(status(r, "extremes")).toBe("warn");
  });
  it("notices an implausible average", async () => {
    const r = await examine(e, "SELECT avg(valeur_fonciere) AS p FROM dvf WHERE id_mutation = 3", "Montant moyen d'une vente");
    expect(status(r, "grandeur")).toBe("fail");
  });
});

describe("what the question asks to count", () => {
  it.each([
    ["Combien de ventes d'appartements à Lyon ?", "vente"],
    ["Combien d'appartements ont été vendus ?", "logement"],
    ["Combien de personnes sont mortes dans un accident de vélo ?", "usager"],
    ["Dans quel département y a-t-il le plus d'accidents ?", "accident"],
    ["How many people were killed?", "usager"],
  ])("%s", (q, id) => expect(entityAsked(q)?.id).toBe(id));
});
