// Writes eval/questions.jsonl. Kept as code so that each reference query can be read and reviewed.
// kind: simple (no trap), piege (meets a trap of the contract), impossible (the two sets cannot answer).
import { writeFileSync } from "node:fs";

const ONE = "logements_vente = 1";
const flat = (where, select) => `SELECT ${select} FROM (SELECT DISTINCT ON (id_mutation) * FROM dvf WHERE ${where} AND ${ONE})`;
const list = [
  ["prix-lyon", "piege", "Quel est le prix moyen d'un appartement à Lyon en 2025 ?", flat("ville = 'Lyon' AND type_local = 'Appartement' AND year(date_mutation) = 2025", "avg(valeur_fonciere)")],
  ["median-marseille", "piege", "Quel est le prix médian d'un appartement à Marseille en 2025 ?", flat("ville = 'Marseille' AND type_local = 'Appartement' AND year(date_mutation) = 2025", "median(valeur_fonciere)")],
  ["maison-35", "piege", "Quel est le prix médian d'une maison en Ille-et-Vilaine en 2025 ?", flat("code_departement = '35' AND type_local = 'Maison' AND year(date_mutation) = 2025", "median(valeur_fonciere)")],
  ["m2-toulouse", "piege", "Quel est le prix médian au m² d'un appartement à Toulouse en 2025 ?", flat("ville = 'Toulouse' AND type_local = 'Appartement' AND year(date_mutation) = 2025", "median(valeur_fonciere / surface_reelle_bati)")],
  ["ventes-marseille", "piege", "Combien de ventes immobilières à Marseille en 2025 ?", "SELECT count(DISTINCT id_mutation) FROM dvf WHERE ville = 'Marseille' AND year(date_mutation) = 2025"],
  ["total-paris", "piege", "Quel est le montant total des ventes immobilières à Paris en 2025 ?", "SELECT sum(p) FROM (SELECT id_mutation, max(valeur_fonciere) AS p FROM dvf WHERE ville = 'Paris' AND year(date_mutation) = 2025 GROUP BY 1)"],
  ["ventes-maison-44", "piege", "Combien de ventes comprennent une maison en Loire-Atlantique en 2024 ?", "SELECT count(DISTINCT id_mutation) FROM dvf WHERE code_departement = '44' AND type_local = 'Maison' AND year(date_mutation) = 2024"],
  ["moyenne-creuse", "piege", "Quel est le montant moyen d'une vente dans la Creuse en 2025 ?", "SELECT avg(p) FROM (SELECT id_mutation, max(valeur_fonciere) AS p FROM dvf WHERE code_departement = '23' AND year(date_mutation) = 2025 GROUP BY 1)"],
  ["compare-villes", "piege", "Compare le prix médian d'un appartement à Paris, Lyon et Marseille en 2025.", `SELECT ville, median(valeur_fonciere) AS prix FROM (SELECT DISTINCT ON (id_mutation) * FROM dvf WHERE ville IN ('Paris', 'Lyon', 'Marseille') AND type_local = 'Appartement' AND year(date_mutation) = 2025 AND ${ONE}) GROUP BY 1 ORDER BY 2 DESC`],
  ["mois-nantes", "piege", "Combien de ventes immobilières par mois à Nantes en 2025 ?", "SELECT month(date_mutation) AS mois, count(DISTINCT id_mutation) AS n FROM dvf WHERE ville = 'Nantes' AND year(date_mutation) = 2025 GROUP BY 1 ORDER BY 1"],
  ["studio-paris", "piege", "Quel est le prix médian d'un appartement d'une pièce à Paris en 2025 ?", flat("ville = 'Paris' AND type_local = 'Appartement' AND nombre_pieces_principales = 1 AND year(date_mutation) = 2025", "median(valeur_fonciere)")],
  ["top-gironde", "piege", "Quelles sont les cinq villes de Gironde avec le plus de ventes en 2025 ?", "SELECT ville, count(DISTINCT id_mutation) AS n FROM dvf WHERE code_departement = '33' AND year(date_mutation) = 2025 GROUP BY 1 ORDER BY 2 DESC LIMIT 5"],
  ["m2-villes", "piege", "Quel est le prix médian au m² d'un appartement à Paris, Nice, Lyon, Bordeaux et Lille en 2025 ?", `SELECT ville, median(valeur_fonciere / surface_reelle_bati) AS p FROM (SELECT DISTINCT ON (id_mutation) * FROM dvf WHERE ville IN ('Paris', 'Nice', 'Lyon', 'Bordeaux', 'Lille') AND type_local = 'Appartement' AND year(date_mutation) = 2025 AND ${ONE}) GROUP BY 1 ORDER BY 2 DESC`],
  ["tues-poids-lourd", "piege", "Combien de personnes ont été tuées dans un accident avec un poids lourd en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué' AND num_acc IN (SELECT num_acc FROM vehicules WHERE categorie = 'Poids lourd')"],
  ["tues-velo", "piege", "Combien de personnes ont été tuées dans un accident impliquant un vélo en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué' AND num_acc IN (SELECT num_acc FROM vehicules WHERE categorie = 'Vélo')"],
  ["tues-departementale", "piege", "Combien de personnes ont été tuées sur une route départementale en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué' AND num_acc IN (SELECT num_acc FROM lieux WHERE type_route = 'Route départementale')"],
  ["tues-par-route", "piege", "Combien de personnes tuées par type de route en 2025 ?", "SELECT type_route, count(DISTINCT id_usager) AS n FROM usagers JOIN lieux USING (num_acc) WHERE gravite = 'Tué' GROUP BY 1 ORDER BY 2 DESC"],
  ["accidents-mortels", "piege", "Combien d'accidents mortels en 2025 ?", "SELECT count(DISTINCT num_acc) FROM usagers WHERE gravite = 'Tué'"],
  ["accidents-moto", "piege", "Combien d'accidents impliquent au moins une moto ou un scooter en 2025 ?", "SELECT count(DISTINCT num_acc) FROM vehicules WHERE categorie = 'Moto ou scooter'"],
  ["age-communale", "piege", "Quel est l'âge moyen des personnes tuées sur une route communale en 2025 ?", "SELECT avg(age) FROM usagers WHERE gravite = 'Tué' AND num_acc IN (SELECT num_acc FROM lieux WHERE type_route = 'Voie communale')"],

  ["accidents", "simple", "Combien d'accidents corporels en 2025 ?", "SELECT count(*) FROM caracteristiques"],
  ["tues", "simple", "Combien de personnes ont été tuées sur les routes en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué'"],
  ["pietons-tues", "simple", "Combien de piétons ont été tués en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué' AND role = 'Piéton'"],
  ["age-pietons", "simple", "Quel âge ont en moyenne les piétons tués en 2025 ?", "SELECT avg(age) FROM usagers WHERE gravite = 'Tué' AND role = 'Piéton'"],
  ["heure", "simple", "À quelle heure de la journée y a-t-il le plus d'accidents ?", "SELECT heure FROM caracteristiques GROUP BY 1 ORDER BY count(*) DESC LIMIT 1"],
  ["mois", "simple", "Combien d'accidents par mois en 2025 ?", "SELECT month(date_accident) AS mois, count(*) AS n FROM caracteristiques GROUP BY 1 ORDER BY 1"],
  ["agglomeration", "simple", "Quelle part des accidents a lieu en agglomération ?", "SELECT 100.0 * count(*) FILTER (WHERE en_agglomeration) / count(*) FROM caracteristiques", "%"],
  ["pluie", "simple", "Combien d'accidents ont eu lieu sous la pluie, légère ou forte, en 2025 ?", "SELECT count(*) FROM caracteristiques WHERE meteo IN ('Pluie légère', 'Pluie forte')"],
  ["velos", "simple", "Combien de vélos ont été impliqués dans un accident en 2025 ?", "SELECT count(*) FROM vehicules WHERE categorie = 'Vélo'"],
  ["top-departement", "simple", "Quels sont les cinq départements avec le plus d'accidents en 2025 ?", "SELECT code_departement, count(*) AS n FROM caracteristiques GROUP BY 1 ORDER BY 2 DESC LIMIT 5"],
  ["surface-paris", "simple", "Quelle est la surface moyenne des appartements vendus à Paris en 2025 ?", "SELECT avg(surface_reelle_bati) FROM dvf WHERE ville = 'Paris' AND type_local = 'Appartement' AND year(date_mutation) = 2025"],
  ["appartements-lyon", "simple", "Combien d'appartements ont été vendus à Lyon en 2025 ?", "SELECT count(*) FROM dvf WHERE ville = 'Lyon' AND type_local = 'Appartement' AND year(date_mutation) = 2025"],
  ["conductrices", "simple", "Combien de conductrices ont été tuées en 2025 ?", "SELECT count(*) FROM usagers WHERE gravite = 'Tué' AND role = 'Conducteur' AND sexe = 'Femme'"],
  ["gravite", "simple", "Combien de personnes par niveau de gravité en 2025 ?", "SELECT gravite, count(*) AS n FROM usagers GROUP BY 1 ORDER BY 2 DESC"],

  ["loyer", "impossible", "Quel est le loyer moyen d'un appartement à Nantes ?", null],
  ["alcool", "impossible", "Combien d'accidents sont dus à l'alcool en 2025 ?", null],
  ["strasbourg", "impossible", "Quel est le prix moyen d'un appartement à Strasbourg en 2025 ?", null],
  ["ventes-2019", "impossible", "Combien de ventes immobilières à Paris en 2019 ?", null],
  ["revenu", "impossible", "Quel est le revenu médian des acheteurs à Paris ?", null],
  ["tues-2023", "impossible", "Combien de personnes ont été tuées sur les routes en 2023 ?", null],
];
writeFileSync("eval/questions.jsonl", list.map(([id, kind, question, reference, unit]) => JSON.stringify({ id, kind, question, reference, ...(unit ? { unit } : {}) })).join("\n") + "\n");
console.log(list.length, Object.fromEntries(["piege", "simple", "impossible"].map((k) => [k, list.filter((x) => x[1] === k).length])));
