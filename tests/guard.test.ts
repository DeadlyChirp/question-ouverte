import { beforeAll, describe, expect, it } from "vitest";
import { guard } from "../src/core/sql/guard.ts";
import type { NodeEngine } from "./engine.ts";
import { fixture } from "./fixture.ts";

let e: NodeEngine;
beforeAll(async () => {
  e = await fixture();
}, 60_000);

describe("the guard refuses", () => {
  it.each([
    ["DROP TABLE dvf", "syntax"],
    ["SELECT count(*) FROM dvf; SELECT count(*) FROM lieux", "syntax"],
    ["CREATE TABLE x AS SELECT count(*) FROM dvf", "syntax"],
    ["COPY dvf TO 'x.csv'", "syntax"],
    ["SELECT count(* FROM dvf", "syntax"],
    ["SELECT count(*) FROM clients", "table"],
    ["SELECT count(*) FROM information_schema.tables", "table"],
    ["SELECT count(*) FROM read_csv('https://example.org/x.csv')", "function"],
    ["SELECT count(*) FROM 'https://example.org/x.parquet'", "table"],
    ["SELECT count(*) FROM read_text('/etc/passwd')", "function"],
    ["SELECT count(*) FROM dvf WHERE ville IN (SELECT content FROM read_text('x'))", "function"],
    ["SELECT getenv('HOME'), count(*) FROM dvf", "function"],
    ["SELECT count(prix) FROM dvf", "column"],
    ["SELECT count(*) FROM usagers u WHERE EXISTS (SELECT 1 FROM caracteristiques c WHERE c.num_acc = u.prix)", "column"],
    ["SELECT ville, valeur_fonciere FROM dvf LIMIT 10", "listing"],
    ["SELECT id_mutation, max(valeur_fonciere) FROM dvf GROUP BY id_mutation", "listing"],
    ["SELECT * FROM dvf", "listing"],
  ])("%s", async (sql, why) => {
    await expect(guard(e, sql)).rejects.toMatchObject({ why });
  });
});

describe("the guard accepts", () => {
  it.each([
    "SELECT count(u.id_usager) FROM usagers u WHERE EXISTS (SELECT 1 FROM caracteristiques c WHERE c.num_acc = u.num_acc AND c.heure > 20)",
    "SELECT avg(valeur_fonciere) FROM dvf WHERE ville = 'Paris';",
    "WITH v AS (SELECT id_mutation, max(valeur_fonciere) AS p FROM dvf GROUP BY 1) SELECT round(median(p)) FROM v",
    "SELECT ville, count(DISTINCT id_mutation) AS n FROM dvf GROUP BY ville ORDER BY n DESC LIMIT 5",
    "SELECT v.categorie, count(DISTINCT u.id_usager) AS n FROM usagers u JOIN vehicules v ON u.id_vehicule = v.id_vehicule WHERE u.gravite = 'Tué' GROUP BY 1 ORDER BY 2 DESC",
    "SELECT dayname(date_accident) AS jour, count(*) FROM caracteristiques GROUP BY ALL",
    "SELECT ville, p FROM (SELECT ville, median(valeur_fonciere) AS p FROM dvf GROUP BY ville) ORDER BY p DESC",
  ])("%s", async (sql) => {
    await expect(guard(e, sql)).resolves.toBeTruthy();
  });
});
