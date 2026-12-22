/**
 * Check 1, repetition: a price, an age or a person counted on more rows than there are sales or people.
 * Check 2, sharing: the price of a sale of several homes read as the price of one home.
 * Finding the suspects is pure. The probe decides, on the data. The repair rewrites the tree.
 */
import { DWELLINGS, ENTITIES, UNIT_COLUMNS, tableOf, type Entity, type EntityId } from "../contract/index.ts";
import { REPEAT_SENSITIVE, aggregatesIn, around, become, columnsIn, copy, name, parse, placeOf, places, print, selects, type Engine, type Expr, type Node, type Row } from "../sql/ast.ts";
import { groupsOf, origin, type Origin } from "./trace.ts";
import type { Context, Verdict } from "./types.ts";

export interface Suspect {
  kind: "measure" | "count";
  node: Node;
  /** The aggregate call, inside `node`. */
  call: Expr;
  entity: Entity;
  /** The column that names one unit, as `node` can write it. */
  key: Expr | undefined;
  /** Where the measure comes from. */
  from?: Origin;
  /** A subquery already reduced the rows to one per unit. */
  safe: boolean;
}

export const plainText = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** What the question asks to count: the first countable word after « combien » or « nombre », else the first one. */
export function entityAsked(question: string): Entity | undefined {
  const q = plainText(question);
  const start = q.search(/\b(combien|nombre|how many|number)\b/);
  for (const text of start > 0 ? [q.slice(start), q] : [q]) {
    let best: { at: number; e: Entity } | undefined;
    for (const e of Object.values(ENTITIES)) {
      const at = text.search(e.words);
      if (at >= 0 && (!best || at < best.at)) best = { at, e };
    }
    if (best) return best.e;
  }
  return undefined;
}

const ref = (...names: string[]): Expr => ({ class: "COLUMN_REF", type: "COLUMN_REF", alias: "", query_location: 0, column_names: names });

/** The aggregates of a query whose value depends on how often a unit appears in the rows. */
export function suspects(root: Node, question: string): Suspect[] {
  const out: Suspect[] = [];
  const asked = entityAsked(question);
  for (const node of selects(root)) {
    const from = places(node, root);
    const calls = [...(node.select_list ?? []), ...(node.having ? [node.having] : []), ...node.modifiers.flatMap((m) => (m.orders ?? []).map((o) => o.expression))].flatMap(aggregatesIn);
    for (const call of calls) {
      if (isCount(call)) {
        if (!asked?.key || call.distinct) continue;
        const holder = from.find((p) => p.table?.name === asked.table) ?? from.find((p) => origin(asked.key!, p, node, root));
        const known = from.some((p) => p.table);
        if (!holder && !known) continue;
        out.push({ kind: "count", node, call, entity: asked, key: holder && ref(...(from.length > 1 ? [holder.alias] : []), asked.key), safe: false });
        continue;
      }
      if (!REPEAT_SENSITIVE.has(name(call))) continue;
      for (const c of columnsIn(call)) {
        const at = placeOf(c, from) ?? from.map((place) => ({ place, column: c.column_names![c.column_names!.length - 1] })).find((x) => origin(x.column, x.place, node, root));
        if (!at) continue;
        const raw = origin(at.column, at.place, node, root);
        if (!raw?.column.measure || !raw.column.of) continue;
        const entity = ENTITIES[raw.column.of];
        const traced = origin(at.column, at.place, node, root, entity.key!)!;
        const hasKey = origin(entity.key!, at.place, node, root);
        out.push({ kind: "measure", node, call, entity, from: traced, safe: traced.unique, key: hasKey && ref(...(from.length > 1 ? [at.place.alias] : []), entity.key!) });
        break;
      }
    }
  }
  return out;
}

/** count(*), count(column), count_if(...) and sum(CASE WHEN ... THEN 1 ELSE 0 END). */
function isCount(e: Expr): boolean {
  const f = name(e);
  if (f === "count_star" || f === "count" || f === "count_if") return true;
  return f === "sum" && oneOrZero(e.children?.[0]);
}
function oneOrZero(e: Expr | undefined): boolean {
  if (e?.class !== "CASE" || e.case_checks?.length !== 1) return false;
  const v = (x: Expr | undefined) => (x?.class === "CONSTANT" ? Number(x.value?.is_null ? 0 : x.value?.value) : NaN);
  return v(e.case_checks[0].then_expr) === 1 && v(e.else_expr) === 0;
}

/** Parses a small expression in which __name stands for a part of the tree. */
async function build(engine: Engine, text: string, parts: Record<string, Expr>): Promise<Expr> {
  const e = (await parse(engine, `SELECT ${text}`)).select_list![0];
  const fill = (x: Expr): void => {
    if (x.class === "COLUMN_REF" && parts[x.column_names![0]]) return become(x, parts[x.column_names![0]]);
    for (const v of Object.values(x)) {
      if (Array.isArray(v)) for (const y of v) if (y && typeof y === "object") "class" in y ? fill(y as Expr) : Object.values(y as object).forEach((z) => z && typeof z === "object" && "class" in z && fill(z as Expr));
      if (v && typeof v === "object" && "class" in v) fill(v as Expr);
    }
  };
  fill(e);
  return e;
}

/** The count of rows and the count of units behind one aggregate, as two expressions. */
async function pair(engine: Engine, s: Suspect): Promise<{ rows: Expr; units: Expr }> {
  const arg = s.call.children?.[0];
  const key = s.key!;
  if (s.kind === "count") {
    const units = await distinctCount(engine, s);
    return { rows: copy(s.call), units };
  }
  const rows = await build(engine, "count(__x)", { __x: arg! });
  const units = await build(engine, "count(DISTINCT CASE WHEN __x IS NOT NULL THEN __k END)", { __x: arg!, __k: key });
  if (s.call.filter) rows.filter = copy(s.call.filter), (units.filter = copy(s.call.filter));
  return { rows, units };
}

/** The same count, over distinct units. */
async function distinctCount(engine: Engine, s: Suspect): Promise<Expr> {
  const f = name(s.call);
  const arg = s.call.children?.[0];
  let e: Expr;
  if (f === "count_star") e = await build(engine, "count(DISTINCT __k)", { __k: s.key! });
  else if (f === "count") e = await build(engine, sameColumn(arg!, s.key!) ? "count(DISTINCT __k)" : "count(DISTINCT CASE WHEN __x IS NOT NULL THEN __k END)", { __x: arg!, __k: s.key! });
  else e = await build(engine, "count(DISTINCT __k) FILTER (WHERE __c)", { __k: s.key!, __c: f === "count_if" ? arg! : arg!.case_checks![0].when_expr });
  if (s.call.filter) e.filter = copy(s.call.filter);
  return e;
}
const sameColumn = (a: Expr, b: Expr): boolean => a.class === "COLUMN_REF" && a.column_names![a.column_names!.length - 1].toLowerCase() === b.column_names![b.column_names!.length - 1].toLowerCase();

/** A copy of the node alone, with every CTE of the query in reach, ready to carry other expressions. */
export function alone(node: Node, root: Node): Node {
  const n = copy(node);
  const ctes = new Map<string, Node["cte_map"]["map"][number]>();
  for (const s of [...selects(root), root]) for (const c of s.cte_map?.map ?? []) if (!ctes.has(c.key)) ctes.set(c.key, copy(c));
  n.cte_map = { ...n.cte_map, map: [...ctes.values()].filter((c) => c.value.query.node !== node) };
  n.modifiers = [];
  n.having = null;
  n.qualify = null;
  // Out of its query, a subquery cannot compare with the tables around it: those conditions go, the others stay.
  const outer = around(node, root).flatMap((o) => places(o, root));
  if (outer.length && n.where_clause) {
    const mine = places(node, root);
    const outside = (e: Expr): boolean => columnsIn(e).some((c) => !placeOf(c, mine) && Boolean(placeOf(c, outer)));
    const all = n.where_clause.type === "CONJUNCTION_AND" ? n.where_clause.children! : [n.where_clause];
    const kept = all.filter((e) => !outside(e));
    n.where_clause = !kept.length ? null : kept.length === 1 ? kept[0] : { ...n.where_clause, children: kept };
  }
  return n;
}

const named = (e: Expr, alias: string): Expr => ({ ...e, alias });

/** Rows against units, for one suspect. `rows > units` means that something is counted more than once. */
export async function repetitionProbe(engine: Engine, s: Suspect, root: Node): Promise<string> {
  const { rows, units } = await pair(engine, s);
  const n = alone(s.node, root);
  const groups = groupsOf(s.node).map(copy);
  n.select_list = [named(rows, "lignes"), named(units, "unites")];
  n.group_expressions = groups.map((g) => ({ ...g, alias: "" }));
  n.group_sets = groups.length ? [groups.map((_, i) => i)] : [];
  n.aggregate_handling = "STANDARD_HANDLING";
  const inner = await print(engine, n);
  if (!groups.length) return inner;
  // A unit present in two groups counts in both: the number of different units is asked for separately.
  n.select_list = [named(copy(units), "unites")];
  n.group_expressions = [];
  n.group_sets = [];
  return `SELECT sum(lignes) AS lignes, sum(unites) AS unites, (${await print(engine, n)}) AS differentes FROM (${inner})`;
}

/** How many units are repeated, and how often. Totals only. */
async function proofOf(ctx: Context, s: Suspect): Promise<Row[]> {
  const n = alone(s.node, ctx.root);
  const filter = s.call.filter ? copy(s.call.filter) : undefined;
  if (filter) n.where_clause = n.where_clause ? await build(ctx.engine, "__a AND __b", { __a: n.where_clause, __b: filter }) : filter;
  if (s.kind === "count" && name(s.call) !== "count_star") {
    const arg = s.call.children![0];
    const cond = name(s.call) === "count" ? undefined : name(s.call) === "count_if" ? arg : arg.case_checks![0].when_expr;
    if (cond) n.where_clause = n.where_clause ? await build(ctx.engine, "__a AND __b", { __a: n.where_clause, __b: cond }) : copy(cond);
  }
  if (s.kind === "measure") {
    // Same base as the probe: rows without the value are not in the average.
    const filled = await build(ctx.engine, "__x IS NOT NULL", { __x: s.call.children![0] });
    n.where_clause = n.where_clause ? await build(ctx.engine, "__a AND __b", { __a: n.where_clause, __b: filled }) : filled;
  }
  n.select_list = [named(copy(s.key!), "k"), named(await build(ctx.engine, "count(*)", {}), "fois")];
  n.group_expressions = [copy(s.key!)];
  n.group_sets = [[0]];
  n.aggregate_handling = "STANDARD_HANDLING";
  const inner = await print(ctx.engine, n);
  return ctx.engine.run(`SELECT CASE WHEN fois = 1 THEN '1' WHEN fois < 10 THEN '2-9' ELSE '10+' END AS fois, count(*) AS unites, sum(fois) AS lignes, max(fois) AS maximum FROM (${inner}) GROUP BY 1 ORDER BY min(fois)`);
}

export async function checkRepetition(ctx: Context): Promise<{ verdict: Verdict; bad: Suspect[] }> {
  const all = suspects(ctx.root, ctx.question);
  if (!all.length) return { verdict: { id: "repetition", status: "skip", facts: {} }, bad: [] };
  const lost = all.find((s) => s.kind === "count" && !s.key);
  if (lost) return { verdict: { id: "repetition", status: "warn", facts: { cause: "unit", entity: lost.entity.id } }, bad: [] };
  const bad: Suspect[] = [];
  let shown: Verdict | undefined;
  for (const s of all) {
    if (s.safe) {
      shown ??= { id: "repetition", status: "ok", facts: { entity: s.entity.id, kind: s.kind } };
      continue;
    }
    if (!s.key) {
      shown = { id: "repetition", status: "warn", facts: { cause: "blind", entity: s.entity.id } };
      continue;
    }
    const probe = await repetitionProbe(ctx.engine, s, ctx.root);
    const [r] = await ctx.engine.run(probe);
    const rows = Number(r.lignes ?? 0);
    const units = Number(r.unites ?? 0);
    const different = Number(r.differentes ?? units);
    const facts = { entity: s.entity.id, kind: s.kind, rows, units: different, shared: units - different, measure: s.from?.column.name ?? null };
    // AVG(DISTINCT price) hides the repetition and loses the sales that have the same price.
    const distinctValue = s.kind === "measure" && s.call.distinct === true;
    if (rows > units || distinctValue) {
      if (!bad.length) shown = { id: "repetition", status: "fail", facts, probe, proof: await proofOf(ctx, s) };
      bad.push(s);
    } else if (shown?.status !== "fail") shown ??= { id: "repetition", status: "ok", facts, probe };
  }
  return { verdict: shown!, bad };
}

const DWELLING_LIST = DWELLINGS.map((d) => `'${d}'`).join(", ");

/** Prices averaged over units of a sale: does the query ask for the price of one home? */
export function sharedPrices(root: Node, question: string): Node[] {
  const q = plainText(question);
  const bases = new Set<Node>();
  for (const node of selects(root)) {
    const from = places(node, root);
    const items = [...(node.select_list ?? []), ...node.modifiers.flatMap((m) => (m.orders ?? []).map((o) => o.expression))];
    for (const item of items) {
      const calls = aggregatesIn(item);
      const ratio = calls.length > 1 && calls.some((c) => columnsIn(c).some((x) => UNIT_COLUMNS.includes(x.column_names!.at(-1)!.toLowerCase())));
      for (const call of calls) {
        if (name(call).startsWith("count")) continue;
        for (const c of columnsIn(call)) {
          const o = from.map((p) => origin(c.column_names!.at(-1)!, p, node, root)).find(Boolean);
          if (!o?.column.measure?.shared) continue;
          const perUnit = ENTITIES.logement.words.test(q) || /m2|m²|metre|square|surface|studio|piece/.test(q) || usesUnit(o.base) || usesUnit(node);
          if (perUnit && (name(call) !== "sum" || ratio)) bases.add(o.base);
        }
      }
    }
  }
  return [...bases];
}
const usesUnit = (n: Node): boolean => [n.where_clause, ...groupsOf(n)].some((e) => e && columnsIn(e).some((c) => UNIT_COLUMNS.includes(c.column_names!.at(-1)!.toLowerCase())));

export async function checkSharing(ctx: Context): Promise<{ verdict: Verdict; bad: Node[] }> {
  const bases = sharedPrices(ctx.root, ctx.question);
  if (!bases.length) return { verdict: { id: "partage", status: "skip", facts: {} }, bad: [] };
  const bad: Node[] = [];
  let shown: Verdict | undefined;
  for (const b of bases) {
    const n = alone(b, ctx.root);
    // Sales whose value enters the average: with a price per m², the surface must be known too.
    const call = (b.select_list ?? []).flatMap(aggregatesIn).find((c) => !name(c).startsWith("count") && columnsIn(c).some((x) => x.column_names!.at(-1)!.toLowerCase() === "valeur_fonciere"));
    const priced = call ? await build(ctx.engine, "__x IS NOT NULL", { __x: call.children![0] }) : (await parse(ctx.engine, "SELECT 1 FROM dvf WHERE valeur_fonciere IS NOT NULL")).where_clause!;
    n.where_clause = n.where_clause ? await build(ctx.engine, "__a AND __b", { __a: n.where_clause, __b: priced }) : priced;
    n.select_list = (await parse(ctx.engine, "SELECT count(DISTINCT id_mutation) AS ventes, count(DISTINCT id_mutation) FILTER (WHERE logements_vente <> 1) AS blocs, max(logements_vente) AS maximum, min(logements_vente) AS minimum")).select_list;
    n.group_expressions = [];
    n.group_sets = [];
    n.aggregate_handling = "STANDARD_HANDLING";
    const probe = await print(ctx.engine, n);
    const [r] = await ctx.engine.run(probe);
    const facts = { sales: Number(r.ventes), blocks: Number(r.blocs), max: Number(r.maximum ?? 0), min: Number(r.minimum ?? 0) };
    if (facts.blocks > 0) {
      if (!bad.length) shown = { id: "partage", status: "fail", facts, probe };
      bad.push(b);
    } else shown ??= { id: "partage", status: "ok", facts, probe };
  }
  return { verdict: shown!, bad };
}

/** Keeps the sales of exactly one home. */
export async function repairSharing(engine: Engine, nodes: Node[]): Promise<void> {
  for (const n of nodes) {
    const typed = n.where_clause && columnsIn(n.where_clause).some((c) => c.column_names!.at(-1)!.toLowerCase() === "type_local");
    const extra = `${typed ? "" : `type_local IN (${DWELLING_LIST}) AND `}logements_vente = 1`;
    const cond = (await parse(engine, `SELECT 1 FROM dvf WHERE ${extra}`)).where_clause!;
    n.where_clause = n.where_clause ? await build(engine, "__a AND __b", { __a: n.where_clause, __b: cond }) : cond;
  }
}

/** Counts become counts of distinct units; other aggregates read one row per unit. */
export async function repairRepetition(engine: Engine, bad: Suspect[]): Promise<void> {
  const nodes = new Set<Node>();
  const fixed = new Map<Suspect, Expr>();
  for (const s of bad) {
    if (s.kind === "count") fixed.set(s, await distinctCount(engine, s));
    else nodes.add(s.node);
  }
  for (const [s, e] of fixed) become(s.call, e);
  for (const n of nodes) await reduce(engine, n, bad.find((s) => s.node === n && s.kind === "measure")!);
}

/** FROM t WHERE c  becomes  FROM (SELECT DISTINCT ON (key) * FROM t WHERE c). */
async function reduce(engine: Engine, n: Node, s: Suspect): Promise<void> {
  for (const e of n.select_list ?? []) for (const c of aggregatesIn(e)) if (c.distinct && REPEAT_SENSITIVE.has(name(c))) c.distinct = false;
  const groups = groupsOf(n);
  const joined = n.from_table!.type === "JOIN";
  const outer = [...(n.select_list ?? []), ...(n.group_expressions ?? []), ...(n.having ? [n.having] : []), ...n.modifiers.flatMap((m) => (m.orders ?? []).map((o) => o.expression))];
  const short = (c: Expr): string => (joined && c.column_names!.length > 1 ? c.column_names!.slice(-2).join("_") : c.column_names!.at(-1)!);
  // Columns that differ between the rows of one unit and that the query groups or filters by stay apart.
  const apart = new Map<string, Expr>();
  for (const e of [...groups, ...outer.flatMap(aggregatesIn).flatMap((c) => (c.filter ? [c.filter] : []))])
    for (const c of columnsIn(e)) if (!belongs(c, s)) apart.set(short(c), copy(c));
  const inner = await parse(engine, "SELECT DISTINCT ON (k) * FROM t WHERE true");
  inner.from_table = copy(n.from_table!);
  inner.where_clause = n.where_clause ? copy(n.where_clause) : null;
  const on = inner.modifiers.find((m) => m.type === "DISTINCT_MODIFIER")!;
  on.distinct_on_targets = [copy(s.key!), ...apart.values()];
  if (joined) {
    const needed = new Map<string, Expr>();
    for (const c of [s.key!, ...outer.flatMap(columnsIn)]) if (!outerAlias(c, n)) needed.set(short(c), named(copy(c), short(c)));
    inner.select_list = [...needed.values()];
  }
  const shell = await parse(engine, "SELECT 1 FROM (SELECT 1) AS unites");
  shell.from_table!.subquery!.node = inner;
  n.from_table = shell.from_table;
  n.where_clause = null;
  for (const c of outer.flatMap(columnsIn)) if (!outerAlias(c, n)) c.column_names = [short(c)];
}
const outerAlias = (c: Expr, n: Node): boolean => c.column_names!.length === 1 && (n.select_list ?? []).some((e) => e.alias?.toLowerCase() === c.column_names![0].toLowerCase() && e.class !== "COLUMN_REF");

/** Is the column the same on every row of the unit? */
function belongs(c: Expr, s: Suspect): boolean {
  const column = c.column_names!.at(-1)!.toLowerCase();
  const table = s.from?.table ?? tableOf(s.entity.table ?? "");
  return table?.columns.find((x) => x.name === column)?.of === (s.entity.id as EntityId);
}
