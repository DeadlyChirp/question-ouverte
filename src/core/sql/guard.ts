/** Decides whether a query written by a model may run in the visitor's browser. Works from a closed list: what is not named here is refused. */
import { tableOf } from "../contract/index.ts";
import { aggregatesIn, around, columnsIn, eachExpr, expressionsOf, flat, isAggregated, name, outputs, parse, places, placeOf, selects, type Engine, type Expr, type Node } from "./ast.ts";

export type Refusal = "syntax" | "table" | "function" | "column" | "listing";
export class Forbidden extends Error {
  readonly why: Refusal;
  readonly detail: string;
  constructor(why: Refusal, detail: string) {
    super(`${why}: ${detail}`);
    this.why = why;
    this.detail = detail;
  }
}

const FUNCTIONS = new Set(
  `avg mean sum median quantile_cont quantile_disc quantile approx_quantile stddev stddev_samp stddev_pop mode min max count count_star any_value first last arg_max arg_min count_if bool_or bool_and
   + - * / % // ** ^ || round floor ceil ceiling abs sqrt ln log power greatest least coalesce nullif ifnull if
   year month day quarter week dayofweek isodow weekday dayname monthname date_part date_trunc strftime make_date date_diff datediff
   lower upper trim ltrim rtrim length left right substr substring replace concat contains starts_with prefix suffix strip_accents split_part regexp_matches regexp_replace regexp_extract
   ~~ !~~ ~~* !~~* like_escape not_like_escape ilike_escape row_number rank dense_rank ntile lag lead percent_rank row struct_pack list_value`.split(/\s+/),
);
const SOURCES = new Set(["BASE_TABLE", "SUBQUERY", "JOIN", "EMPTY"]);
const NODES = new Set(["SELECT_NODE", "SET_OPERATION_NODE", "CTE_NODE"]);

export async function guard(engine: Engine, sql: string): Promise<Node> {
  if (sql.length > 4000) throw new Forbidden("syntax", "too long");
  let root: Node;
  try {
    root = await parse(engine, sql.trim().replace(/;\s*$/, ""));
  } catch (e) {
    throw new Forbidden("syntax", (e as Error).message.slice(0, 200));
  }
  inspect(root);
  for (const n of selects(root)) {
    const from = places(n, root);
    for (const p of from) if (!p.table && !p.node) throw new Forbidden("table", p.source.table_name ?? p.source.type);
    for (const e of expressionsOf(n)) {
      eachExpr(e, (x) => {
        if ((x.class === "FUNCTION" || x.class === "WINDOW") && !FUNCTIONS.has(name(x))) throw new Forbidden("function", name(x));
      });
      // A bare column that none of the known tables has: caught here, with its name, instead of an engine message.
      // A subquery inside an expression also sees the tables of the queries around it.
      const seen = [...from, ...around(n, root).flatMap((o) => places(o, root))];
      if (from.length && seen.every((p) => p.table))
        for (const ref of columnsIn(e)) {
          const label = ref.column_names![ref.column_names!.length - 1].toLowerCase();
          if (!placeOf(ref, seen)?.place.table?.columns.some((c) => c.name === label) && !outputs(n).has(label)) throw new Forbidden("column", ref.column_names!.join("."));
        }
    }
  }
  noListing(root);
  return root;
}

/** Any table function (read_csv, read_text, glob...) shows up as a source type or node type that is not in the lists. */
function inspect(tree: unknown): void {
  if (Array.isArray(tree)) return tree.forEach(inspect);
  if (!tree || typeof tree !== "object") return;
  const o = tree as Record<string, unknown>;
  if ("from_table" in o) for (const s of flatAny(o.from_table)) if (!SOURCES.has(s)) throw new Forbidden("function", s);
  if ("cte_map" in o && typeof o.type === "string" && !NODES.has(o.type)) throw new Forbidden("syntax", o.type);
  if (o.type === "BASE_TABLE" && (o.schema_name || o.catalog_name)) throw new Forbidden("table", `${o.schema_name}.${o.table_name}`);
  Object.values(o).forEach(inspect);
}
function flatAny(s: unknown): string[] {
  const x = s as { type?: string; left?: unknown; right?: unknown } | null;
  if (!x?.type) return [];
  return x.type === "JOIN" ? [x.type, ...flatAny(x.left), ...flatAny(x.right)] : [x.type];
}

/**
 * The terms of use of DVF forbid anything that helps to identify a person. The page therefore shows no single sale:
 * a query on dvf must aggregate, and must not group by sale at its last level.
 */
function noListing(root: Node): void {
  const last = root;
  if (last.type !== "SELECT_NODE") return;
  const usesDvf = selects(root).some((n) => flat(n.from_table).some((s) => tableOf(s.table_name ?? "")?.name === "dvf"));
  if (!usesDvf) return;
  const plain = (e: Expr): boolean => columnsIn(e).some((c) => c.column_names![c.column_names!.length - 1].toLowerCase() === "id_mutation") && aggregatesIn(e).length === 0;
  const grouped = last.group_expressions ?? [];
  if ((last.select_list ?? []).some(plain) || grouped.some(plain)) throw new Forbidden("listing", "id_mutation");
  if (isAggregated(last)) return;
  // A last level that only sorts or rounds the result of an aggregated subquery is fine.
  const from = places(last, root);
  if (from.length && from.every((p) => p.node && isAggregated(p.node) && !(p.node.group_expressions ?? []).some(plain))) return;
  throw new Forbidden("listing", "no aggregate");
}
