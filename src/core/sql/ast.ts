/**
 * The syntax tree is DuckDB's own (json_serialize_sql), so the checks read exactly what the engine will run.
 * Only the parts the checks need are typed; everything else is carried along untouched.
 */
import { tableOf, type Table } from "../contract/index.ts";

export type Row = Record<string, unknown>;

/** What the core needs from an engine. The browser and the tests both provide it with DuckDB-WASM. */
export interface Engine {
  run(sql: string): Promise<Row[]>;
}

export interface Expr {
  class: string;
  type: string;
  alias?: string;
  query_location?: number;
  function_name?: string;
  column_names?: string[];
  children?: Expr[];
  left?: Expr;
  right?: Expr;
  child?: Expr;
  filter?: Expr | null;
  distinct?: boolean;
  is_operator?: boolean;
  subquery?: Query;
  value?: { value?: unknown; is_null?: boolean };
  case_checks?: { when_expr: Expr; then_expr: Expr }[];
  else_expr?: Expr;
  [k: string]: unknown;
}
export interface Source {
  type: string;
  alias: string;
  table_name?: string;
  schema_name?: string;
  left?: Source;
  right?: Source;
  condition?: Expr | null;
  subquery?: Query;
  [k: string]: unknown;
}
export interface Query {
  node: Node;
  [k: string]: unknown;
}
export interface Modifier {
  type: string;
  orders?: { expression: Expr; type: string; null_order: string }[];
  distinct_on_targets?: Expr[];
  limit?: Expr | null;
  [k: string]: unknown;
}
export interface Node {
  type: string;
  modifiers: Modifier[];
  cte_map: { map: { key: string; value: { query: Query; [k: string]: unknown } }[] };
  select_list?: Expr[];
  from_table?: Source;
  where_clause?: Expr | null;
  group_expressions?: Expr[];
  group_sets?: number[][];
  having?: Expr | null;
  qualify?: Expr | null;
  left?: Node;
  right?: Node;
  children?: Node[];
  [k: string]: unknown;
}

const quote = (s: string): string => `'${s.replaceAll("'", "''")}'`;

export class NotSelect extends Error {}

/** Parses one SELECT. Anything else (several statements, DDL, a syntax error) is refused. */
export async function parse(engine: Engine, sql: string): Promise<Node> {
  const [row] = await engine.run(`SELECT json_serialize_sql(${quote(sql)})::VARCHAR AS tree`);
  const tree = JSON.parse(String(row.tree)) as { error: boolean; error_message?: string; statements?: { node: Node }[] };
  if (tree.error || !tree.statements) throw new NotSelect(tree.error_message ?? "not a SELECT");
  if (tree.statements.length !== 1) throw new NotSelect("one statement only");
  return tree.statements[0].node;
}

/** Writes a tree back to SQL. */
export async function print(engine: Engine, node: Node): Promise<string> {
  // Positions in the old text mean nothing in a rewritten tree, and "no position" is a 64-bit number that JavaScript cannot carry.
  const tree = JSON.stringify({ error: false, statements: [{ node, named_param_map: [] }] }, (k, v: unknown) => (k === "query_location" ? 0 : v));
  const [row] = await engine.run(`SELECT json_deserialize_sql(${quote(tree)}::JSON) AS sql`);
  return String(row.sql);
}

export const copy = <T>(x: T): T => structuredClone(x);

/** Every SELECT node of the tree, inner ones first, with the CTE names visible from it. */
export function selects(root: Node): Node[] {
  const out: Node[] = [];
  eachNode(root, (n) => {
    if (n.type === "SELECT_NODE") out.push(n);
  });
  return out;
}

function eachNode(node: Node, visit: (n: Node) => void): void {
  for (const c of node.cte_map?.map ?? []) eachNode(c.value.query.node, visit);
  if (node.left) eachNode(node.left, visit);
  if (node.right) eachNode(node.right, visit);
  for (const c of node.children ?? []) eachNode(c, visit);
  if (node.from_table) for (const s of flat(node.from_table)) if (s.subquery) eachNode(s.subquery.node, visit);
  for (const e of expressionsOf(node)) eachExpr(e, (x) => x.subquery && eachNode(x.subquery.node, visit));
  visit(node);
}

/** The tables and subqueries of a FROM clause, joins flattened. */
export function flat(source: Source | undefined): Source[] {
  if (!source || source.type === "EMPTY") return [];
  if (source.type === "JOIN") return [...flat(source.left), ...flat(source.right)];
  return [source];
}

/** Every expression written directly in this node. */
export function expressionsOf(node: Node): Expr[] {
  const out: Expr[] = [...(node.select_list ?? []), ...(node.group_expressions ?? [])];
  for (const e of [node.where_clause, node.having, node.qualify]) if (e) out.push(e);
  for (const m of node.modifiers ?? []) {
    for (const o of m.orders ?? []) out.push(o.expression);
    out.push(...(m.distinct_on_targets ?? []));
    if (m.limit) out.push(m.limit);
  }
  const joins = (s: Source | undefined): void => {
    if (s?.type !== "JOIN") return;
    if (s.condition) out.push(s.condition);
    joins(s.left);
    joins(s.right);
  };
  joins(node.from_table);
  return out;
}

/** Visits an expression and its children. Stops at subqueries, which are nodes of their own. */
export function eachExpr(e: Expr, visit: (e: Expr) => void): void {
  visit(e);
  for (const v of Object.values(e)) {
    if (Array.isArray(v)) {
      for (const x of v) {
        if (!x || typeof x !== "object") continue;
        if ("class" in x) eachExpr(x as Expr, visit);
        else for (const y of Object.values(x as object)) if (y && typeof y === "object" && "class" in y) eachExpr(y as Expr, visit);
      }
    } else if (v && typeof v === "object" && "class" in v) eachExpr(v as Expr, visit);
    else if (v && typeof v === "object" && "orders" in v) for (const o of (v as { orders: { expression: Expr }[] }).orders) eachExpr(o.expression, visit);
  }
}

export const columnsIn = (e: Expr): Expr[] => {
  const out: Expr[] = [];
  eachExpr(e, (x) => x.class === "COLUMN_REF" && out.push(x));
  return out;
};

/** Averages change when a row is repeated; the largest value does not. */
export const REPEAT_SENSITIVE = new Set(["avg", "mean", "sum", "median", "quantile_cont", "quantile_disc", "quantile", "approx_quantile", "stddev", "stddev_samp", "stddev_pop", "mode"]);
const OTHER_AGGREGATES = new Set(["min", "max", "count", "count_star", "any_value", "first", "last", "arg_max", "arg_min", "count_if", "bool_or", "bool_and"]);
export const isAggregate = (e: Expr): boolean => e.class === "FUNCTION" && (REPEAT_SENSITIVE.has(name(e)) || OTHER_AGGREGATES.has(name(e)));
export const name = (e: Expr): string => (e.function_name ?? "").toLowerCase();

export const aggregatesIn = (e: Expr): Expr[] => {
  const out: Expr[] = [];
  eachExpr(e, (x) => isAggregate(x) && out.push(x));
  return out;
};
export const isAggregated = (n: Node): boolean => (n.group_expressions?.length ?? 0) > 0 || (n.select_list ?? []).some((e) => aggregatesIn(e).length > 0);

export interface Place {
  source: Source;
  alias: string;
  table?: Table;
  /** The node a derived table or a CTE comes from. */
  node?: Node;
}

/** Where a node reads from, with CTE names resolved. */
export function places(node: Node, root: Node): Place[] {
  const ctes = new Map<string, Node>();
  eachNode(root, (n) => {
    for (const c of n.cte_map?.map ?? []) ctes.set(c.key.toLowerCase(), c.value.query.node);
  });
  return flat(node.from_table).map((source): Place => {
    if (source.subquery) return { source, alias: source.alias, node: source.subquery.node };
    const cte = ctes.get((source.table_name ?? "").toLowerCase());
    const alias = source.alias || source.table_name || "";
    return cte ? { source, alias, node: cte } : { source, alias, table: tableOf(source.table_name ?? "") };
  });
}

/** Finds the table a column reference points to. */
export function placeOf(ref: Expr, from: Place[]): { place: Place; column: string } | undefined {
  const names = ref.column_names ?? [];
  const column = names[names.length - 1]?.toLowerCase();
  if (!column) return undefined;
  if (names.length > 1) {
    const alias = names[names.length - 2].toLowerCase();
    const place = from.find((p) => p.alias.toLowerCase() === alias);
    return place && { place, column };
  }
  const place = from.find((p) => (p.table ? p.table.columns.some((c) => c.name === column) : outputs(p.node).has(column)));
  return place && { place, column };
}

/** The columns a derived table gives, by name. */
export function outputs(node: Node | undefined): Map<string, Expr> {
  const out = new Map<string, Expr>();
  for (const e of node?.select_list ?? []) {
    const label = e.alias || (e.class === "COLUMN_REF" ? e.column_names![e.column_names!.length - 1] : "");
    if (label) out.set(label.toLowerCase(), e);
  }
  return out;
}

/** Replaces an expression in place, so that every parent keeps pointing to it. */
export function become(target: Expr, source: Expr): void {
  const alias = target.alias;
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, copy(source));
  target.alias = alias ?? "";
}

/** The queries that hold this one inside one of their expressions: EXISTS (...), IN (...), (SELECT ...). */
export function around(node: Node, root: Node): Node[] {
  return selects(root).filter((outer) => {
    let holds = false;
    for (const e of expressionsOf(outer)) eachExpr(e, (x) => void (holds ||= Boolean(x.subquery && selects(x.subquery.node).includes(node))));
    return holds;
  });
}
