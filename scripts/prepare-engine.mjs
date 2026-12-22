// Puts DuckDB-WASM in public/engine so that the page asks nobody else for it.
// The raw wasm (35.9 MB) is above the 25 MiB limit per file of Workers static assets: it is shipped gzipped and unpacked by the browser.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const from = "node_modules/@duckdb/duckdb-wasm/dist";
const { version } = JSON.parse(readFileSync("node_modules/@duckdb/duckdb-wasm/package.json", "utf8"));
const out = "public/engine";
mkdirSync(out, { recursive: true });
const target = `${out}/duckdb-eh-${version}.wasm.gz`;
if (!existsSync(target)) writeFileSync(target, gzipSync(readFileSync(`${from}/duckdb-eh.wasm`), { level: 9 }));
copyFileSync(`${from}/duckdb-browser-eh.worker.js`, `${out}/duckdb-worker-${version}.js`);
// The two official extensions the page needs (reading Parquet, reading a query as a tree), vendored so that no third party is called.
const EXT = "1.5.4";
const ext = `${out}/ext/v${EXT}/wasm_eh`;
mkdirSync(ext, { recursive: true });
for (const e of ["json", "parquet"]) copyFileSync(`vendor/duckdb-${EXT}-wasm_eh/${e}.duckdb_extension.wasm`, `${ext}/${e}.duckdb_extension.wasm`);
writeFileSync("src/data/engine.json", JSON.stringify({ version, wasm: `/engine/duckdb-eh-${version}.wasm.gz`, worker: `/engine/duckdb-worker-${version}.js`, bytes: statSync(target).size }, null, 2) + "\n");
console.log(target, statSync(target).size);
