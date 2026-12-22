# Question ouverte

An SQL query that runs without error, on official data, says that a flat in Paris costs 3,088,277 €. The answer is wrong. Touch it.

![The wrong number opened into the 37,033 rows it was computed from](docs/desktop.png)

On a phone: [docs/phone.png](docs/phone.png).

Live demo: https://question-ouverte.longtang.workers.dev (French first, `?lang=en` for English)

Personal project by Thanh Long Tang, built with AI assistance in December 2026.

## The problem

Assistants that turn a question into SQL are judged on whether the query runs. A query can run, read the right column, use the right filter, and still give a false answer, because of how the data are made.

In the French file of property sales (DVF), the price of a sale is repeated on every row of that sale. One building of 158 flats sold for 68.5 M€ is 158 rows at 68.5 M€. Flats sold in Paris in 2025:

| How the rows are read | Average | Rows or sales |
|---|---:|---:|
| `avg(valeur_fonciere)` on every row | 3,088,277 € | 37,033 rows |
| Each sale once | 692,668 € | 31,447 sales |
| Sales of one single flat | 571,581 € | 29,886 sales |

The median of the last 29,886 sales is shown next to their average.

"One single flat" is read from `logements_vente`, a column that is not in the official file. `scripts/build-data.mjs` counts the flats and houses of each sale. Identical rows that only repeat a home for each kind of land on its plot are merged. Rows that differ by surface, rooms, type or lot are different homes.

The page shows this with the rows themselves, then lets the visitor ask questions. A language model writes the SQL. Checks that use no model catch this kind of error, repair the query and show the evidence.

## How it works

1. **Question.** The browser sends it to a Cloudflare Worker. The Worker asks Gemma 4 26B on Workers AI for a JSON object with one SQL query. The model gets the names and descriptions of the columns. It is not told about the traps.
2. **Guard.** DuckDB-WASM, in the visitor's browser, turns the query into its own syntax tree. Only a `SELECT` on five tables with a closed list of functions goes through. A query that would list single property sales is refused.
3. **Checks.** For each aggregate, the code traces the column to its table and looks up which unit it belongs to: a sale, a person, a vehicle, an accident. It then runs a probe that counts rows against units. More rows than units means that something is counted more than once.
4. **Repair.** The tree is rewritten: `count(*)` becomes a distinct count, an average reads one row per sale, and for the price of one home only the sales of one home are kept. The checks run again on the result. If a problem remains, nothing is claimed as repaired.
5. **Answer.** The page shows the figure, the figure without the checks, each verdict with its control query, and the difference between the two queries.

Seven more checks change nothing in the query: missing values, small groups, extreme values, period, order of magnitude, structure, and unit. They add a caution or fail.

When a check fails and the query cannot be repaired, the result is withheld. The page says why in one sentence, and the rows stay behind a closed panel.

Two of these checks were added after false answers seen on the running page. The structure check rejects a `LIMIT` without `ORDER BY` that keeps an arbitrary row (cyclists killed in 2025: "1"). The unit check compares what the model announces with the syntax tree: a price per square metre needs a price divided by a surface, and the reverse (the most expensive city: "Labarde, 4,438,617 €/m²", from an average price that no surface divides).

In the opening picture, one tile is one row of the file and its area is the euros it adds to the sum. The number shown is always the sum of the tiles still standing divided by their count, at every position of the slider. When the visitor touches the number, DuckDB runs the three queries again on the published file and the page compares.

## Architecture

```
src/core/      pure TypeScript, no DOM: data contract, SQL tree, guard, checks, repair, reveal, prompt
src/ui/        page, canvas, answers, French and English text
worker/        one route, daily budget and hourly limit in a Durable Object
scripts/       data download and build, trap measurement, evaluation
eval/          40 questions with reference queries, and the raw answers of the models
tests/         unit tests, tests on the published files, and the model's own queries replayed
e2e/           one Playwright file, with the model unreachable
vendor/        the official JSON and Parquet extensions of DuckDB, so that no other host is called
```

No interface framework. No request to another host at run time. The model never sees data, only the schema.

## Results, and how to get them again

40 questions in French, written with their reference queries before the model was run. A question is right when its result is the result of the reference. The table shows the run with the prompt in service.

| Questions | Number | Right, model alone | Right, with checks |
|---|---:|---:|---:|
| Without a trap | 14 | 13 | 14 |
| That meet a trap | 20 | 1 | 17 |
| Total with an answer | 34 | 14 | 31 |

| What | Value | Command |
|---|---|---|
| The table above | from the stored raw answers, no model called | `pnpm run eval` |
| Questions with no answer in the data | 5 of 6 refused by the model; for the last one the query finds nothing and the page says so | same |
| Right queries that the checks broke | 0 of 14, with one needless caution | same |
| Queries that do not run | 1 of 34, counted as wrong | same |
| Wrong answers shown without any alert | 2 of 34 | same |
| First prompt, same 34 questions | 15 right alone, 31 with checks, 2 queries that do not run, 1 wrong answer without alert | same |
| First prompt with the traps written in it | 4 of 20 alone, 13 of 20 with checks, 4 queries that do not run (without the traps: 1, 17 and 2) | same |
| First prompt, gpt-oss-20b on 10 of these questions, with checks | 8 right, 25.0 neurons per question | same |
| First prompt, Gemma 4 26B on the same 10, with checks | 10 right, 13.9 neurons per question | same |
| Size of the traps on the published files | 1.08 to 5.40 times too much | `pnpm traps` |
| Independent check of the Paris numbers, in Python on the raw file | same three numbers | `python scripts/measure_trap.py data/raw/dvf_2025_75.csv` |

**Read this table with care.** The questions, the reference queries and the checks have the same author and use the same definition of a right price. The table measures whether the checks bring the model back to that definition. It says nothing about other data. The structure and unit checks were written after the first scoring; on these 40 questions they change no result. Each question was asked once, at temperature 0. The model was chosen on 10 of the 40 questions.

**A wrong refusal outside these questions.** On 22 December 2026 the live page refused "Combien d'accidents mortels dans le Nord en 2025 ?". The answer is 72. The prompt listed the 12 departments of the sales and did not say that the accident files cover every department. Now each table states its coverage, and the two department columns say how many codes they hold. A test compares this with the files. The 40 questions were then asked again, and the table above shows that second run. The question about the Nord was not added to the 40. The first answers are kept in `eval/raw/gemma-4-26b-a4b-it-prompt-1.jsonl`.

The new prompt is not better on the 40 questions. The total with checks is the same (31) and the model alone loses one (14 instead of 15). One badly written query became right. The truck question became wrong. The variant with the traps, gpt-oss-20b and the stored English answers were not run again: they date from the first prompt.

After the first scoring, one fault was corrected in the comparison: it took month `"01"` for a different value than month `1`. This moved the trap questions from 16 to 17 with checks, and the variant with a warning from 3 to 4 alone and from 11 to 12 with checks. Later, the guard was found to refuse a correct query with a correlated subquery. The fix moved that variant from 12 to 13 with checks and changed nothing for the main prompt. These figures are from the first prompt.

The three questions still wrong with checks: one query is badly written, so the page shows an error. In "people killed in an accident with a truck", the model counts the people in the truck and the pedestrians it hit (102) instead of everybody (416). In "people killed in an accident with a bicycle", it counts the people tied to the bicycle (250) instead of everybody (254). Nothing is repeated, so no check sees it. The checks catch faults of the data, not a misread question.

## Decisions

- **Rules, not a second model.** The checks give the same verdict every time and show their evidence. The price is a contract written by hand for each data set.
- **On the syntax tree.** Aliases, common table expressions, subqueries and joins are followed, which patterns on text cannot do. The price is a pinned DuckDB version.
- **In the browser.** There is no data server and the visitor can repeat everything. The price is about 8 MB of engine and 10 MB of data at the first question.
- **A budget that cannot be overrun.** The Worker reserves a high estimate of the cost before each call and gives back the difference. 3,000 neurons a day and 10 questions per visitor and hour. When the budget is spent, the stored questions still work.
- **No single sale on the page.** DVF may not be used to identify people. Addresses, plots, coordinates and original numbers are removed when the files are built, and the site asks search engines not to index it. One sale, the building of 158 flats, is shown as an example with its price and nothing else.

## Limits

- Four known traps, two data sets, 12 departments, sales of 2024 and 2025, road accidents of 2025. Alsace and Moselle are not in DVF.
- The price of a flat sold with a cellar or a parking space includes them.
- The unit check knows one derived unit, the price per square metre.
- "Killed in an accident with a truck", asked in French or in English, makes the model leave out the people in the other vehicles. No check sees that. The question is not among the suggested ones.
- The model sometimes writes a query that does not run. The page does not try again.
- The model first planned (Qwen3 30B) was removed from Workers AI on 2026-11-20. The one in use may be removed too.
- DuckDB-WASM 1.33.1-dev57.0 is the version that npm marks as latest, and it is a development build.

## Run it

```
pnpm install
pnpm engine          # prepares DuckDB for the browser
pnpm dev             # http://localhost:5184, stored questions only
pnpm test
pnpm build && pnpm e2e
```

The data files are in the repository. To build them again from the source: `pnpm data:fetch && pnpm data:build`.

`pnpm worker:dev` runs the Worker as well. It needs a Cloudflare account and spends real Workers AI neurons.

## Licences

Code: MIT, see [LICENSE](LICENSE). Data (Licence Ouverte 2.0), models, DuckDB and typefaces: see [NOTICE.md](NOTICE.md).
