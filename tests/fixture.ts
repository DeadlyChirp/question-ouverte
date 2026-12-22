import { openEngine, type NodeEngine } from "./engine.ts";

/** Small tables whose answers can be worked out by hand. */
export async function fixture(): Promise<NodeEngine> {
  const e = await openEngine();
  // Sale 1: one flat at 100, with its cellar. Sale 2: one flat at 300. Sale 3: a building of 4 flats sold 4000.
  // Sale 4: a flat and a house together, 1000. Sale 5: one house at 500, on two lines because its land is of two kinds. Sale 6: no price.
  await e.exec(`CREATE TABLE dvf (id_mutation INT, date_mutation DATE, valeur_fonciere DOUBLE, type_local VARCHAR, surface_reelle_bati INT, nombre_pieces_principales INT,
    surface_terrain INT, nom_commune VARCHAR, ville VARCHAR, code_postal VARCHAR, code_departement VARCHAR, logements_vente INT)`);
  const row = (id: number, price: number | null, type: string | null, m2: number | null, city = "Paris", date = "2025-03-01", dep = "75") =>
    `(${id}, DATE '${date}', ${price ?? "NULL"}, ${type ? `'${type}'` : "NULL"}, ${m2 ?? "NULL"}, 2, NULL, '${city} 1er Arrondissement', '${city}', '75001', '${dep}', ${{ 3: 4, 4: 2 }[id] ?? 1})`;
  await e.exec(`INSERT INTO dvf VALUES ${[
    row(1, 100_000, "Appartement", 20), row(1, 100_000, "Dépendance", null),
    row(2, 300_000, "Appartement", 30),
    row(3, 4_000_000, "Appartement", 50), row(3, 4_000_000, "Appartement", 50), row(3, 4_000_000, "Appartement", 50), row(3, 4_000_000, "Appartement", 50),
    row(4, 1_000_000, "Appartement", 40), row(4, 1_000_000, "Maison", 90),
    row(5, 500_000, "Maison", 100, "Lyon", "2024-06-01", "69"), row(5, 500_000, "Maison", 100, "Lyon", "2024-06-01", "69"), row(6, null, "Appartement", 25, "Lyon", "2024-07-01", "69"),
  ].join(", ")}`);
  await e.exec(`CREATE TABLE caracteristiques AS SELECT * FROM (VALUES
    (1, DATE '2025-01-10', 8, '75', true, 'Plein jour', 'Normale'), (2, DATE '2025-02-11', 23, '13', false, 'Nuit sans éclairage public', 'Pluie légère'), (3, DATE '2025-02-12', 12, '13', true, 'Plein jour', 'Normale'))
    t(num_acc, date_accident, heure, code_departement, en_agglomeration, lumiere, meteo)`);
  // Accident 2 is at a junction: two roads.
  await e.exec(`CREATE TABLE lieux AS SELECT * FROM (VALUES (1, 'Voie communale', 50), (2, 'Route départementale', 80), (2, 'Route départementale', 50), (3, 'Autoroute', 130)) t(num_acc, type_route, vitesse_max)`);
  await e.exec(`CREATE TABLE vehicules AS SELECT * FROM (VALUES (10, 1, 'Voiture'), (20, 2, 'Voiture'), (21, 2, 'Moto ou scooter'), (22, 2, 'Moto ou scooter'), (30, 3, 'Poids lourd')) t(id_vehicule, num_acc, categorie)`);
  await e.exec(`CREATE TABLE usagers AS SELECT * FROM (VALUES
    (100, 1, 10, 'Conducteur', 'Indemne', 'Femme', 40), (101, 1, 10, 'Piéton', 'Tué', 'Homme', 70),
    (200, 2, 20, 'Conducteur', 'Tué', 'Homme', 20), (201, 2, 21, 'Conducteur', 'Tué', 'Homme', 30), (202, 2, 22, 'Conducteur', 'Blessé léger', 'Femme', 50),
    (300, 3, 30, 'Conducteur', 'Indemne', 'Homme', 60)) t(id_usager, num_acc, id_vehicule, role, gravite, sexe, age)`);
  return e;
}
