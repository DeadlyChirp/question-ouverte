/**
 * Does the unit announced to the reader match the calculation?
 * A price per square metre needs a price divided by a surface somewhere in the tree. A price divided by a surface needs to be announced as such.
 * No probe: the tree is enough.
 */
import { columnOf } from "../contract/index.ts";
import { eachExpr, expressionsOf, name, outputs, placeOf, places, selects, type Expr, type Node } from "../sql/ast.ts";
import { plainText } from "./repetition.ts";
import type { Context, Verdict } from "./types.ts";

const AREA = "(?:m2|m²|metres? carres?|square met(?:re|er)s?|sqm)";
const PER_AREA = new RegExp(`(?:€|\\beur(?:os?)?)\\s*(?:/|par|per|au|a)\\s*${AREA}|\\b(?:au|par|du|le|per|each|a)\\s+${AREA}`);
const PRICE_NAME = /(?:prix|price|eur|valeur|cost|cout).*(?:m2|sqm|metre|meter)/;

/** « €/m² », « prix au mètre carré », « price per square metre ». A plain surface (« 50 m² ») does not count. */
export const perArea = (text: string | undefined): boolean => PER_AREA.test(plainText(text ?? ""));

type Kind = "price" | "surface";

/** Goes from a column of a query to what it stands for: a column of a file, or an expression of a subquery. */
function follow(ref: Expr, node: Node, root: Node): { kind?: Kind; inner?: { e: Expr; node: Node } } {
  const column = ref.column_names!.at(-1)!.toLowerCase();
  const from = places(node, root);
  const at = placeOf(ref, from);
  if (at?.place.table) {
    const c = columnOf(at.place.table, column);
    return { kind: c?.measure?.shared ? "price" : column.startsWith("surface_") ? "surface" : undefined };
  }
  const named = at?.place.node && outputs(at.place.node).get(column);
  if (named) return { inner: { e: named, node: at.place.node! } };
  // SELECT * passes the columns through.
  for (const p of from) if (p.node?.type === "SELECT_NODE" && (p.node.select_list ?? []).some((e) => e.class === "STAR")) {
    const r = follow({ ...ref, column_names: [column] }, p.node, root);
    if (r.kind || r.inner) return r;
  }
  // DuckDB lets a column use the alias of another one of the same SELECT.
  const alias = outputs(node).get(column);
  return alias && alias !== ref && alias.class !== "COLUMN_REF" ? { inner: { e: alias, node } } : {};
}

function reads(e: Expr, node: Node, root: Node, depth = 0): Set<Kind> {
  const out = new Set<Kind>();
  if (depth > 12) return out;
  eachExpr(e, (x) => {
    if (x.class === "COLUMN_REF") {
      const f = follow(x, node, root);
      if (f.kind) out.add(f.kind);
      if (f.inner) for (const k of reads(f.inner.e, f.inner.node, root, depth + 1)) out.add(k);
    }
    const sub = x.subquery?.node;
    if (sub) for (const s of sub.select_list ?? []) for (const k of reads(s, sub, root, depth + 1)) out.add(k);
  });
  return out;
}

/** Is a price divided by a surface to obtain this expression? */
function quotient(e: Expr, node: Node, root: Node, depth = 0): boolean {
  if (depth > 12) return false;
  let found = false;
  eachExpr(e, (x) => {
    if (found) return;
    if (x.class === "FUNCTION" && ["/", "//", "divide"].includes(name(x)) && x.children?.length === 2) {
      const [top, bottom] = x.children.map((c) => reads(c, node, root));
      if (top.has("price") && !top.has("surface") && bottom.has("surface")) return void (found = true);
    }
    if (x.class === "COLUMN_REF") {
      const { inner } = follow(x, node, root);
      if (inner) found = quotient(inner.e, inner.node, root, depth + 1);
    }
    const sub = x.subquery?.node;
    if (sub) found ||= (sub.select_list ?? []).some((s) => quotient(s, sub, root, depth + 1));
  });
  return found;
}

/** The SELECT nodes whose rows the reader sees: one, or several glued together by UNION. */
const shown = (n: Node | undefined): Node[] => (!n ? [] : n.type === "SELECT_NODE" ? [n] : [...shown(n.left), ...shown(n.right), ...(n.children ?? []).flatMap(shown)]);

export function checkUnit(ctx: Context): Verdict {
  const { root, said } = ctx;
  const tops = shown(root);
  const divided = tops.some((n) => (n.select_list ?? []).some((e) => quotient(e, n, root)));
  const anywhere = divided || selects(root).some((n) => expressionsOf(n).some((e) => quotient(e, n, root)));
  const column = tops.some((n) => [...outputs(n).keys()].some((k) => PRICE_NAME.test(plainText(k))));
  const unit = perArea(said?.unite);
  const text = [said?.phrase, said?.hypothese, ctx.question].some(perArea);
  const facts = { unit: said?.unite?.trim() || null };
  // The unit sits next to the figure, so the figure itself must be a quotient. A sentence may speak of the ranking only.
  if (((unit || column) && !divided) || (text && !anywhere)) return { id: "unite", status: "fail", facts: { ...facts, cause: "absent" } };
  if (divided && said && !unit && !text) return { id: "unite", status: "fail", facts: { ...facts, cause: "hidden" } };
  return { id: "unite", status: divided ? "ok" : "skip", facts: { ...facts, cause: null } };
}
