/** DuckDB in a worker of the page, from this site's own files. Nothing the visitor asks leaves the browser through here. */
import { AsyncDuckDB, VoidLogger, type AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import files from "../data/engine.json";
import manifest from "../data/manifest.json";
import type { Engine, Row } from "../core/sql/ast.ts";

export type Progress = (loaded: number, total: number) => void;

/** Reads a file with progress, and unpacks it when it is gzipped and the server did not do it already. */
export async function fetchBytes(url: string, onBytes?: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
  const reader = res.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    onBytes?.(value.byteLength);
  }
  const blob = new Blob(parts);
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const zipped = head[0] === 0x1f && head[1] === 0x8b;
  const plain = zipped ? new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))) : new Response(blob);
  return new Uint8Array(await plain.arrayBuffer());
}

/** Turns an Arrow row into plain values: numbers, strings, booleans, ISO dates. */
function plain(row: Record<string, unknown>, dates: Set<string>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === "bigint" ? Number(v) : dates.has(k) && typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : v;
  return out;
}

export class Duck implements Engine {
  private readonly db: AsyncDuckDB;
  private readonly con: AsyncDuckDBConnection;
  private readonly loaded = new Set<string>();
  private constructor(db: AsyncDuckDB, con: AsyncDuckDBConnection) {
    this.db = db;
    this.con = con;
  }

  static async start(onProgress?: Progress): Promise<Duck> {
    if (typeof WebAssembly !== "object" || typeof DecompressionStream !== "function" || typeof Worker !== "function") throw new Error("unsupported");
    let got = 0;
    const wasm = await fetchBytes(files.wasm, (n) => onProgress?.(Math.min((got += n), files.bytes), files.bytes));
    const worker = new Worker(files.worker);
    const db = new AsyncDuckDB(new VoidLogger(), worker);
    const url = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
    await db.instantiate(url);
    URL.revokeObjectURL(url);
    await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true, castTimestampToDate: true } });
    const con = await db.connect();
    await con.query(`SET custom_extension_repository = '${location.origin}/engine/ext'`);
    for (const s of SAFE) await con.query(s);
    return new Duck(db, con);
  }

  /** Loads the tables named, and gives the bytes read so far. */
  async load(names: string[], onProgress?: Progress): Promise<void> {
    const wanted = manifest.fichiers.filter((f) => names.includes(f.file.replace(".parquet", "")) && !this.loaded.has(f.file));
    const total = wanted.reduce((a, f) => a + f.bytes, 0);
    let got = 0;
    for (const f of wanted) {
      const bytes = await fetchBytes(`/data/${f.file}`, (n) => onProgress?.((got += n), total));
      await this.db.registerFileBuffer(f.file, bytes);
      this.loaded.add(f.file);
    }
    for (const table of new Set(wanted.map((f) => f.table))) {
      const list = manifest.fichiers.filter((f) => f.table === table && this.loaded.has(f.file)).map((f) => `'${f.file}'`);
      await this.con.query(`CREATE OR REPLACE VIEW ${table} AS SELECT * FROM read_parquet([${list.join(", ")}])`);
    }
  }

  async run(sql: string): Promise<Row[]> {
    const t = await this.con.query(sql);
    const dates = new Set(t.schema.fields.filter((f) => /^(Date|Timestamp)/.test(String(f.type))).map((f) => f.name));
    return t.toArray().map((r: { toJSON(): Record<string, unknown> }) => plain(r.toJSON(), dates));
  }
}
/** Two extensions, from this site. After them, a query that needs another one fails instead of calling a third party. */
const SAFE = ["LOAD json", "LOAD parquet", "SET autoinstall_known_extensions = false", "SET autoload_known_extensions = false"];

export const DVF_FILES = manifest.fichiers.filter((f) => f.table === "dvf").map((f) => f.file.replace(".parquet", ""));
export const ACCIDENT_FILES = manifest.fichiers.filter((f) => f.table !== "dvf").map((f) => f.file.replace(".parquet", ""));
