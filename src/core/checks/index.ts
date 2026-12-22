import { guard, Forbidden } from "../sql/guard.ts";
import { copy, print, type Engine, type Row } from "../sql/ast.ts";
import { checkExtremes, checkLost, checkMagnitude, checkPeriod, checkSize, checkStructure, withUnits } from "./others.ts";
import { checkRepetition, checkSharing, plainText, repairRepetition, repairSharing } from "./repetition.ts";
import type { CheckId, Context, Said, Status, Verdict } from "./types.ts";
import { checkUnit } from "./unit.ts";

export { Forbidden };
export type { CheckId, Verdict };

export interface Report {
  /** The query as the model wrote it, laid out by DuckDB. */
  asked: string;
  askedRows: Row[];
  /** The corrected query, when a repair was needed. */
  repaired: string | null;
  rows: Row[];
  /** Most serious first. */
  verdicts: Verdict[];
  /** The check that failed and could not be repaired. The result must not be shown as an answer. */
  withheld: Verdict | null;
  /** What `_n` counts in the rows. */
  unit: string | null;
}

const MAX_ROWS = 50;
const GRAVITY: Record<Status, number> = { fail: 0, warn: 1, repaired: 2, ok: 3, skip: 4 };
/** Failures first, then cautions, repairs, and what is fine. The order of the checks is kept inside each group. */
export const bySeverity = (list: Verdict[]): Verdict[] => [...list].sort((a, b) => GRAVITY[a.status] - GRAVITY[b.status]);

/** Runs a query with its checks. `repair` off gives what a visitor of an ordinary assistant would see. */
export async function examine(engine: Engine, sql: string, question: string, said?: Said): Promise<Report> {
  const root = await guard(engine, sql);
  const ctx: Context = { engine, root, question: plainText(question), said };
  const asked = await print(engine, root);
  const askedRows = await engine.run(`SELECT * FROM (${asked}) LIMIT ${MAX_ROWS + 1}`);

  const period = await checkPeriod(ctx);
  const sharing = await checkSharing(ctx);
  const repetition = await checkRepetition(ctx);
  let repaired: string | null = null;

  if (sharing.bad.length || repetition.bad.length) {
    const fixed = copy(root);
    const next: Context = { ...ctx, root: fixed };
    if (sharing.bad.length) await repairSharing(engine, (await checkSharing(next)).bad);
    // Keeping the sales of one home often leaves one row per sale: look again before touching anything else.
    await repairRepetition(engine, (await checkRepetition(next)).bad);
    const after = [await checkSharing(next), await checkRepetition(next)];
    if (!after.some((a) => a.bad.length)) {
      ctx.root = fixed;
      repaired = await print(engine, fixed);
      for (const v of [sharing.verdict, repetition.verdict]) if (v.status === "fail") v.status = "repaired";
    }
  }
  const units = await withUnits(ctx);
  const final = repaired ?? asked;
  const rows = await engine.run(`SELECT * FROM (${units?.sql ?? final}) LIMIT ${MAX_ROWS + 1}`);
  const verdicts = bySeverity([repetition.verdict, sharing.verdict, checkUnit({ ...ctx, root }), await checkLost(ctx), checkSize(rows, units?.entity), await checkExtremes(ctx), period, checkMagnitude(ctx, rows), await checkStructure(ctx)]);
  return { asked, askedRows, repaired, rows, verdicts, withheld: verdicts.find((v) => v.status === "fail") ?? null, unit: units?.entity ?? null };
}
