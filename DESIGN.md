# Question ouverte: design

Worker name: `question-ouverte`. Dev port 5184.

## Claim it proves
An assistant that writes SQL gives wrong answers with perfect SQL, because the trap is in the data. Trust comes from checks that run on the result, not from a better prompt. The page shows the wrong answer first, then the check that catches it.

## The first 10 seconds
One question, already asked: « Combien coûte un appartement à Paris ? » and one very large answer: **3 088 277 €** (average, 2025 sales, official DVF data, computed in front of the visitor by DuckDB in their browser). Under it: « La requête est correcte. La réponse est fausse. Touchez-la. »

The visitor touches the number. The number opens into the 37,033 lines it was computed from, each a thin mark. Lines that belong to the same sale slide onto each other: one building of 158 flats sold for 68.5 M€ was counted 158 times at full price. As the marks merge, the average is recomputed and falls, live, to **571 581 €**. Nothing is staged: the mean on screen at each step is the mean of the marks still standing.

(Measured by the head with `scripts/measure_trap.py` and a pandas check: naive mean on lines `type_local = 'Appartement'` 3,088,277 €, n = 37,033; one value per sale with exactly one flat and no house: 571,581 €, n = 29,886 with a price (check the exact n). Sales of whole buildings leave the average because their price is not the price of one flat: the animation has two moments, « fusionner » then « retirer les immeubles vendus en bloc », each with its own number and one short sentence. Compute the intermediate value and be honest about both steps.)

## After the reveal
**Posez votre question.** An input with six suggested questions. For each answer the page shows, in this order: the answer in one sentence with its unit and period, the checks (passed, failed then repaired, or warning), a small chart when it helps, then the SQL with the part changed by the repair marked. A failed check is explained in one sentence with the real rows that prove it.

If the question cannot be answered with the two datasets, the assistant says so and says which column would be needed.

## Data (Licence Ouverte 2.0)
1. **Ventes immobilières** (DVF géolocalisé, Etalab): years 2024 and 2025, about 12 departments with large cities plus one rural one. Columns kept: sale number (renumbered integers), date, type of sale, price, local type, area, rooms, land area, number of lots, commune, postal area, department. Removed at build time: address, parcel, coordinates, original ids. DVF's conditions forbid indirect re-identification and indexing by search engines: `X-Robots-Tag: noindex` on the whole site, no page or link per sale, result tables capped at 50 rows and no single-sale listing outside the fixed example (the 158-flat building is shown without place finer than the city).
2. **Accidents corporels de la route** (BAAC, Ministère de l'Intérieur), latest full year available, tables usagers, véhicules, lieux, caractéristiques. Expected trap: joining tables multiplies people. Measure it before writing a word about it; if the trap is not real, say so and choose another dataset from research.md.

Build with a script into Parquet under `public/data/` (target under 10 MB in total), with a `manifest.json` (source URL, date, sha256, rows).

## Architecture
- **Browser**: DuckDB-WASM (pin a version, never 1.29.2), self-hosted. The raw wasm is over the 25 MiB file limit: ship it gzipped in one file and decompress with `DecompressionStream`, or split it. No request to a third party. Prove Parquet reading works with extensions blocked; if it does not, ship CSV.gz or Arrow. First answer on screen within 10 s on a normal connection: show the first number from a precomputed JSON made by the same SQL, labelled « calculé le … », and replace it by the live result as soon as DuckDB is ready, checking they are equal.
- **Contract** (`src/core/contract/*.ts`): for each table: grain, what one row is, each measure with the grain at which it may be summed or averaged, unit, plausible range, columns with missing values, period covered, known traps with a source. This is the semantic layer and the page lets the visitor read it.
- **Checks** (`src/core/checks/`), each a pure function that produces a probe SQL and a verdict:
  1. *Répétition* (fan-out): does the query aggregate a measure over rows that repeat its grain? Use DuckDB's own parser (`json_serialize_sql`) to get the syntax tree, find aggregates on contract measures, and probe `count(*)` against `count(distinct grain)` on the same FROM, JOIN and WHERE.
  2. *Lignes perdues*: share of rows dropped by nulls or by the join.
  3. *Taille*: number of independent units behind each figure (warn under 30).
  4. *Valeurs extrêmes*: mean against median, and what one single unit contributes.
  5. *Période*: the data covers the period asked.
  6. *Ordre de grandeur*: result inside the plausible range of the contract.
  A deterministic repair exists for check 1 (reduce to the grain first). For the others the verdict is written next to the answer.
- **Worker** (`worker/index.ts`): `POST /api/sql` with the question only. The prompt (schema and contract extract) lives on the server. Workers AI model `@cf/qwen/qwen3-30b-a3b-fp8` first, `@cf/openai/gpt-oss-20b` as the alternative; test both on 10 questions and keep the better. Output: JSON with sql, unit, assumption, or refusal. The SQL is parsed and must be a single SELECT on the known tables, and it runs in the visitor's browser, never on a server.
- **Budget**: Workers AI free allocation only, shared with another project on this account. A daily counter in KV (or a Durable Object) stops calls at 3,000 neurons per day for this project, 10 questions per visitor and hour. When the budget is spent, the page says so and the suggested questions keep working from stored model answers, labelled as stored; their SQL still runs live.

## Evaluation (published)
`eval/questions.jsonl`: 40 French questions written for this project with a reference SQL verified by hand, 12 of them touching a trap, 6 unanswerable. `scripts/eval.mjs` reports execution accuracy of the model alone, then with checks and repair, by category, plus false alarms of the checks on the correct queries. Runs in Node with `@duckdb/node-api` or DuckDB-WASM. Raw model outputs are stored in the repository so that the figures can be recomputed without calling the model. Keep the whole evaluation under 2,000 neurons.

## Art direction
World: the window of a French estate agency at night turned into a data instrument: one price card, huge, and behind it the sheet of thin marks. Ground the white of the paper (`#FCFDFF`), ink a deep blue-black, one accent: the pink-red of buildings on French cadastral maps (`#D6456B` family), used for what is counted several times and for the numbers it makes wrong; it leaves the answer when the answer is right. Numbers are the heroes: a tall narrow face with real tabular figures (`Big Shoulders Display` or similar, OFL), text in a quiet grotesque of another family. No cards in rows, no dashboard look, SQL in mono because it is code.
One rule for every number of the page (`src/ui/proof.ts`): a number that a check refused is misprinted, with the pink offset of the opening number; a number that the checks let through is printed clean. The suggested questions carry the number of the model alone at the right, an answer shows the refused number above the corrected one, and the measured section opens with a proof sheet of the 34 numbers of the model alone. A wrong number that no check sees is printed clean too, and says so in words. Screen readers hear "refused by a check". No other pink, no strike-through.
The mark field is a canvas, 60 fps on a laptop. 375 px: the number fits on one line, the field sits under it, the input stays reachable by thumb.

## Tests
Contract and checks on small in-memory tables with known answers, SQL guard (rejects DDL, several statements, unknown tables, `read_csv` and any file or URL function), repair produces the reference result on the 12 trap questions, precomputed equals live, end to end on the reveal and on two stored questions with the network to `/api` blocked.

## Order of work
1. Data build, DuckDB in the browser from our origin, trap measurements for both datasets. Commit.
2. Contract, checks, repair, tests. Commit.
3. The reveal. Commit. Shippable.
4. Worker, model, stored questions, evaluation. Commit.
5. Docs, CI. Commit. Report.
