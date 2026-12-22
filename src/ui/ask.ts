/** From a question to an answer with its checks. The model only writes the query; everything else happens here, in the browser. */
import { examine, Forbidden, type Report, type Verdict } from "../core/checks/index.ts";
import type { Draft } from "../core/model.ts";
import { isSymbol, phrase } from "../core/phrase.ts";
import { diff, pretty } from "../core/pretty.ts";
import type { Row } from "../core/sql/ast.ts";
import type { Duck, Progress } from "./engine.ts";
import { $, dec, el, euro, lang, typo, whole } from "./lang.ts";
import { modelName, reason, sentence, t } from "./text.ts";

export interface Stored {
  question: string;
  lang: string;
  model: string;
  date: string;
  draft: Draft;
}
/** Gives an engine with every table loaded. */
export type Ready = (onEngine: Progress, onData: Progress) => Promise<Duck>;

export class Ask {
  private readonly form = $<HTMLFormElement>("form");
  private readonly input = $<HTMLInputElement>("q");
  private readonly error = $("form-error");
  private readonly answer = $("answer");
  private turn = 0;
  private readonly ready: Ready;

  constructor(ready: Ready, stored: Stored[]) {
    this.ready = ready;
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      // On a phone the keyboard would cover the answer.
      if (matchMedia("(pointer: coarse)").matches) this.input.blur();
      void this.live(this.input.value.replace(/\s+/g, " ").trim(), stored);
    });
    this.input.addEventListener("input", () => (this.error.textContent = ""));
    $("suggestions").append(
      ...stored
        .filter((s) => s.lang === lang)
        .map((s) =>
          el("li", null, el("button", { type: "button", click: () => {
            this.input.value = s.question;
            this.error.textContent = "";
            void this.show(s.question, s.draft, recorded(s));
          } }, s.question)),
        ),
    );
  }

  private async live(question: string, stored: Stored[]): Promise<void> {
    if (question.replace(/[^\p{L}\p{N}]/gu, "").length < 6) return this.refuse(t.errors.short);
    if (question.length > 300) return this.refuse(t.errors.long);
    const known = stored.find((s) => s.question.toLowerCase() === question.toLowerCase());
    if (known) return this.show(question, known.draft, recorded(known));
    const turn = this.start(question, t.ask.writing);
    let res: Response;
    try {
      res = await fetch("/api/sql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, lang }) });
    } catch {
      return this.fail(turn, t.errors.offline);
    }
    if (!(res.headers.get("content-type") ?? "").includes("json")) return this.fail(turn, t.errors.offline);
    const body = (await res.json()) as { error?: string; draft?: Draft; model?: string };
    if (turn !== this.turn) return;
    if (!res.ok || !body.draft) {
      const why = body.error === "day" || body.error === "allocation" ? t.errors.day : body.error === "hour" ? t.errors.hour : body.error === "too-short" ? t.errors.short : body.error === "too-long" ? t.errors.long : t.errors.model;
      return this.fail(turn, why);
    }
    await this.show(question, body.draft, (body.draft.possible ? t.ask.written : t.ask.writtenNo)(modelName(body.model ?? "")));
  }

  private refuse(message: string): void {
    this.error.textContent = message;
    this.input.focus();
  }

  private start(question: string, message: string): number {
    const turn = ++this.turn;
    this.answer.hidden = false;
    this.answer.setAttribute("aria-busy", "true");
    this.answer.replaceChildren(el("h3", null, question), el("p.progress", null, message));
    // The question goes to the top of the window, so that the figure that comes under it is in sight.
    this.answer.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    return turn;
  }
  private tell(turn: number, message: string): void {
    const p = this.answer.querySelector(".progress");
    if (turn === this.turn && p) p.textContent = message;
  }
  private fail(turn: number, message: string, ...more: HTMLElement[]): void {
    if (turn !== this.turn) return;
    this.answer.setAttribute("aria-busy", "false");
    this.answer.replaceChildren(this.answer.querySelector("h3")!, el("p.bad", null, message), ...more);
  }

  private async show(question: string, draft: Draft, origin: string): Promise<void> {
    const turn = this.start(question, t.ask.checking);
    if (!draft.possible) {
      this.answer.setAttribute("aria-busy", "false");
      this.answer.replaceChildren(el("h3", null, question), el("p.no", null, t.cannot), draft.manque ? el("p", null, `${t.missing} ${lower(draft.manque)}`) : "", el("p.note", null, origin));
      return;
    }
    const code = (): HTMLElement => el("pre.sql", null, pretty(draft.sql));
    let duck: Duck;
    try {
      duck = await this.ready((a, b) => this.tell(turn, t.ask.engine(a, b)), (a, b) => this.tell(turn, t.ask.loading(a, b)));
    } catch (e) {
      return this.fail(turn, (e as Error).message === "unsupported" ? t.errors.browser : t.errors.load);
    }
    this.tell(turn, t.ask.checking);
    let report: Report;
    try {
      report = await examine(duck, draft.sql, question, draft);
    } catch (e) {
      return this.fail(turn, e instanceof Forbidden ? t.errors.guard[e.why] : `${t.errors.run} ${(e as Error).message.split("\n")[0].slice(0, 200)}`, code());
    }
    if (turn !== this.turn) return;
    this.answer.setAttribute("aria-busy", "false");
    this.answer.replaceChildren(el("h3", null, question), ...result(report, draft), checks(report.verdicts), query(report), el("p.note", null, origin));
  }
}

const recorded = (s: Stored): string => (s.draft.possible ? t.ask.stored : t.ask.storedNo)(modelName(s.model), s.date);
const lower = (s: string): string => (/^[A-ZÉÈÀ][a-zéèà]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s) + (/[.!?]$/.test(s) ? "" : ".");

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

function result(r: Report, d: Draft): (HTMLElement | string)[] {
  const out: (HTMLElement | string)[] = [];
  const names = Object.keys(r.rows[0] ?? {}).filter((k) => k !== "_n");
  const blank = !r.rows.length || (r.rows.length === 1 && names.every((k) => r.rows[0][k] === null));
  if (blank) return [el("p.no", null, t.ask.none)];
  // A failed check: the figure is not an answer. It stays within reach, closed, without the sentence of the model.
  if (r.withheld) {
    const rows = r.rows.length === 1 && names.length === 1 ? el("p", null, figure(r.rows[0][names[0]], r.withheld.id === "unite" ? "" : d.unite)) : table(r, names, r.withheld.id === "unite" ? "" : d.unite);
    return [el("p.no.withheld", null, t.ask.withheld(reason(r.withheld))), el("details", null, el("summary", null, t.ask.rows), rows)];
  }
  if (r.rows.length === 1 && names.length === 1) {
    const now = figure(r.rows[0][names[0]], d.unite);
    const old = r.askedRows[0] && figure(Object.values(r.askedRows[0])[0], d.unite);
    if (r.repaired && old !== now) out.push(el("p.before", null, `${t.ask.without} `, el("s", null, old)));
    const bare = !d.unite.trim() || isSymbol(d.unite) ? now : figure(r.rows[0][names[0]], "");
    out.push(el("p.big", null, bare, bare === now ? "" : el("small", null, ` ${d.unite.trim()}`)));
    const said = phrase(d.phrase, bare, d.unite);
    if (said) out.push(el("p.phrase", null, said));
  } else {
    const said = phrase(d.phrase, null, "");
    if (said) out.push(el("p.phrase", null, said));
    if (r.repaired) {
      const first = (x: Row): string => Object.values(x).filter((_, i) => i < names.length).map((v) => (typeof v === "number" ? figure(v, names.length === 2 ? d.unite : "") : String(v))).join(" : ");
      if (r.askedRows[0] && first(r.askedRows[0]) !== first(r.rows[0])) out.push(el("p.before", null, `${t.ask.withoutTable} `, el("s", null, first(r.askedRows[0]))));
    }
    out.push(table(r, names, d.unite));
  }
  if (d.hypothese) out.push(el("p.note", null, `${t.ask.assumption} : ${lower(d.hypothese)}`));
  if (/\bdvf\b/i.test(r.asked)) out.push(el("p.note", null, t.ask.scopeSales));
  return out;
}

/** Rows with a bar for the last figure when there is one series. Bars start at zero and share one scale. */
function table(r: Report, names: string[], unit: string): HTMLElement {
  const shown = r.rows.slice(0, 50);
  const isNumber = (k: string): boolean => shown.some((x) => typeof x[k] === "number") && shown.every((x) => typeof x[k] === "number" || x[k] === null);
  const numbers = names.filter(isNumber);
  const labels = names.filter((k) => !numbers.includes(k));
  const bar = (labels.length >= 1 && numbers.length === 1) || (labels.length === 0 && numbers.length === 2) ? numbers[numbers.length - 1] : null;
  const max = bar ? Math.max(...shown.map((x) => Number(x[bar] ?? 0))) : 0;
  const positive = bar !== null && shown.every((x) => Number(x[bar] ?? 0) >= 0) && max > 0;
  const year = (k: string, v: unknown): boolean => typeof v === "number" && v >= 1900 && v <= 2100 && /ann|year/i.test(k);
  const cell = (k: string, v: unknown): string => (year(k, v) ? String(v) : figure(v, k === numbers[numbers.length - 1] ? unit : ""));
  const units = r.unit && shown.every((x) => typeof x._n === "number") && !(numbers.length === 1 && shown.every((x) => x._n === x[numbers[0]]));
  const head = [...names, ...(units ? [`${t.ask.count} (${r.unit === "vente" ? t.reveal.sales : r.unit})`] : [])];
  return el("div.scroll", { tabindex: "0", role: "region", "aria-label": t.ask.result },
    el("table", null,
      el("thead", null, el("tr", null, ...head.map((k, i) => el(i < names.length && !numbers.includes(k) ? "th" : "th.n", { scope: "col" }, k.replaceAll("_", " ").replace(/\bm2\b/g, "m²"))))),
      el("tbody", null, ...shown.map((x) => el("tr", null,
        ...names.map((k) => {
          const td = el(numbers.includes(k) ? "td.n" : "td", null, cell(k, x[k]));
          if (k === bar && positive) td.append(barOf(Number(x[k] ?? 0) / max));
          return td;
        }),
        units ? el("td.n.soft", null, whole(Number(x._n))) : ""))),
    ),
    r.rows.length > 50 ? el("p.note", null, t.ask.more(50)) : "",
  );
}
function barOf(share: number): HTMLElement {
  const i = el("i.bar", { "aria-hidden": "true" });
  i.style.setProperty("--share", String(share));
  return i;
}

function checks(list: Verdict[]): HTMLElement {
  return el("section.checks", null,
    el("h4", null, t.ask.checks),
    el("ul", null, ...list.filter((v) => v.status !== "skip").map((v) =>
      el(`li.${v.status}`, null,
        el("p.verdict", null, el("b", null, t.status[v.status]), el("span", null, t.checkNames[v.id])),
        el("div", null, el("p", null, sentence(v)), v.proof?.length ? proof(v.proof, v.facts.entity) : "",
          v.probe ? el("details", null, el("summary", null, t.ask.proof), el("pre.sql", { tabindex: "0" }, pretty(v.probe))) : ""),
      ))),
  );
}
function proof(rows: Row[], entity: unknown): HTMLElement {
  const names = t.ask.proofTable(entity);
  const keys = ["fois", "unites", "lignes"] as const;
  return el("table.proof", null,
    el("thead", null, el("tr", null, ...keys.map((k) => el("th.n", { scope: "col" }, names[k])))),
    el("tbody", null, ...rows.map((r) => el("tr", null, el("td.n", null, String(r.fois).replace("2-9", lang === "fr" ? "2 à 9" : "2 to 9").replace("10+", lang === "fr" ? `10 à ${whole(Number(r.maximum))}` : `10 to ${whole(Number(r.maximum))}`)), el("td.n", null, whole(Number(r.unites))), el("td.n", null, whole(Number(r.lignes)))))),
  );
}

function query(r: Report): HTMLElement {
  if (!r.repaired) return el("section.query", null, el("h4", null, t.ask.sql), el("pre.sql", { tabindex: "0" }, pretty(r.asked)));
  const pre = el("pre.sql.diff", { tabindex: "0" });
  for (const l of diff(pretty(r.asked), pretty(r.repaired))) pre.append(el(l.mark === "+" ? "ins" : l.mark === "-" ? "del" : "span", null), "");
  const lines = diff(pretty(r.asked), pretty(r.repaired));
  [...pre.children].forEach((x, i) => (x.textContent = `${lines[i].mark === "-" ? "−" : lines[i].mark} ${lines[i].text}\n`));
  return el("section.query", null, el("h4", null, t.ask.sqlFixed), pre, el("p.note", null, t.ask.diff), /logements_vente/.test(r.repaired) ? el("p.note", null, t.reveal.column) : "");
}
