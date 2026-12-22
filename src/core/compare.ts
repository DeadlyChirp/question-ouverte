/** Is the result of a query the result of the reference? Column names, order of columns and extra columns do not matter. */
import type { Row } from "./sql/ast.ts";

const close = (a: unknown, b: unknown, percent: boolean): boolean => {
  if (typeof a === "number" && typeof b === "number") {
    const near = (x: number, y: number): boolean => Math.abs(x - y) <= 0.002 * Math.abs(x) || Math.round(x) === y || Math.abs(x - y) <= 0.051 && !Number.isInteger(x);
    return near(a, b) || (percent && near(a, b * 100));
  }
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
};
const key = (v: unknown): string => {
  const month = typeof v === "string" ? /^(\d{4})-(\d{2})(-01.*)?$/.exec(v) : null;
  if (month) return String(Number(month[2]));
  // strftime gives the month as "01".
  return typeof v === "string" && /^0\d$/.test(v) ? String(Number(v)) : String(v);
};

export function sameResult(reference: Row[], got: Row[], percent = false): boolean {
  if (!reference.length || reference.length !== got.length) return false;
  const want = Object.keys(reference[0]);
  const have = Object.keys(got[0]);
  // Rows are matched by the label when there is one, by position otherwise.
  const used = new Set<string>();
  const label = want.length > 1 ? want[0] : null;
  let rows = got;
  if (label) {
    const column = have.find((h) => reference.every((r) => got.some((g) => key(g[h]) === key(r[label]))));
    if (!column) return false;
    used.add(column);
    rows = reference.map((r) => got.find((g) => key(g[column]) === key(r[label]))!);
  }
  return want.filter((w) => w !== label).every((w) => {
    const column = have.find((h) => !used.has(h) && reference.every((r, i) => close(r[w], rows[i][h], percent)));
    if (column) used.add(column);
    return Boolean(column);
  });
}
