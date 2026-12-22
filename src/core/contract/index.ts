import type { Column, Entity, EntityId, Table } from "./types.ts";
export type * from "./types.ts";

/** Period covered by the files of this page. Checked against the data by tests/data.test.ts. */
export const PERIOD = { dvf: { from: "2024-01-01", to: "2025-12-31" }, accidents: { from: "2025-01-01", to: "2025-12-31" } } as const;

export const ENTITIES: Record<EntityId, Entity> = {
  vente: { id: "vente", table: null, key: "id_mutation", one: { fr: "vente", en: "sale" }, many: { fr: "ventes", en: "sales" }, words: /\b(ventes?|transactions?|mutations?|sales?)\b/ },
  logement: { id: "logement", table: "dvf", key: null, one: { fr: "logement", en: "home" }, many: { fr: "logements", en: "homes" }, words: /\b(appartements?|maisons?|logements?|flats?|apartments?|houses?|homes?)\b/ },
  usager: {
    id: "usager", table: "usagers", key: "id_usager", one: { fr: "personne", en: "person" }, many: { fr: "personnes", en: "people" },
    words: /\b(personnes?|usagers?|tues?|morts?|deces|blesse(?:e?s)?|victimes?|pietons?|conducteurs?|conductrices?|passagers?|cyclistes?|motards?|femmes?|hommes?|people|killed|deaths?|injured|pedestrians?|drivers?|cyclists?|women|men)\b/,
  },
  accident: { id: "accident", table: "caracteristiques", key: "num_acc", one: { fr: "accident", en: "accident" }, many: { fr: "accidents", en: "accidents" }, words: /\b(accidents?|collisions?|crash(?:es)?)\b/ },
  vehicule: { id: "vehicule", table: "vehicules", key: "id_vehicule", one: { fr: "véhicule", en: "vehicle" }, many: { fr: "véhicules", en: "vehicles" }, words: /\b(vehicules?|voitures?|velos?|motos?|trottinettes?|camions?|vehicles?|cars?|bikes?|trucks?)\b/ },
  lieu: { id: "lieu", table: "lieux", key: null, one: { fr: "voie", en: "road" }, many: { fr: "voies", en: "roads" }, words: /\b(voies?|routes?|roads?)\b/ },
};

const GEO = "https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees";
const ONISR = "https://www.data.gouv.fr/datasets/53698f4ca3a729239d2036df/";

export const TABLES: Table[] = [
  {
    name: "dvf",
    dataset: "dvf",
    row: { fr: "une ligne par local ou parcelle d'une vente", en: "one row per unit or plot of land in a sale" },
    cover: { fr: "12 départements seulement", en: "12 departments only" },
    entity: null,
    dateColumn: "date_mutation",
    columns: [
      { name: "id_mutation", type: "INTEGER", about: { fr: "numéro de la vente", en: "sale number" }, of: "vente" },
      { name: "date_mutation", type: "DATE", about: { fr: "date de la vente", en: "date of the sale" }, of: "vente" },
      {
        name: "valeur_fonciere", type: "DOUBLE", about: { fr: "prix de la vente en euros", en: "price of the sale in euros" }, of: "vente",
        measure: { unit: { fr: "€", en: "€" }, plausible: [20_000, 2_000_000], shared: true },
      },
      { name: "type_local", type: "VARCHAR", about: { fr: "type de local, vide pour un terrain", en: "type of unit, empty for land" }, values: ["Appartement", "Maison", "Dépendance", "Local industriel. commercial ou assimilé"] },
      { name: "surface_reelle_bati", type: "INTEGER", about: { fr: "surface du local en m²", en: "floor area of the unit in m²" }, measure: { unit: { fr: "m²", en: "m²" }, plausible: [9, 400] } },
      { name: "nombre_pieces_principales", type: "INTEGER", about: { fr: "nombre de pièces principales du local", en: "number of main rooms of the unit" }, measure: { unit: { fr: "pièces", en: "rooms" }, plausible: [0, 12] } },
      { name: "surface_terrain", type: "INTEGER", about: { fr: "surface du terrain en m²", en: "land area in m²" }, measure: { unit: { fr: "m²", en: "m²" }, plausible: [1, 200_000] } },
      { name: "nom_commune", type: "VARCHAR", about: { fr: "commune, avec l'arrondissement pour Paris, Lyon et Marseille (ex. « Paris 11e Arrondissement »)", en: "municipality, with the district for Paris, Lyon and Marseille" } },
      { name: "ville", type: "VARCHAR", about: { fr: "commune sans l'arrondissement (ex. « Paris », « Lyon », « Marseille »)", en: "municipality without the district" } },
      { name: "code_postal", type: "VARCHAR", about: { fr: "code postal", en: "postal code" } },
      { name: "code_departement", type: "VARCHAR", about: { fr: "département de la vente, 12 dans ce fichier", en: "department of the sale, 12 in this file" }, values: ["06", "13", "23", "31", "33", "34", "35", "38", "44", "59", "69", "75"], of: "vente" },
      { name: "logements_vente", type: "INTEGER", about: { fr: "nombre d'appartements et de maisons de la vente, calculé à la construction des fichiers", en: "number of flats and houses in the sale, computed when the files are built" }, of: "vente", computed: true },
    ],
    traps: [
      { text: { fr: "Le prix est celui de la vente entière et il est répété sur chacune de ses lignes.", en: "The price is that of the whole sale and it is repeated on each of its rows." }, source: GEO },
      { text: { fr: "Une vente peut porter sur plusieurs logements : son prix n'est alors le prix d'aucun d'eux.", en: "One sale can cover several homes: its price is then the price of none of them." }, source: GEO },
    ],
  },
  {
    name: "caracteristiques",
    dataset: "accidents",
    row: { fr: "une ligne par accident", en: "one row per accident" },
    cover: { fr: "France entière, tous les départements de métropole et d'outre-mer", en: "the whole of France, every department, mainland and overseas" },
    entity: "accident",
    dateColumn: "date_accident",
    columns: [
      { name: "num_acc", type: "INTEGER", about: { fr: "numéro de l'accident", en: "accident number" }, of: "accident" },
      { name: "date_accident", type: "DATE", about: { fr: "date", en: "date" }, of: "accident" },
      { name: "heure", type: "INTEGER", about: { fr: "heure de la journée, 0 à 23", en: "hour of the day, 0 to 23" }, of: "accident" },
      { name: "code_departement", type: "VARCHAR", about: { fr: "département, tous ceux de métropole et d'outre-mer, 106 codes dans ce fichier (ex. « 59 » pour le Nord, « 2A », « 971 »)", en: "department, all of them, mainland and overseas, 106 codes in this file (e.g. “59” for the Nord, “2A”, “971”)" }, of: "accident" },
      { name: "en_agglomeration", type: "BOOLEAN", about: { fr: "vrai si l'accident a eu lieu en agglomération", en: "true inside a built-up area" }, of: "accident" },
      { name: "lumiere", type: "VARCHAR", about: { fr: "lumière", en: "light" }, values: ["Plein jour", "Crépuscule ou aube", "Nuit sans éclairage public", "Nuit avec éclairage public non allumé", "Nuit avec éclairage public allumé"], of: "accident" },
      { name: "meteo", type: "VARCHAR", about: { fr: "météo", en: "weather" }, values: ["Normale", "Pluie légère", "Pluie forte", "Neige ou grêle", "Brouillard ou fumée", "Vent fort ou tempête", "Temps éblouissant", "Temps couvert", "Autre"], of: "accident" },
    ],
    traps: [],
  },
  {
    name: "lieux",
    dataset: "accidents",
    row: { fr: "une ligne par voie où l'accident a eu lieu", en: "one row per road on which the accident took place" },
    cover: { fr: "mêmes accidents que caracteristiques, tous les départements", en: "same accidents as caracteristiques, every department" },
    entity: "lieu",
    columns: [
      { name: "num_acc", type: "INTEGER", about: { fr: "numéro de l'accident", en: "accident number" }, of: "accident" },
      { name: "type_route", type: "VARCHAR", about: { fr: "type de route", en: "type of road" }, values: ["Autoroute", "Route nationale", "Route départementale", "Voie communale", "Hors réseau public", "Parc de stationnement", "Route de métropole urbaine", "Autre"] },
      { name: "vitesse_max", type: "INTEGER", about: { fr: "vitesse maximale autorisée en km/h", en: "speed limit in km/h" }, measure: { unit: { fr: "km/h", en: "km/h" }, plausible: [5, 130] } },
    ],
    traps: [{ text: { fr: "Un accident à une intersection a deux lignes ou plus : une jointure compte ses victimes deux fois.", en: "An accident at a junction has two rows or more: a join counts its victims twice." }, source: ONISR }],
  },
  {
    name: "vehicules",
    dataset: "accidents",
    row: { fr: "une ligne par véhicule impliqué", en: "one row per vehicle involved" },
    cover: { fr: "mêmes accidents que caracteristiques, tous les départements", en: "same accidents as caracteristiques, every department" },
    entity: "vehicule",
    columns: [
      { name: "id_vehicule", type: "INTEGER", about: { fr: "numéro du véhicule", en: "vehicle number" }, of: "vehicule" },
      { name: "num_acc", type: "INTEGER", about: { fr: "numéro de l'accident", en: "accident number" }, of: "accident" },
      { name: "categorie", type: "VARCHAR", about: { fr: "catégorie", en: "category" }, values: ["Voiture", "Utilitaire", "Poids lourd", "Bus ou autocar", "Moto ou scooter", "Cyclomoteur", "Vélo", "Trottinette ou engin personnel", "Autre"] },
    ],
    traps: [{ text: { fr: "Joindre les personnes et les véhicules par le numéro d'accident compte chaque personne une fois par véhicule.", en: "Joining people and vehicles on the accident number counts each person once per vehicle." }, source: ONISR }],
  },
  {
    name: "usagers",
    dataset: "accidents",
    row: { fr: "une ligne par personne impliquée", en: "one row per person involved" },
    cover: { fr: "mêmes accidents que caracteristiques, tous les départements", en: "same accidents as caracteristiques, every department" },
    entity: "usager",
    columns: [
      { name: "id_usager", type: "INTEGER", about: { fr: "numéro de la personne", en: "person number" }, of: "usager" },
      { name: "num_acc", type: "INTEGER", about: { fr: "numéro de l'accident", en: "accident number" }, of: "accident" },
      { name: "id_vehicule", type: "INTEGER", about: { fr: "véhicule de la personne, ou véhicule qui l'a heurtée pour un piéton", en: "vehicle of the person, or the vehicle that hit a pedestrian" }, of: "vehicule" },
      { name: "role", type: "VARCHAR", about: { fr: "rôle", en: "role" }, values: ["Conducteur", "Passager", "Piéton"], of: "usager" },
      { name: "gravite", type: "VARCHAR", about: { fr: "gravité", en: "severity" }, values: ["Indemne", "Tué", "Blessé hospitalisé", "Blessé léger"], of: "usager" },
      { name: "sexe", type: "VARCHAR", about: { fr: "sexe", en: "sex" }, values: ["Homme", "Femme"], of: "usager" },
      { name: "age", type: "INTEGER", about: { fr: "âge", en: "age" }, of: "usager", measure: { unit: { fr: "ans", en: "years" }, plausible: [10, 80] } },
    ],
    traps: [],
  },
];

const byName = new Map(TABLES.map((t) => [t.name, t]));
export const tableOf = (name: string): Table | undefined => byName.get(name.toLowerCase());
export const columnOf = (table: Table, name: string): Column | undefined => table.columns.find((c) => c.name === name.toLowerCase());

/** Dwellings: the two values of type_local that people live in. */
export const DWELLINGS = ["Appartement", "Maison"];
/** Columns that describe the unit on the row. A query that uses them asks about a unit, not about a whole sale. */
export const UNIT_COLUMNS = ["type_local", "surface_reelle_bati", "nombre_pieces_principales"];

/** The schema as the model reads it: the official columns, and no warning about their traps. */
export function schemaForPrompt(): string {
  return TABLES.map((t) => {
    const cols = t.columns.filter((c) => !c.computed).map((c) => `  ${c.name} ${c.type} -- ${c.about.fr}${c.values ? ` : ${c.values.map((v) => `'${v}'`).join(", ")}` : ""}`);
    const p = PERIOD[t.dataset];
    return `${t.name} (${t.row.fr} ; ${t.cover.fr}, du ${p.from} au ${p.to})\n${cols.join("\n")}`;
  }).join("\n\n");
}
