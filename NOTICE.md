# Third-party data, model, software and typefaces

The MIT licence of this repository covers the code only.

## Demandes de valeurs foncières géolocalisées (DVF)

- Producer: Direction générale des finances publiques (DGFiP). Geolocated version published by Etalab.
- Link: https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees
- Licence: Licence Ouverte 2.0 (https://www.etalab.gouv.fr/licence-ouverte-open-licence)
- Files made from it: `public/data/dvf-*.parquet`, `public/data/hero.bin.gz`, `src/data/hero.json`, part of `src/data/manifest.json`

What was changed: 12 departments and the years 2024 and 2025 only, sales of the kind « Vente » only. Addresses, parcels, coordinates and original sale numbers were removed; sales were numbered again. The columns `ville` (city without its arrondissement) and `logements_vente` (homes in the sale) were added.

The general terms of DVF forbid using the data to re-identify people and forbid indexing it in search engines. The site sends `X-Robots-Tag: noindex`, never lists single sales, and shows at most 50 rows.

## Base des accidents corporels de la circulation routière, year 2025

- Producer: Observatoire national interministériel de la sécurité routière (ONISR), ministère de l'Intérieur
- Link: https://www.data.gouv.fr/datasets/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2024
- Licence: Licence Ouverte 2.0
- Files made from it: `public/data/caracteristiques.parquet`, `lieux.parquet`, `vehicules.parquet`, `usagers.parquet`

What was changed: codes were replaced by their labels, coordinates and addresses were removed, age was computed from the year of birth.

## DuckDB-WASM and its extensions

- DuckDB-WASM 1.33.1-dev57.0 (engine 1.5.4), DuckDB Foundation, MIT licence: https://github.com/duckdb/duckdb-wasm
- `vendor/duckdb-1.5.4-wasm_eh/json.duckdb_extension.wasm`, SHA-256 `993b19f7929cc305b2529c548f2842e8e7a5b112d1c88f31c84798b51901ca16`
- `vendor/duckdb-1.5.4-wasm_eh/parquet.duckdb_extension.wasm`, SHA-256 `4845705bbd69fc9ad52878d96a505c73cae4a6c509822079cc2413e5eb437f95`

Both extensions are the official signed builds from https://extensions.duckdb.org/v1.5.4/wasm_eh/, unchanged, MIT licence. They are stored here so that the page asks no other host for them.

Apache Arrow JavaScript 17.0.0 is bundled with it, Apache License 2.0.

## Language model

Gemma 4 26B A4B (Google) and gpt-oss-20b (OpenAI, Apache License 2.0) were called through Cloudflare Workers AI. No model weights are in this repository. The answers of the models used in the evaluation are stored in `eval/raw/`. Terms of Gemma: https://ai.google.dev/gemma/docs/gemma_4_license

## Typefaces

All three are under the SIL Open Font License 1.1 and shipped through Fontsource packages, Latin subset.

- Antonio, The Antonio Project Authors: https://github.com/googlefonts/antonioFont
- Schibsted Grotesk, The Schibsted-Grotesk Project Authors: https://github.com/schibsted/schibsted-grotesk
- IBM Plex Mono, IBM Corp.: https://github.com/IBM/plex
