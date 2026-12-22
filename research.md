# Question ouverte: research (2026-12-22)

## 1. DVF géolocalisé
- Licence: Licence Ouverte 2.0; production code MIT. https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees
- Years in `latest`: 2021–2025 (no 2026 yet). https://files.data.gouv.fr/geo-dvf/latest/csv/
- URL pattern: `https://files.data.gouv.fr/geo-dvf/latest/csv/{YYYY}/departements/{dep}.csv.gz` (also `/communes/`, `/full.csv.gz`).
- Size 2025 (gz, measured): 75 = 2.06 MB (16.1 MB raw), 13 = 2.30 MB (15.8 MB), 69 = 2.11 MB, 23 = 0.50 MB (3.4 MB). Listing: https://files.data.gouv.fr/geo-dvf/latest/csv/2025/departements/
- 39 columns: id_mutation, date_mutation, numero_disposition, nature_mutation, valeur_fonciere, address fields, id_parcelle, lot1..5_numero/surface_carrez, nombre_lots, type_local, surface_reelle_bati, nombre_pieces_principales, nature_culture, surface_terrain, longitude, latitude. https://github.com/datagouv/dvf/blob/master/README-CSV.md ; official notice: https://www.data.gouv.fr/datasets/r/d573456c-76eb-4276-b91c-e6b9c89d6656
- `id_mutation` groups lines and is not stable between deliveries (same dataset page).
- Trap documentation: I found NO official sentence saying "valeur_fonciere is repeated on each line". The README and dataset page are silent. Secondary: Groupe national DVF vademecum (PDF, text not machine-readable here) https://lifti.org/wp-content/uploads/2023/04/GnDVF-Guide-Donnees-DVF-2019.pdf ; Cerema DV3F says mutation value = sum of its dispositions' values https://doc-datafoncier.cerema.fr/doc/export/174 (not re-checked). Proof is the measurement below.
- Conditions (exact, on DVF source page): R112 A-3 LPF: "ne doit pas permettre la ré-identification des personnes concernées, de manière indirecte"; and "ne doit pas permettre l'indexation des données depuis les moteurs de recherche externes". https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres/ → Ship aggregates only (no address/parcel/lat-lon), `noindex`, no per-sale pages.

## 2. Trap measured (script: `scripts/measure_trap.py`, data: `data/raw/dvf_2025_{75,13,23}.csv`)
Scope: nature_mutation = Vente, valeur_fonciere non empty. Within a mutation, valeur_fonciere was identical on all lines in all 3 files (0 exceptions).

| 2025 | lines | mutations | naive SUM / true SUM | naive mean "apartment" | true mean (mutations with exactly 1 apartment line, no house) |
|---|---|---|---|---|---|
| 75 Paris | 82,397 | 40,354 | 326.4 bn vs 30.8 bn (×10.6) | 3,088,277 € (n=37,033 lines) | 571,581 € (n=29,886) |
| 13 | 77,576 | 35,116 | 54.2 bn vs 10.7 bn (×5.1) | 472,899 € | 209,735 € |
| 23 | 19,944 | 4,198 | 1.64 bn vs 0.23 bn (×7.1) | 151,186 € | 58,992 € |

Definitions: naive = every line with type_local="Appartement", mean of line valeur_fonciere; sum over all lines. True = one value per id_mutation (first line). Paris naive mean is +440% too high. Caveat: a mutation may hold several dispositions (numero_disposition); none differed here, but a check should test it.

## 3. Other datasets (Licence Ouverte)
- BAAC road accidents 2005–2025, 4 files (Caractéristiques, Lieux, Véhicules, Usagers); LO; hospitalised-injury indicator not comparable before/after 2018. Trap (my expectation, not verified here): joining usagers×véhicules or counting per vehicle multiplies rows; "tué" = death within 30 days. https://www.data.gouv.fr/datasets/53698f4ca3a729239d2036df/
- Base Sirene: LO 2.0; establishments file includes closed ones back to 1973, so counting rows ≠ active businesses; partial-diffusion masking. https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret
- IPS collèges: licence shown "not specified", so not usable until confirmed (2022 series break; ≤3 pt gaps not meaningful). https://www.data.gouv.fr/datasets/ips-colleges-a-partir-de-2023

## 4. Text-to-SQL, Workers AI (10,000 free neurons/day, reset 00:00 UTC; $0.011/1k neurons beyond). https://developers.cloudflare.com/workers-ai/platform/pricing/
Per question = 1,200 in + 200 out:
| Model | neurons/M in / out | neurons/question | questions/day |
|---|---|---|---|
| qwen3-30b-a3b-fp8 | 4,625 / 30,475 | 11.6 | ~858 |
| glm-4.7-flash | 5,500 / 36,400 | 13.9 | ~720 |
| gpt-oss-20b | 18,182 / 27,273 | 27.3 | ~366 |
| qwen2.5-coder-32b | 60,000 / 90,909 | 90.2 | ~110 |
Reasoning models bill thinking tokens as output: budget ×2–3. Qwen2.5-Coder-32B: BIRD 62.1 / Spider 83.9 (one third-party table) https://arxiv.org/pdf/2511.04153 (not re-checked). No head-to-head found for the others. Recommend qwen3-30b-a3b, fallback gpt-oss-20b. In-browser: DuckDB-NSQL-7B (Llama 2 licence, Jan 2024, too heavy/old) https://motherduck.com/blog/duckdb-text2sql-llm/

## 5. Existing tools
- datagouv MCP (official, MIT, experimental): 10 tools, `query_resource_data` pages rows via Tabular API; no SQL, no quality checks; page itself warns LLM answers can be wrong. https://github.com/datagouv/datagouv-mcp ; https://www.data.gouv.fr/fr/posts/experimentation-autour-dun-serveur-mcp-pour-datagouv/
- datasette-query-assistant (alpha, needs Anthropic key): question → SQL. https://pypi.org/project/datasette-query-assistant/
- Vanna repo archived 2026-03-29; WrenAI uses a semantic layer; "you build the trust layer". https://getbruin.com/blog/best-text-to-sql-tools-2026/ ; https://github.com/Canner/WrenAI
- None found that shows data-trap checks (not exhaustive: Evidence not searched).

## 6. DuckDB-WASM
- Version: npm `latest` = 1.33.1-dev57.0 (2026-06-22); docs say "latest stable ... 2.0.1" https://duckdb.org/docs/2.0/clients/wasm/overview.html (the two disagree; pin one and test). `next` = 1.33.1-dev136.0. Past npm incident: 1.29.2 compromised Sept 2025, fixed ≥1.30.0 https://osv.dev/vulnerability/MAL-2025-46991
- Size (measured, jsDelivr dev57): duckdb-eh.wasm 35.9 MB raw / 8.06 MB gzip; mvp 41.3 MB / 9.18 MB; eh worker 0.77 MB / 0.19 MB; browser.mjs 32 KB. https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.33.1-dev57.0/dist/
- 25 MiB limit: raw wasm (34.2 MiB) is OVER. Self-host only as pre-compressed `.wasm.gz`/split chunks, decompress with DecompressionStream, pass blob URL; or use jsDelivr (third party).
- Parquet: reader strings (`read_parquet`, `row_group_offset`) are inside the core wasm, so likely built in; extensions otherwise load from extensions.duckdb.org unless `custom_extension_repository` is set, and it has bugs https://github.com/duckdb/duckdb-wasm/issues/2290 . Same-origin Parquet: `db.registerFileURL(name, url, DuckDBDataProtocol.HTTP, false)` https://duckdb.org/docs/2.0/clients/wasm/data_ingestion.html . Must still test in a browser with network blocked.
