// Builds the Parquet files, the marks of the reveal and the manifest from data/raw. Usage: node scripts/build-data.mjs
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { DuckDBInstance } from "@duckdb/node-api";
import { BAAC, DEPARTEMENTS, DEP_NAMES, YEARS, dvfUrl, rawBaac, rawDvf } from "./sources.mjs";
import { STEPS } from "./hero-sql.mjs";

const OUT = "public/data";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const db = await DuckDBInstance.create(":memory:", { memory_limit: "3GB", threads: "4" });
const c = await db.connect();
const rows = async (sql) => (await c.runAndReadAll(sql)).getRowObjectsJS();
const PARQUET = "(FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 19, PARQUET_VERSION v2, ROW_GROUP_SIZE 400000)";

// Real estate sales. Only the nature « Vente » is kept. No address, no parcel, no coordinates, no original id.
await c.run(`CREATE TABLE raw AS SELECT * FROM read_csv('data/raw/dvf_*_*.csv.gz', all_varchar = true, header = true, delim = ',', quote = '"', escape = '"')`);
const natures = await rows(`SELECT nature_mutation AS nature, count(*)::INT AS lignes FROM raw GROUP BY 1 ORDER BY 2 DESC`);
await c.run(`CREATE TABLE numero AS
  SELECT m, (row_number() OVER (ORDER BY dep, d, md5(m)))::INT AS id_mutation
  FROM (SELECT id_mutation AS m, any_value(code_departement) AS dep, min(date_mutation) AS d FROM raw WHERE nature_mutation = 'Vente' GROUP BY 1)`);
// How many homes a sale holds. A house whose land is of two kinds is on two identical lines: identical lines are divided by the
// kinds of land of their parcel. Lines that differ (surface, rooms, type or lot) are different homes and are never merged.
// The parcel and the lots are needed for that and are not published, so the count is made here.
await c.run(`CREATE TABLE logements AS
  WITH p AS (
    SELECT id_mutation, id_parcelle,
      count(DISTINCT (coalesce(nature_culture, ''), coalesce(nature_culture_speciale, ''), coalesce(surface_terrain, ''))) AS natures
    FROM raw WHERE nature_mutation = 'Vente' GROUP BY ALL),
  h AS (
    SELECT id_mutation, id_parcelle, count(*) AS lignes
    FROM raw WHERE nature_mutation = 'Vente' AND type_local IN ('Appartement', 'Maison')
    GROUP BY id_mutation, id_parcelle, type_local, surface_reelle_bati, nombre_pieces_principales, adresse_numero, adresse_suffixe,
      lot1_numero, lot2_numero, lot3_numero, lot4_numero, lot5_numero),
  n AS (SELECT id_mutation, sum(ceil(h.lignes / p.natures))::INT AS n FROM h JOIN p USING (id_mutation, id_parcelle) GROUP BY 1)
  SELECT DISTINCT r.id_mutation AS m, coalesce(n.n, 0) AS n FROM raw r LEFT JOIN n USING (id_mutation) WHERE r.nature_mutation = 'Vente'`);
await c.run(`CREATE TABLE dvf AS SELECT
    n.id_mutation,
    r.date_mutation::DATE AS date_mutation,
    r.valeur_fonciere::DOUBLE AS valeur_fonciere,
    r.type_local,
    r.surface_reelle_bati::INT AS surface_reelle_bati,
    r.nombre_pieces_principales::INT AS nombre_pieces_principales,
    r.surface_terrain::INT AS surface_terrain,
    r.nom_commune,
    regexp_replace(r.nom_commune, ' [0-9]+e(r)? Arrondissement$', '') AS ville,
    r.code_postal,
    r.code_departement,
    l.n AS logements_vente
  FROM raw r JOIN numero n ON r.id_mutation = n.m JOIN logements l ON r.id_mutation = l.m
  WHERE r.nature_mutation = 'Vente'`);

const files = [];
const save = async (name, select, table) => {
  const path = `${OUT}/${name}.parquet`;
  await c.run(`COPY (${select}) TO '${path}' ${PARQUET}`);
  const [{ n }] = await rows(`SELECT count(*)::INT AS n FROM read_parquet('${path}')`);
  files.push({ table, file: `${name}.parquet`, rows: n, bytes: statSync(path).size });
};
for (const dep of DEPARTEMENTS)
  await save(`dvf-${dep}`, `SELECT * FROM dvf WHERE code_departement = '${dep}' ORDER BY id_mutation, type_local, surface_reelle_bati`, "dvf");

// Road accidents: the codes of the official files are replaced by their official labels.
for (const name of Object.keys(BAAC.files))
  await c.run(`CREATE TABLE b_${name} AS SELECT * FROM read_csv('${rawBaac(name)}', delim = ';', header = true, all_varchar = true)`);
const label = (col, map, other = "NULL") => `CASE trim(${col}) ${Object.entries(map).map(([k, v]) => `WHEN '${k}' THEN '${v.replaceAll("'", "''")}'`).join(" ")} ELSE ${other} END`;
const id = (col) => `replace(replace(${col}, ' ', ''), chr(160), '')::INT`;
const acc = (col) => `(${col}::BIGINT - 202500000000)::INT`;
await save("caracteristiques", `SELECT ${acc("Num_Acc")} AS num_acc, make_date(an::INT, mois::INT, jour::INT) AS date_accident, split_part(hrmn, ':', 1)::INT AS heure, dep AS code_departement,
  trim(agg) = '2' AS en_agglomeration,
  ${label("lum", { 1: "Plein jour", 2: "Crépuscule ou aube", 3: "Nuit sans éclairage public", 4: "Nuit avec éclairage public non allumé", 5: "Nuit avec éclairage public allumé" })} AS lumiere,
  ${label("atm", { 1: "Normale", 2: "Pluie légère", 3: "Pluie forte", 4: "Neige ou grêle", 5: "Brouillard ou fumée", 6: "Vent fort ou tempête", 7: "Temps éblouissant", 8: "Temps couvert", 9: "Autre" })} AS meteo
  FROM b_caract ORDER BY 1`, "caracteristiques");
await save("lieux", `SELECT ${acc("Num_Acc")} AS num_acc,
  ${label("catr", { 1: "Autoroute", 2: "Route nationale", 3: "Route départementale", 4: "Voie communale", 5: "Hors réseau public", 6: "Parc de stationnement", 7: "Route de métropole urbaine", 9: "Autre" })} AS type_route,
  nullif(vma::INT, -1) AS vitesse_max
  FROM b_lieux ORDER BY 1`, "lieux");
await save("vehicules", `SELECT ${id("id_vehicule")} AS id_vehicule, ${acc("Num_Acc")} AS num_acc,
  CASE WHEN catv IN ('1', '80') THEN 'Vélo' WHEN catv IN ('50', '60') THEN 'Trottinette ou engin personnel' WHEN catv IN ('2', '30') THEN 'Cyclomoteur'
    WHEN catv IN ('31', '32', '33', '34', '41', '42', '43') THEN 'Moto ou scooter' WHEN catv = '7' THEN 'Voiture' WHEN catv = '10' THEN 'Utilitaire'
    WHEN catv IN ('13', '14', '15', '16', '17') THEN 'Poids lourd' WHEN catv IN ('37', '38') THEN 'Bus ou autocar' ELSE 'Autre' END AS categorie
  FROM b_vehicules ORDER BY 2, 1`, "vehicules");
await save("usagers", `SELECT ${id("id_usager")} AS id_usager, ${acc("Num_Acc")} AS num_acc, ${id("id_vehicule")} AS id_vehicule,
  ${label("catu", { 1: "Conducteur", 2: "Passager", 3: "Piéton" })} AS role,
  ${label("grav", { 1: "Indemne", 2: "Tué", 3: "Blessé hospitalisé", 4: "Blessé léger" })} AS gravite,
  ${label("sexe", { 1: "Homme", 2: "Femme" })} AS sexe,
  CASE WHEN an_nais::INT BETWEEN 1900 AND 2025 THEN 2025 - an_nais::INT END AS age
  FROM b_usagers ORDER BY 2, 1`, "usagers");

// The reveal: every sale of 2025 in Paris with at least one flat, and how many lines it takes in the file.
const steps = [];
for (const s of STEPS) {
  const [r] = await rows(s.sql);
  steps.push({ id: s.id, sql: s.sql, moyenne: r.moyenne, n: Number(r.n), somme: r.somme, ...(r.mediane === undefined ? {} : { mediane: r.mediane }) });
}
const sales = await rows(`SELECT id_mutation, any_value(valeur_fonciere) AS prix, (count(*) FILTER (WHERE type_local = 'Appartement'))::INT AS lignes, any_value(logements_vente) <> 1 AS bloc
  FROM dvf WHERE ville = 'Paris' AND year(date_mutation) = 2025 AND valeur_fonciere IS NOT NULL
  GROUP BY 1 HAVING lignes > 0 ORDER BY prix * lignes DESC, id_mutation`);
// Layout of hero.bin: n (uint32, uint32 zero), n prices (float64), n line counts (uint16), n flags (uint8), 1 when the sale is not the sale of one home.
const n = sales.length;
const buf = new ArrayBuffer(8 + n * 11);
new Uint32Array(buf, 0, 2).set([n, 0]);
new Float64Array(buf, 8, n).set(sales.map((s) => s.prix));
new Uint16Array(buf, 8 + n * 8, n).set(sales.map((s) => s.lignes));
new Uint8Array(buf, 8 + n * 10, n).set(sales.map((s) => (s.bloc ? 1 : 0)));
writeFileSync(`${OUT}/hero.bin.gz`, gzipSync(Buffer.from(buf), { level: 9 }));
const top = sales.reduce((a, s) => (s.lignes > a.lignes ? s : a));
const built = new Date().toISOString().slice(0, 10);
writeFileSync("src/data/hero.json", JSON.stringify({ calculeLe: built, requete: STEPS[0].sql.replace(/^SELECT .*$/m, "SELECT avg(valeur_fonciere)"), etapes: steps, exemple: { prix: top.prix, lignes: top.lignes } }, null, 2) + "\n");

const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const [span] = await rows(`SELECT min(date_mutation)::VARCHAR AS du, max(date_mutation)::VARCHAR AS au, count(DISTINCT id_mutation)::INT AS ventes, count(*)::INT AS lignes FROM dvf`);
const manifest = {
  construitLe: built,
  licence: "Licence Ouverte 2.0",
  dvf: {
    titre: "Demandes de valeurs foncières géolocalisées (Etalab, d'après la DGFiP)",
    page: "https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees",
    ...span,
    natures,
    departements: DEPARTEMENTS.map((d) => ({ code: d, nom: DEP_NAMES[d] })),
    sources: YEARS.flatMap((y) => DEPARTEMENTS.map((d) => ({ url: dvfUrl(y, d), sha256: sha(rawDvf(y, d)) }))),
  },
  accidents: {
    titre: "Bases de données annuelles des accidents corporels de la circulation routière (ministère de l'Intérieur, ONISR)",
    page: BAAC.page,
    annee: BAAC.year,
    sources: Object.entries(BAAC.files).map(([k, url]) => ({ url, sha256: sha(rawBaac(k)) })),
  },
  fichiers: files,
  octets: files.reduce((a, f) => a + f.bytes, 0),
};
writeFileSync("src/data/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
console.table(files);
console.log("total MB", (manifest.octets / 1e6).toFixed(2), "hero.bin.gz", statSync(`${OUT}/hero.bin.gz`).size, span, natures);
console.log(steps.map((s) => [s.id, s.moyenne, s.n]), top);
