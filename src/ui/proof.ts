/** One rule for every number of the page: refused by a check, it is misprinted; let through, it is printed clean. */
import { isSymbol } from "../core/phrase.ts";
import type { Row } from "../core/sql/ast.ts";
import { dec, el, euro, lang, typo, whole } from "./lang.ts";
import { t } from "./text.ts";

/** First line of what the model's own query gives. Written by scripts/eval.ts. */
export interface Proof { row: Row; unit: string; refused: boolean }

/** The red says it to the eye, the hidden words say it to a screen reader. */
export const misprint = (text: string): HTMLElement => el("span.misprint", null, text, el("span.unseen", null, ` (${t.proof.refused})`));

/** The number of a stored result, large, with the name of its line and its unit when they are words. */
export function printed(p: Proof | null): HTMLElement {
  if (!p) return el("span.proof-none", null, t.proof.none);
  const values = Object.values(p.row);
  const value = values.findLast((v) => typeof v === "number") ?? values[0];
  const name = values.find((v) => typeof v === "string" && v !== value && !/^\d+$/.test(v));
  const symbol = !p.unit.trim() || isSymbol(p.unit);
  const text = figure(value, symbol ? p.unit : "");
  return el("span.printed", null, name ? el("small", null, `${name} `) : "", p.refused ? misprint(text) : el("span", null, text), symbol ? "" : el("small", null, ` ${p.unit.trim()}`));
}

/** A figure with its unit, written the way the language wants it. */
export function figure(v: unknown, unit: string): string {
  if (v === null || v === undefined) return t.ask.empty;
  if (typeof v === "boolean") return v ? t.ask.yes : t.ask.no;
  if (typeof v !== "number") return String(v);
  const u = unit.trim().replace(/^euros?$/i, "€").replace(/^(pourcentage|pourcent|percent)$/i, "%").replace(/m2/g, "m²");
  if (u === "€") return euro(v);
  const n = Number.isInteger(v) || Math.abs(v) >= 1000 ? whole(v) : dec(v, 1);
  return typo(u === "%" ? (lang === "fr" ? `${n}\u00a0%` : `${n}%`) : `${n}${u ? `\u00a0${u}` : ""}`);
}
