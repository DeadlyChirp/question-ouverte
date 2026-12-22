/** Follows a column of a query back to the table it comes from, through subqueries and CTEs. Pure. */
import { columnOf, type Column, type Table } from "../contract/index.ts";
import { columnsIn, isAggregate, outputs, places, type Expr, type Node, type Place } from "../sql/ast.ts";

export interface Origin {
  table: Table;
  column: Column;
  /** The node that reads the table itself. */
  base: Node;
  /** True when a subquery on the way already keeps one row per value of the key of the measure. */
  unique: boolean;
}

export function origin(name: string, place: Place, node: Node, root: Node, key?: string): Origin | undefined {
  const column = name.toLowerCase();
  if (place.table) {
    const c = columnOf(place.table, column);
    return c && { table: place.table, column: c, base: node, unique: false };
  }
  const inner = place.node;
  if (!inner || inner.type !== "SELECT_NODE") return undefined;
  const from = places(inner, root);
  const out = outputs(inner).get(column);
  if (!out) {
    // SELECT * passes every column through.
    if (!(inner.select_list ?? []).some((e) => e.class === "STAR")) return undefined;
    for (const p of from) {
      const o = origin(column, p, inner, root, key);
      if (o) return { ...o, unique: o.unique || keepsOne(inner, o.column.of ? key : undefined) };
    }
    return undefined;
  }
  const refs = columnsIn(out);
  if (refs.length !== 1) return undefined;
  const ref = refs[0];
  const plain = out.class === "COLUMN_REF" || (isAggregate(out) && out.children?.[0] === ref);
  if (!plain) return undefined;
  const names = ref.column_names!;
  const col = names[names.length - 1];
  for (const p of from) {
    if (names.length > 1 && p.alias.toLowerCase() !== names[names.length - 2].toLowerCase()) continue;
    const o = origin(col, p, inner, root, key);
    if (o) return { ...o, unique: o.unique || keepsOne(inner, key) };
  }
  return undefined;
}

/** One row per value of `key`: grouped by it, or DISTINCT ON it. */
function keepsOne(node: Node, key: string | undefined): boolean {
  if (!key) return false;
  const isKey = (e: Expr): boolean => e.class === "COLUMN_REF" && e.column_names![e.column_names!.length - 1].toLowerCase() === key;
  const groups = groupsOf(node);
  if (groups.length > 0 && groups.some(isKey)) return groups.every((g) => isKey(g) || columnsIn(g).length <= 1);
  return node.modifiers.some((m) => m.type === "DISTINCT_MODIFIER" && (m.distinct_on_targets ?? []).length === 1 && (m.distinct_on_targets ?? []).every(isKey));
}

/** GROUP BY expressions with positions (GROUP BY 1), aliases and GROUP BY ALL resolved. */
export function groupsOf(node: Node): Expr[] {
  const list = node.select_list ?? [];
  if (node.aggregate_handling === "FORCE_AGGREGATES") return list.filter((e) => !hasAggregate(e));
  const names = outputs(node);
  return (node.group_expressions ?? []).map((g) => {
    if (g.class === "CONSTANT" && typeof g.value?.value === "number") return list[g.value.value - 1] ?? g;
    if (g.class === "COLUMN_REF" && g.column_names!.length === 1) {
      const e = names.get(g.column_names![0].toLowerCase());
      if (e && e.class !== "COLUMN_REF" && !hasAggregate(e)) return e;
    }
    return g;
  });
}
const hasAggregate = (e: Expr): boolean => isAggregate(e) || [...(e.children ?? []), e.left, e.right, e.child].some((x) => x && hasAggregate(x));
