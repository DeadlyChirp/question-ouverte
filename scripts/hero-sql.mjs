// The three queries of the reveal. The page shows them, runs them live and compares them with the values computed at build time.
export const STEPS = [
  {
    id: "lignes",
    sql: `SELECT avg(valeur_fonciere) AS moyenne, count(valeur_fonciere) AS n, sum(valeur_fonciere) AS somme
FROM dvf
WHERE ville = 'Paris'
  AND type_local = 'Appartement'
  AND year(date_mutation) = 2025`,
  },
  {
    id: "ventes",
    sql: `SELECT avg(valeur_fonciere) AS moyenne, count(valeur_fonciere) AS n, sum(valeur_fonciere) AS somme
FROM (
  SELECT DISTINCT ON (id_mutation) *
  FROM dvf
  WHERE ville = 'Paris'
    AND type_local = 'Appartement'
    AND year(date_mutation) = 2025
)`,
  },
  {
    id: "seuls",
    sql: `SELECT avg(valeur_fonciere) AS moyenne, median(valeur_fonciere) AS mediane, count(valeur_fonciere) AS n, sum(valeur_fonciere) AS somme
FROM (
  SELECT DISTINCT ON (id_mutation) *
  FROM dvf
  WHERE ville = 'Paris'
    AND type_local = 'Appartement'
    AND year(date_mutation) = 2025
    AND logements_vente = 1
)`,
  },
];
