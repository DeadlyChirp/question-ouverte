import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { handle, type Deps } from "../worker/api.ts";
import { DAY_LIMIT, HOUR_LIMIT, Ledger, type Sql } from "../worker/ledger.ts";
import { sameResult } from "../src/core/compare.ts";
import { messages, read, Unreadable } from "../src/core/model.ts";
import { phrase } from "../src/core/phrase.ts";
import { diff, pretty } from "../src/core/pretty.ts";

const memory = (): Sql => {
  const db = new DatabaseSync(":memory:");
  return { exec: (q, ...v) => (/^\s*SELECT/i.test(q) ? (db.prepare(q).all(...v) as Record<string, unknown>[]) : (db.prepare(q).run(...v), [])) };
};
const good = { possible: true, sql: "SELECT count(*) FROM lieux", phrase: "", unite: "", hypothese: "", manque: "" };

function deps(reply: unknown = { response: JSON.stringify(good), usage: { prompt_tokens: 1000, completion_tokens: 100 } }) {
  const ledger = new Ledger(memory());
  let calls = 0;
  const now = Date.now();
  const d: Deps = {
    ai: { run: async () => { calls++; if (reply instanceof Error) throw reply; return reply; } },
    ledger: {
      reserve: async (ip, cost) => ledger.reserve(ip, cost, now),
      settle: async (a, b) => ledger.settle(a, b, now),
      recall: async (k) => ledger.recall(k),
      keep: async (k, b) => ledger.keep(k, b, now),
    },
  };
  return { d, ledger, now, calls: () => calls };
}
const post = (question: unknown, headers: Record<string, string> = {}) => new Request("https://x.test/api/sql", { method: "POST", body: JSON.stringify({ question }), headers });

describe("the Worker", () => {
  it("answers, counts the real cost and does not pay twice for the same question", async () => {
    const { d, ledger, now, calls } = deps();
    const r = await handle(post("Combien de voies ?"), d);
    expect(await r.json()).toMatchObject({ draft: { sql: good.sql } });
    expect(ledger.spentToday(now)).toBeCloseTo((1000 * 9091 + 100 * 27273) / 1e6, 6);
    await handle(post("combien de  voies ?"), d);
    expect(calls()).toBe(1);
    // The English page wants an English sentence: another prompt, another answer.
    await handle(new Request("https://x.test/api/sql", { method: "POST", body: JSON.stringify({ question: "Combien de voies ?", lang: "en" }) }), d);
    expect(calls()).toBe(2);
  });
  it("does not serve an answer given under another prompt", async () => {
    const { d, ledger, now, calls } = deps();
    ledger.keep("@cf/google/gemma-4-26b-a4b-it|fr|combien de voies ?", JSON.stringify({ ...good, possible: false, sql: "" }), now);
    expect(await (await handle(post("Combien de voies ?"), d)).json()).toMatchObject({ draft: { possible: true } });
    expect(calls()).toBe(1);
  });
  it("gives the reservation back when the call fails, and names an exhausted allocation", async () => {
    const { d, ledger, now } = deps(new Error("4006: you have used up your daily free allocation of 10,000 neurons"));
    const r = await handle(post("Combien de voies ?"), d);
    expect([r.status, await r.json()]).toEqual([429, { error: "allocation" }]);
    expect(ledger.spentToday(now)).toBe(0);
  });
  it("stops a visitor after ten questions in an hour", async () => {
    const { d } = deps();
    for (let i = 0; i < HOUR_LIMIT; i++) expect((await handle(post(`Combien de voies numéro ${i} ?`), d)).status).toBe(200);
    expect(await (await handle(post("Encore une question ?"), d)).json()).toEqual({ error: "hour" });
  });
  it("stops everybody when the day is spent", () => {
    const l = new Ledger(memory());
    const now = Date.now();
    expect(l.reserve("a", DAY_LIMIT - 1, now).ok).toBe(true);
    expect(l.reserve("b", 2, now)).toEqual({ ok: false, why: "day" });
    expect(l.reserve("b", 2, now + 86_400_000).ok).toBe(true);
  });
  it.each([[post("a b"), 400], [post(12), 400], [post("x".repeat(301)), 400], [post("Combien de voies ?", { origin: "https://other.test" }), 403], [new Request("https://x.test/api/sql"), 405], [new Request("https://x.test/api/x", { method: "POST" }), 404]] as [Request, number][])("refuses a bad request %#", async (r, status) => {
    const { d, calls } = deps();
    expect((await handle(r, d)).status).toBe(status);
    expect(calls()).toBe(0);
  });
});

describe("reading the model", () => {
  it("accepts a code fence and a thinking block", () => {
    expect(read(`<think>{no}</think>\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\``).sql).toBe(good.sql);
  });
  it("rejects prose and an answer without a query", () => {
    expect(() => read("Je ne sais pas")).toThrow(Unreadable);
    expect(() => read('{"possible": true, "sql": ""}')).toThrow(Unreadable);
  });
  it("never cuts a text: a paragraph where a few words were asked is left out", () => {
    // Written after the refusal seen on the live page on 22 December 2026 (its wording was not kept): the model hesitates between two tables.
    const manque = "Le département du Nord (59) est bien dans la liste des départements de la table dvf, mais la table caracteristiques ne précise pas quels départements elle contient. La colonne code_departement donne seulement des exemples (75, 2A, 971). Il n'est donc pas certain que les accidents du Nord soient disponibles. Si la table couvre tous les départements, la question est possible, sinon il faudrait une colonne de plus.";
    const refusal = { ...good, possible: false, sql: "", manque };
    expect(manque.length).toBeGreaterThan(400);
    expect(read(JSON.stringify(refusal)).manque).toBe("");
    // Short, but two sentences.
    expect(read(JSON.stringify({ ...refusal, manque: "Le Nord manque. Il faudrait une autre table." })).manque).toBe("");
    expect(read(JSON.stringify({ ...good, hypothese: manque })).hypothese).toBe("");
    expect(read(JSON.stringify({ ...good, phrase: manque })).phrase).toBe("");
    expect(() => read(JSON.stringify({ ...good, sql: `SELECT ${"1, ".repeat(2000)}1` }))).toThrow(Unreadable);
  });
  it("keeps a few words and one short sentence as they are", () => {
    const hypothese = "On considère qu'un accident est mortel si l'usager impliqué est marqué comme 'Tué'.";
    const d = read(JSON.stringify({ ...good, manque: "loyer du logement (ex. « 650 € »)", hypothese }));
    expect([d.manque, d.hypothese]).toEqual(["loyer du logement (ex. « 650 € »)", hypothese]);
  });
  it("tells the model what each table covers", () => {
    const tables = messages("x")[0].content.split("\n\n");
    const of = (name: string) => tables.find((x) => x.startsWith(`${name} (`))!;
    expect(of("dvf")).toContain("12 départements seulement");
    expect(of("caracteristiques")).toMatch(/tous les départements de métropole et d'outre-mer[\s\S]*code_departement[^\n]*106 codes[^\n]*« 59 » pour le Nord/);
    for (const name of ["lieux", "vehicules", "usagers"]) expect(of(name)).toContain("tous les départements");
  });
  it("does not tell the model about the traps or the computed column", () => {
    const text = messages("x")[0].content;
    expect(text).not.toMatch(/répété|plusieurs logements|logements_vente/);
    expect(text).toContain("valeur_fonciere");
  });
});

describe("SQL on screen", () => {
  it("lays out one line of SQL", () => {
    expect(pretty("SELECT avg(p) FROM (SELECT DISTINCT ON (id) * FROM dvf WHERE ((ville = 'Paris') AND (n = 1))) GROUP BY ville")).toBe(
      ["SELECT avg(p)", "FROM (", "  SELECT DISTINCT ON (id) *", "  FROM dvf", "  WHERE ville = 'Paris'", "    AND n = 1", ")", "GROUP BY ville"].join("\n"),
    );
  });
  it("keeps BETWEEN and text values whole", () => {
    expect(pretty("SELECT 1 FROM t WHERE d BETWEEN 1 AND 2 AND x = 'a AND b FROM c'")).toBe(["SELECT 1", "FROM t", "WHERE d BETWEEN 1 AND 2", "  AND x = 'a AND b FROM c'"].join("\n"));
  });
  it("writes IN again and indents a subquery in a condition", () => {
    expect(pretty("SELECT 1 FROM t WHERE ((a = 1) AND (b = ANY(SELECT b FROM u WHERE (c = 2))))")).toBe(["SELECT 1", "FROM t", "WHERE a = 1", "  AND b IN (", "    SELECT b", "    FROM u", "    WHERE c = 2", "  )"].join("\n"));
  });
  it("marks what changed", () => {
    expect(diff("a\nb\nc", "a\nc\nd").map((x) => x.mark + x.text)).toEqual([" a", "-b", " c", "+d"]);
  });
});

describe("the sentence of the model", () => {
  it("takes the figure whatever the placeholder is called, and writes the unit once", () => {
    expect(phrase("Le prix est de {prix_moyen} €.", "286 624 €", "€")).toBe("Le prix est de 286 624 €.");
    expect(phrase("Il y a eu {valeur} personnes tuées.", "416", "personnes")).toBe("Il y a eu 416 personnes tuées.");
    expect(phrase("On compte {valeur} à Lyon.", "12", "ventes")).toBe("On compte 12 ventes à Lyon.");
    expect(phrase("Il y a eu {valeur} cyclistes tués en 2025.", "250", "personnes")).toBe("Il y a eu 250 cyclistes tués en 2025.");
  });
  it("is dropped when a table is the answer and a placeholder is left", () => {
    expect(phrase("Le prix est de {prix_m2} par ville.", null, "€/m²")).toBe("");
    expect(phrase("Voici les cinq villes.", null, "")).toBe("Voici les cinq villes.");
  });
});

describe("comparing results", () => {
  it("ignores names, order of columns and extra columns", () => {
    expect(sameResult([{ ville: "Lyon", n: 10 }, { ville: "Paris", n: 5 }], [{ total: 5, v: "Paris", x: 1 }, { total: 10, v: "Lyon", x: 2 }])).toBe(true);
  });
  it("accepts rounding, not a wrong count", () => {
    expect(sameResult([{ a: 39.73 }], [{ b: 39.7 }])).toBe(true);
    expect(sameResult([{ a: 263 }], [{ b: 266 }])).toBe(false);
    expect(sameResult([{ a: 15.2 }], [{ b: 0.152 }], true)).toBe(true);
  });
  it("reads the month 01 as 1", () => {
    expect(sameResult([{ mois: 1, n: 7 }, { mois: 2, n: 5 }], [{ mois: "01", nb: 7 }, { mois: "02", nb: 5 }])).toBe(true);
    expect(sameResult([{ mois: 1, n: 7 }], [{ mois: "02", nb: 7 }])).toBe(false);
  });
  it("wants the same number of rows", () => {
    expect(sameResult([{ a: 1 }], [{ a: 1 }, { a: 2 }])).toBe(false);
  });
});
