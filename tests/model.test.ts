import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { handle, type Deps } from "../worker/api.ts";
import { DAY_LIMIT, HOUR_LIMIT, Ledger, type Sql } from "../worker/ledger.ts";
import { sameResult } from "../src/core/compare.ts";
import { messages, read, Unreadable } from "../src/core/model.ts";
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
  it("marks what changed", () => {
    expect(diff("a\nb\nc", "a\nc\nd").map((x) => x.mark + x.text)).toEqual([" a", "-b", " c", "+d"]);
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
  it("wants the same number of rows", () => {
    expect(sameResult([{ a: 1 }], [{ a: 1 }, { a: 2 }])).toBe(false);
  });
});
