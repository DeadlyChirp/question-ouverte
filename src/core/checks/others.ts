/** Checks that warn: rows lost, size, extreme values, period, order of magnitude. */
import { PERIOD } from "../contract/index.ts";
import { aggregatesIn, columnsIn, copy, flat, isAggregated, name, parse, placeOf, places, print, selects, type Expr, type Node, type Row } from "../sql/ast.ts";
import { alone, suspects } from "./repetition.ts";
import { groupsOf, origin } from "./trace.ts";
import type { Context, Verdict } from "./types.ts";

export const FEW = 30;
export const LOST = 0.05;
/** Mean and median further apart than this, or one unit above this share of the sum: said next to the answer. */
export const SKEW = 0.25;
export const HEAVY = 0.05;

/** The node that aggregates and whose rows the visitor sees. */
const shownNode = (root: Node): Node | undefined => (root.type === "SELECT_NODE" && isAggregated(root) ? root : undefined);

async function probe(ctx: Context, node: Node, list: string, where?: string): Promise<{ sql: string; row: Row }> {
  const n = alone(node, ctx.root);
  n.select_list = (await parse(ctx.engine, `SELECT ${list}`)).select_list;
  n.group_expressions = [];
  n.group_sets = [];
  n.aggregate_handling = "STANDARD_HANDLING";
  if (where) n.where_clause = (await parse(ctx.engine, `SELECT 1 WHERE ${where}`)).where_clause;
  const sql = await print(ctx.engine, n);
  return { sql, row: (await ctx.engine.run(sql))[0] };
}

/** Text of an expression, as DuckDB writes it. */
export async function textOf(ctx: Context, e: Expr): Promise<string> {
  const n = await parse(ctx.engine, "SELECT 1");
  n.select_list = [{ ...copy(e), alias: "" }];
  return (await print(ctx.engine, n)).replace(/^SELECT\s+/i, "");
}

/** The first average or sum of a measure, in the node that computes it. */
function mainMeasure(root: Node): { node: Node; call: Expr; plausible: [number, number]; bare: boolean } | undefined {
  for (const node of [...selects(root)].reverse()) {
    const from = places(node, root);
    for (const item of node.select_list ?? [])
      for (const call of aggregatesIn(item)) {
        if (name(call).startsWith("count")) continue;
        for (const c of columnsIn(call)) {
          const o = from.map((p) => origin(c.column_names!.at(-1)!, p, node, root)).find(Boolean);
          if (o?.column.measure) return { node, call, plausible: o.column.measure.plausible, bare: item === call && call.children?.[0]?.class === "COLUMN_REF" };
        }
      }
  }
  return undefined;
}

/** Rows without the measured value, and units that a join leaves out. */
export async function checkLost(ctx: Context): Promise<Verdict> {
  const m = mainMeasure(ctx.root);
  if (m) {
    const { sql, row } = await probe(ctx, m.node, `count(*) AS lignes, count(${await textOf(ctx, m.call.children![0])}) AS remplies`);
    const rows = Number(row.lignes);
    const lost = rows - Number(row.remplies);
    return { id: "perdues", status: rows > 0 && lost / rows > LOST ? "warn" : "ok", facts: { rows, lost, cause: "null" }, probe: sql };
  }
  const s = suspects(ctx.root, ctx.question).find((x) => x.kind === "count" && x.key) ?? undefined;
  const node = s?.node ?? shownNode(ctx.root);
  if (node?.from_table?.type === "JOIN") {
    const from = places(node, ctx.root);
    const main = from.find((p) => p.table && ctx.question && p.table.entity && ENTITY_KEY[p.table.entity]) ?? from.find((p) => p.table);
    const key = main?.table && ENTITY_KEY[main.table.entity ?? ""];
    if (main && key) {
      const { sql, row } = await probe(ctx, node, `count(DISTINCT ${main.alias}.${key}) AS gardes`, "true");
      const [all] = await ctx.engine.run(`SELECT count(DISTINCT ${key}) AS n FROM ${main.table!.name}`);
      const rows = Number(all.n);
      const lost = Math.max(0, rows - Number(row.gardes));
      return { id: "perdues", status: rows > 0 && lost / rows > LOST ? "warn" : "ok", facts: { rows, lost, cause: "join", entity: main.table!.entity }, probe: sql };
    }
  }
  return { id: "perdues", status: "ok", facts: { rows: null, lost: 0, cause: "none" } };
}
const ENTITY_KEY: Record<string, string> = { usager: "id_usager", vehicule: "id_vehicule", accident: "num_acc" };

/** How many sales, people or accidents stand behind each figure. Adds the count to the query itself. */
export async function withUnits(ctx: Context): Promise<{ sql: string; key: string; entity: string } | undefined> {
  const node = shownNode(ctx.root);
  if (!node || node.modifiers.some((m) => m.type === "DISTINCT_MODIFIER")) return undefined;
  const from = places(node, ctx.root);
  for (const [entity, key] of [["vente", "id_mutation"], ["usager", "id_usager"], ["vehicule", "id_vehicule"], ["accident", "num_acc"]] as const) {
    // A row of people is counted in people, a row of accidents in accidents.
    const place = from.find((p) => origin(key, p, node, ctx.root));
    if (!place) continue;
    if (entity !== "vente" && !from.some((p) => p.table?.entity === entity)) continue;
    const root = copy(ctx.root);
    // Units without the measured value are not behind the figure.
    const m = mainMeasure(ctx.root);
    const filled = m?.node === node ? ` FILTER (WHERE ${await textOf(ctx, m.call.children![0])} IS NOT NULL)` : "";
    const count = (await parse(ctx.engine, `SELECT count(DISTINCT ${from.length > 1 ? `${place.alias}.` : ""}${key})${filled} AS _n`)).select_list![0];
    root.select_list!.push(count);
    return { sql: await print(ctx.engine, root), key, entity };
  }
  return undefined;
}

export function checkSize(rows: Row[], entity: string | undefined): Verdict {
  const sizes = rows.map((r) => Number(r._n)).filter((n) => Number.isFinite(n));
  if (!sizes.length || !entity) return { id: "taille", status: "skip", facts: {} };
  const smallest = Math.min(...sizes);
  const few = sizes.filter((n) => n < FEW).length;
  return { id: "taille", status: few ? "warn" : "ok", facts: { smallest, few, groups: sizes.length, entity, limit: FEW } };
}

/** Mean against median, and the weight of the largest value. Only for an average without groups. */
export async function checkExtremes(ctx: Context): Promise<Verdict> {
  const m = mainMeasure(ctx.root);
  if (!m || !["avg", "mean", "sum"].includes(name(m.call)) || groupsOf(m.node).length) return { id: "extremes", status: "skip", facts: {} };
  const x = await textOf(ctx, m.call.children![0]);
  const { sql, row } = await probe(ctx, m.node, `avg(${x}) AS moyenne, median(${x}) AS mediane, max(${x}) / sum(${x}) AS part_du_plus_grand`);
  const mean = Number(row.moyenne);
  const median = Number(row.mediane);
  const share = Number(row.part_du_plus_grand);
  const mode = name(m.call) === "sum" ? "sum" : "avg";
  const odd = share > HEAVY || (mode === "avg" && Math.abs(mean / median - 1) > SKEW);
  return { id: "extremes", status: odd ? "warn" : "ok", facts: { mean, median, share, mode }, probe: sql };
}

/** The dates really read, and the years the question names. */
export async function checkPeriod(ctx: Context): Promise<Verdict> {
  const names = selects(ctx.root).flatMap((n) => flat(n.from_table).map((s) => (s.table_name ?? "").toLowerCase()));
  const dvf = names.includes("dvf");
  const cover = dvf ? PERIOD.dvf : PERIOD.accidents;
  const years = [...ctx.question.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => Number(m[0]));
  const outside = years.filter((y) => y < Number(cover.from.slice(0, 4)) || y > Number(cover.to.slice(0, 4)));
  if (outside.length) return { id: "periode", status: "fail", facts: { asked: outside.join(", "), from: cover.from, to: cover.to } };
  const column = dvf ? "date_mutation" : "date_accident";
  const node = [...selects(ctx.root)].find((n) => flat(n.from_table).some((s) => ["dvf", "caracteristiques"].includes((s.table_name ?? "").toLowerCase())));
  if (!node) return { id: "periode", status: "ok", facts: { from: cover.from, to: cover.to, dataset: dvf ? "dvf" : "accidents" } };
  const place = places(node, ctx.root).find((p) => placeOf({ class: "COLUMN_REF", type: "COLUMN_REF", column_names: [column] }, [p]));
  const { sql, row } = await probe(ctx, node, `min(${place?.alias ? `${place.alias}.` : ""}${column})::VARCHAR AS du, max(${place?.alias ? `${place.alias}.` : ""}${column})::VARCHAR AS au`);
  const read = [...new Set([String(row.du).slice(0, 4), String(row.au).slice(0, 4)])].map(Number);
  const missing = years.length > 0 && (read[0] > Math.min(...years) || read.at(-1)! < Math.max(...years) || (years.length === 1 && read.length > 1));
  return { id: "periode", status: missing ? "warn" : "ok", facts: { from: String(row.du), to: String(row.au), dataset: dvf ? "dvf" : "accidents", years: years.length }, probe: sql };
}

/** A LIMIT without ORDER BY that cuts rows shows an arbitrary one. Results glued together are each checked, not their union. */
export async function checkStructure(ctx: Context): Promise<Verdict> {
  const limited = ctx.root.modifiers.some((m) => m.type === "LIMIT_MODIFIER");
  if (limited && !ctx.root.modifiers.some((m) => m.type === "ORDER_MODIFIER")) {
    const whole = copy(ctx.root);
    whole.modifiers = whole.modifiers.filter((m) => m.type !== "LIMIT_MODIFIER");
    const sql = `SELECT (SELECT count(*) FROM (${await print(ctx.engine, whole)})) AS resultats, (SELECT count(*) FROM (${await print(ctx.engine, ctx.root)})) AS gardes`;
    const [r] = await ctx.engine.run(sql);
    const facts = { found: Number(r.resultats), kept: Number(r.gardes) };
    if (facts.found > facts.kept) return { id: "structure", status: "fail", facts, probe: sql };
  }
  if (ctx.root.type === "SET_OPERATION_NODE") return { id: "structure", status: "warn", facts: {} };
  return { id: "structure", status: "skip", facts: {} };
}

/** Averages inside the range written in the contract. */
export function checkMagnitude(ctx: Context, rows: Row[]): Verdict {
  const m = mainMeasure(ctx.root);
  if (!m?.bare || !["avg", "mean", "median"].includes(name(m.call)) || !rows.length) return { id: "grandeur", status: "skip", facts: {} };
  const alias = m.call.alias;
  const values = rows.flatMap((r) => Object.entries(r).filter(([k, v]) => k !== "_n" && typeof v === "number" && (alias ? k === alias : /\(/.test(k)))).map(([, v]) => v as number);
  if (!values.length) return { id: "grandeur", status: "skip", facts: {} };
  const [low, high] = m.plausible;
  const out = values.filter((v) => v < low || v > high);
  return { id: "grandeur", status: out.length ? "fail" : "ok", facts: { low, high, value: out[0] ?? values[0], out: out.length } };
}
