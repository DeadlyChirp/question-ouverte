// Measures the traps on the published files: the plain query, the right one, and the gap. Usage: pnpm traps
import { readdirSync } from "node:fs";
import { DuckDBInstance } from "@duckdb/node-api";

const db = await DuckDBInstance.create(":memory:");
const c = await db.connect();
const dvf = readdirSync("public/data").filter((f) => f.startsWith("dvf-")).map((f) => `'public/data/${f}'`);
await c.run(`CREATE VIEW dvf AS SELECT * FROM read_parquet([${dvf}])`);
for (const t of ["caracteristiques", "lieux", "vehicules", "usagers"]) await c.run(`CREATE VIEW ${t} AS SELECT * FROM 'public/data/${t}.parquet'`);
const one = async (sql) => Number((await c.runAndReadAll(sql)).getRowsJS()[0][0]);

const paris = "ville = 'Paris' AND type_local = 'Appartement' AND year(date_mutation) = 2025";
const once = (where) => `(SELECT DISTINCT ON (id_mutation) * FROM dvf WHERE ${where})`;
const killed = "gravite = 'Tué'";
const cases = [
  ["Paris flats 2025, mean price: every line / one line per sale", `SELECT avg(valeur_fonciere) FROM dvf WHERE ${paris}`, `SELECT avg(valeur_fonciere) FROM ${once(paris)}`],
  ["Paris flats 2025, mean price: every line / sales of one home", `SELECT avg(valeur_fonciere) FROM dvf WHERE ${paris}`, `SELECT avg(valeur_fonciere) FROM ${once(`${paris} AND logements_vente = 1`)}`],
  ["Sales in Marseille 2025: lines / sales", "SELECT count(*) FROM dvf WHERE ville = 'Marseille' AND year(date_mutation) = 2025", "SELECT count(DISTINCT id_mutation) FROM dvf WHERE ville = 'Marseille' AND year(date_mutation) = 2025"],
  ["People killed 2025: joined to vehicles / counted once", `SELECT count(*) FROM usagers JOIN vehicules USING (num_acc) WHERE ${killed}`, `SELECT count(*) FROM usagers WHERE ${killed}`],
  ["People killed 2025: joined to roads / counted once", `SELECT count(*) FROM usagers JOIN lieux USING (num_acc) WHERE ${killed}`, `SELECT count(*) FROM usagers WHERE ${killed}`],
  ["Killed with a truck: joined / counted once", `SELECT count(*) FROM usagers JOIN vehicules v USING (num_acc) WHERE ${killed} AND v.categorie = 'Poids lourd'`, `SELECT count(*) FROM usagers WHERE ${killed} AND num_acc IN (SELECT num_acc FROM vehicules WHERE categorie = 'Poids lourd')`],
  ["Killed on a departmental road: joined / counted once", `SELECT count(*) FROM usagers JOIN lieux l USING (num_acc) WHERE ${killed} AND l.type_route = 'Route départementale'`, `SELECT count(*) FROM usagers WHERE ${killed} AND num_acc IN (SELECT num_acc FROM lieux WHERE type_route = 'Route départementale')`],
];
const out = [];
for (const [name, plain, right] of cases) {
  const [a, b] = [await one(plain), await one(right)];
  out.push({ trap: name, plain: Math.round(a), right: Math.round(b), ratio: (a / b).toFixed(2) });
}
console.table(out);
const odd = await one("SELECT count(*) FROM (SELECT id_mutation FROM dvf GROUP BY 1 HAVING count(DISTINCT valeur_fonciere) > 1)");
console.log("sales whose lines carry different prices:", odd);
if (odd !== 0) process.exit(1);
