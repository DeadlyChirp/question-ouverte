import type { Lang } from "../core/contract/index.ts";

export const lang: Lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "fr";
const locale = lang === "fr" ? "fr-FR" : "en-GB";

const int = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
export const whole = (x: number): string => int.format(x);
export const dec = (x: number, digits = 1): string => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
export const euro = (x: number): string => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(x);
/** Millions of euros, one decimal only when it says something. */
export const millions = (x: number): string => {
  const m = x / 1e6;
  const s = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(m);
  return lang === "fr" ? `${s} M€` : `€${s}M`;
};
export const percent = (x: number, digits = 0): string => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);
/** A share that is not zero never reads as zero. */
export const share = (x: number): string => (x > 0 && x < 0.001 ? (lang === "fr" ? `moins de ${percent(0.001, 1)}` : `less than ${percent(0.001, 1)}`) : percent(x, 1));
/** « 1er janvier 2025 »: Intl writes « 1 janvier ». */
export const day = (iso: string): string => new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)).replace(/^1 /, lang === "fr" ? "1er " : "1 ");
export const megabytes = (bytes: number): string => dec(bytes / 1e6, 1);

/** French punctuation: a narrow no-break space before ; : ! ? » and after «. */
export const typo = (s: string): string => (lang === "fr" ? s.replace(/ ([;:!?»])/g, "\u202f$1").replace(/« /g, "«\u202f").replace(/ €/g, "\u00a0€").replace(/(\d) (m²|km|M€|Mo)/g, "$1\u00a0$2") : s);

type Child = Node | string | null | undefined | false;
/** Small DOM helper: el("p.note", { id: "x" }, "text", child). Text always goes through text nodes, never through HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props?: Record<string, string | boolean | ((e: Event) => void)> | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split(".");
  const node = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) node.className = classes.join(" ");
  for (const [k, v] of Object.entries(props ?? {})) {
    if (typeof v === "function") node.addEventListener(k, v);
    else if (typeof v === "boolean") node.toggleAttribute(k, v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(typeof c === "string" ? typo(c) : c);
  return node;
}
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
