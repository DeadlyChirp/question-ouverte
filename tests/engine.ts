/** The same DuckDB-WASM build as the page, in Node, for the tests and the evaluation. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { Engine, Row } from "../src/core/sql/ast.ts";

const require = createRequire(import.meta.url);
const dist = require.resolve("@duckdb/duckdb-wasm").replace(/[^\\/]+$/, "");

/**
 * In Node, DuckDB-WASM reads extensions from a folder of the home directory. Point it at the vendored ones instead.
 * Test files run in parallel, and a copy over a file that another one is reading fails (EBUSY, or half a file).
 * So the folder is filled under another name and appears in one step, complete. It is never written again.
 */
function offlineExtensions(): void {
  const home = resolve("node_modules/.cache/duckdb-home-1.5.4");
  if (!existsSync(home)) {
    mkdirSync("node_modules/.cache", { recursive: true });
    const draft = mkdtempSync(resolve("node_modules/.cache/duckdb-draft-"));
    cpSync("vendor/duckdb-1.5.4-wasm_eh", `${draft}/.duckdb/extensions/extensions.duckdb.org/v1.5.4/wasm_eh`, { recursive: true });
    try {
      renameSync(draft, home);
    } catch (e) {
      rmSync(draft, { recursive: true, force: true });
      if (!existsSync(home)) throw e; // Another test file was faster: use its folder.
    }
  }
  process.env.HOME = process.env.USERPROFILE = home;
}

export interface NodeEngine extends Engine {
  exec(sql: string): Promise<void>;
}

export async function openEngine(): Promise<NodeEngine> {
  offlineExtensions();
  const d = require(`${dist}duckdb-node-blocking.cjs`) as typeof import("@duckdb/duckdb-wasm/blocking");
  const bundle = { mainModule: `${dist}duckdb-eh.wasm`, mainWorker: "" };
  const db = await d.createDuckDB({ mvp: bundle, eh: bundle }, new d.VoidLogger(), d.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true, castTimestampToDate: true } });
  const con = db.connect();
  const run = async (sql: string): Promise<Row[]> => {
    const t = con.query(sql);
    const dates = new Set(t.schema.fields.filter((f) => /^(Date|Timestamp)/.test(String(f.type))).map((f) => f.name));
    return t.toArray().map((r) => Object.fromEntries(Object.entries(r.toJSON() as Record<string, unknown>).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : dates.has(k) && typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : v])));
  };
  await run("LOAD json");
  await run("LOAD parquet");
  await run("SET autoinstall_known_extensions = false");
  await run("SET autoload_known_extensions = false");
  const engine: NodeEngine & { db: typeof db } = { run, exec: async (sql) => void (await run(sql)), db };
  return engine;
}

/** Loads the published Parquet files, exactly as the page does. */
export async function openPublished(): Promise<NodeEngine> {
  const engine = (await openEngine()) as NodeEngine & { db: { registerFileBuffer(name: string, bytes: Uint8Array): void } };
  const dir = "public/data";
  if (!existsSync(dir)) throw new Error("run `pnpm data:build` first");
  const files = readdirSync(dir).filter((f) => f.endsWith(".parquet"));
  for (const f of files) engine.db.registerFileBuffer(f, new Uint8Array(readFileSync(`${dir}/${f}`)));
  const dvf = files.filter((f) => f.startsWith("dvf-")).map((f) => `'${f}'`);
  await engine.exec(`CREATE VIEW dvf AS SELECT * FROM read_parquet([${dvf.join(", ")}])`);
  for (const f of files.filter((x) => !x.startsWith("dvf-"))) await engine.exec(`CREATE VIEW ${f.replace(".parquet", "")} AS SELECT * FROM read_parquet('${f}')`);
  return engine;
}
