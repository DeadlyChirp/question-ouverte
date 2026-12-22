// Where every raw file comes from. Used by fetch-data, build-data and the manifest.
export const YEARS = [2024, 2025];
/** Paris first: the first answer of the page needs only this one. Alsace and Moselle are absent from DVF, so no Strasbourg. */
export const DEPARTEMENTS = ["75", "13", "69", "31", "06", "44", "34", "33", "59", "35", "38", "23"];
export const DEP_NAMES = {
  "06": "Alpes-Maritimes", "13": "Bouches-du-Rhône", "23": "Creuse", "31": "Haute-Garonne", "33": "Gironde", "34": "Hérault",
  "35": "Ille-et-Vilaine", "38": "Isère", "44": "Loire-Atlantique", "59": "Nord", "69": "Rhône", "75": "Paris",
};
export const dvfUrl = (year, dep) => `https://files.data.gouv.fr/geo-dvf/latest/csv/${year}/departements/${dep}.csv.gz`;
export const rawDvf = (year, dep) => `data/raw/dvf_${year}_${dep}.csv.gz`;

const BASE = "https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025";
export const BAAC = {
  year: 2025,
  page: "https://www.data.gouv.fr/datasets/53698f4ca3a729239d2036df/",
  files: {
    caract: `${BASE}/20261030-141517/caract-2025.csv`,
    lieux: `${BASE}/20261030-141502/lieux-2025.csv`,
    vehicules: `${BASE}/20261201-160555/vehicules-2025.csv`,
    usagers: `${BASE}/20261030-141441/usagers-2025.csv`,
  },
};
export const rawBaac = (name) => `data/raw/baac_2025_${name}.csv`;
