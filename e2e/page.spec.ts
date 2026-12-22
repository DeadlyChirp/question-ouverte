import { expect, test, type Page } from "@playwright/test";
import hero from "../src/data/hero.json" with { type: "json" };
import list from "../src/data/stored.json" with { type: "json" };
import type { Stored } from "../src/ui/ask.ts";

/** Nothing outside this origin, no error in the console, and the model out of reach. */
async function open(page: Page, path = "/"): Promise<{ problems: string[]; outside: string[] }> {
  const problems: string[] = [];
  const outside: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith("http://localhost:5184/") && outside.push(r.url()));
  await page.route("**/api/**", (r) => r.abort());
  await page.goto(path);
  return { problems, outside };
}
const digits = (s: string | null): number => Number((s ?? "").replace(/[^\d]/g, ""));
const [lines, sales, single] = hero.etapes.map((e) => Math.round(e.moyenne));
const median = Math.round(hero.etapes[2].mediane!);
const answer = (page: Page) => page.locator("#answer[aria-busy=false]");
const stored = list as Stored[];
const french = stored.filter((s) => s.lang === "fr");

/** Answers the next live question with this query, as if the model had written it. */
async function modelSays(page: Page, draft: Partial<Stored["draft"]>): Promise<void> {
  await page.unroute("**/api/**");
  await page.route("**/api/sql", (r) => r.fulfill({ json: { model: "test", draft: { possible: true, sql: "", phrase: "", unite: "", hypothese: "", manque: "", ...draft } } }));
}
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the number opens, falls and ends at the right value, and DuckDB agrees", async ({ page }) => {
  const seen = await open(page);
  expect(digits(await page.textContent("#num"))).toBe(lines);
  // The line under the opening says that the number was found again, without giving the next ones away.
  await expect(page.locator("#live")).toHaveAttribute("data-state", "ok");
  expect(digits(await page.textContent("#live"))).toBe(0);
  await page.click("#number");
  const values: number[] = [];
  await expect
    .poll(async () => {
      values.push(digits(await page.textContent("#num")));
      return values.at(-1);
    }, { intervals: [120], timeout: 40_000 })
    .toBe(single);
  for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
  expect(new Set(values).size).toBeGreaterThan(8);
  // The median comes with the last caption, once the last sale has left.
  await expect.poll(async () => digits((await page.textContent("#median"))!.split(":")[1] ?? "")).toBe(median);
  const said = (await page.textContent("#live"))!.replace(/\s/g, "");
  for (const n of [lines, sales, single, median]) expect(said).toContain(String(n));
  expect(seen).toEqual({ problems: [], outside: [] });
});

test("the sum divided by the count is the number, wherever the slider is", async ({ page }) => {
  await open(page);
  await page.click("#number");
  await page.locator("#steps button").nth(1).click();
  expect(digits(await page.textContent("#num"))).toBe(sales);
  const slider = page.locator("#time");
  const max = Number(await slider.getAttribute("max"));
  for (const share of [0.3, 0.45, 0.55, 0.62, 0.9, 1]) {
    await slider.evaluate((r: HTMLInputElement, v) => {
      r.value = String(v);
      r.dispatchEvent(new Event("input"));
    }, max * share);
    const [sum, n] = (await page.textContent("#sum"))!.split("÷").map(digits);
    expect(Math.abs(Math.round(sum / n) - digits(await page.textContent("#num")))).toBeLessThanOrEqual(1);
  }
});

test("a stored question is computed live, repaired and explained without the model", async ({ page }) => {
  const seen = await open(page);
  test.skip(french.length < 3, "no stored answers yet");
  await page.getByRole("button", { name: french[0].question }).click();
  await expect(answer(page).locator(".big")).toBeVisible();
  await expect(answer(page).locator(".before .misprint")).toBeVisible();
  await expect(answer(page).locator(".checks li.repaired").first()).toBeVisible();
  await expect(answer(page).locator(".diff ins").first()).toBeVisible();
  await page.getByRole("button", { name: french[2].question }).click();
  await expect(answer(page).locator("h3")).toHaveText(french[2].question);
  await expect(answer(page).locator(".big")).toContainText(/2\D065/);
  expect(seen).toEqual({ problems: [], outside: [] });
});

test("a question without an answer in the data is refused", async ({ page }) => {
  await open(page);
  const refused = french.find((s) => !s.draft.possible);
  test.skip(!refused, "no stored refusal yet");
  await page.getByRole("button", { name: refused!.question }).click();
  await expect(answer(page).locator(".no")).toBeVisible();
});

test("says what to do when the model cannot be reached, and when the question is empty", async ({ page }) => {
  await open(page);
  await page.click(".go");
  await expect(page.locator("#form-error")).not.toBeEmpty();
  await page.fill("#q", "Combien d'accidents dans le Nord en 2025 ?");
  await page.keyboard.press("Enter");
  await expect(answer(page).locator(".bad")).toContainText("injoignable");
});

test("a query that must not run is stopped in the browser", async ({ page }) => {
  await open(page);
  await page.unroute("**/api/**");
  await page.route("**/api/sql", (r) => r.fulfill({ json: { model: "test", draft: { possible: true, sql: "SELECT * FROM read_csv('https://example.org/x.csv')", phrase: "", unite: "", hypothese: "", manque: "" } } }));
  await page.fill("#q", "Combien de ventes au total ?");
  await page.keyboard.press("Enter");
  await expect(answer(page).locator(".bad")).toContainText("interdite");
});

test("keyboard, English, no sideways scroll", async ({ page }) => {
  await open(page, "/?lang=en");
  await expect(page.locator("h1")).toHaveText("What does a flat cost in Paris?");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.locator("#number").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#hero")).toHaveClass(/open/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("reduced motion shows the three moments without a film", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.click("#number");
  await page.waitForTimeout(400);
  expect(digits(await page.textContent("#num"))).toBe(lines);
  await page.locator("#steps button").nth(2).click();
  expect(digits(await page.textContent("#num"))).toBe(single);
});

/** The query that gave « Labarde, 4 438 617 €/m² » on the live page. */
const LABARDE = {
  sql: "SELECT ville, avg(valeur_fonciere) AS prix_moyen FROM dvf GROUP BY ville ORDER BY prix_moyen DESC LIMIT 1",
  unite: "€/m²",
  phrase: "La ville la plus chère est {ville}.",
  hypothese: "On compare le prix moyen au mètre carré.",
};

test("a result with a failed check is withheld: no figure, no table, the reason first", async ({ page }) => {
  await open(page);
  await modelSays(page, LABARDE);
  await page.fill("#q", "Quelle est la ville la plus chère ?");
  await page.keyboard.press("Enter");
  await expect(answer(page).locator(".withheld")).toContainText("ne divise aucun prix par une surface");
  await expect(answer(page).locator(".big, .phrase, .before")).toHaveCount(0);
  const rows = answer(page).locator("table", { hasText: "Labarde" });
  await expect(rows).toBeHidden();
  await expect(answer(page).locator(".checks li").first()).toHaveClass("fail");
  await answer(page).locator("> details > summary").click();
  await expect(rows).toBeVisible();
  // The unit that was wrong is not written next to the figure.
  await expect(rows.locator("tbody")).not.toContainText("m²");
});

for (const [width, height] of [[1280, 800], [375, 812]] as const)
  test(`the corrected number is in sight after a question, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const place = () =>
      page.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { heading: Math.round(box("#answer h3").top), top: box("#answer .big").top, bottom: box("#answer .big").bottom };
      });
    for (const q of [french[0], french[2]]) {
      await page.getByRole("button", { name: q.question }).click();
      await expect(answer(page).locator("h3")).toHaveText(q.question);
      await expect(answer(page).locator(".big")).toBeVisible();
      // The page glides there: wait until it has stopped.
      await expect.poll(async () => (await place()).heading, { timeout: 10_000 }).toBeLessThan(80);
      const p = await place();
      expect(p.heading).toBeGreaterThanOrEqual(0);
      expect(p.top).toBeGreaterThan(p.heading);
      expect(p.bottom).toBeLessThanOrEqual(height);
    }
  });

test("reduced motion goes to the answer at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const top = await page.getByRole("button", { name: french[0].question }).evaluate((b: HTMLButtonElement) => {
    b.click();
    return document.querySelector("#answer h3")!.getBoundingClientRect().top;
  });
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(80);
});

for (const width of [375, 1280])
  test(`nothing overflows with every panel open, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await page.click("#number");
    for (const q of french.filter((s) => s.draft.possible)) {
      await page.getByRole("button", { name: q.question }).click();
      await expect(answer(page).locator("h3")).toHaveText(q.question);
      await expect(answer(page).locator(".checks")).toBeVisible();
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      const [checks, query] = await page.evaluate(() => [Math.max(...[...document.querySelectorAll(".checks pre")].map((x) => x.getBoundingClientRect().right)), document.querySelector(".query")!.getBoundingClientRect().left]);
      if (width >= 1100) expect(checks).toBeLessThanOrEqual(query);
    }
  });

for (const lang of ["fr", "en"])
  test(`the opening number touches nothing and fits, in ${lang}`, async ({ page }) => {
    for (const width of [320, 375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, `/?lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);
      const r = await page.evaluate(() => {
        const num = document.getElementById("num")!;
        const style = getComputedStyle(num);
        const size = parseFloat(style.fontSize);
        const text = document.createRange();
        text.selectNodeContents(num);
        const right = text.getBoundingClientRect().right + 0.056 * size;
        // Lowest ink: the base line, what the commas have below it, and the shift of the red prints.
        const g = document.createElement("canvas").getContext("2d")!;
        g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const mark = document.createElement("span");
        mark.style.cssText = "display:inline-block;width:0;height:0";
        num.append(mark);
        const low = mark.getBoundingClientRect().bottom + g.measureText(num.textContent!).actualBoundingBoxDescent + 0.056 * size;
        mark.remove();
        return { room: document.documentElement.clientWidth - right, gap: document.querySelector(".closed")!.getBoundingClientRect().top - low };
      });
      expect.soft(r.room, `right edge at ${width}`).toBeGreaterThanOrEqual(0);
      expect.soft(r.gap, `below the number at ${width}`).toBeGreaterThanOrEqual(0);
      expect.soft(await sideways(page), `sideways at ${width}`).toBeLessThanOrEqual(0);
    }
  });
