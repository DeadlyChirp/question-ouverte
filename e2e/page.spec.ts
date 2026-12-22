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
const answer = (page: Page) => page.locator("#answer[aria-busy=false]");
const stored = list as Stored[];
const french = stored.filter((s) => s.lang === "fr");

test("the number opens, falls and ends at the right value, and DuckDB agrees", async ({ page }) => {
  const seen = await open(page);
  expect(digits(await page.textContent("#num"))).toBe(lines);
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
  await expect(page.locator("#live")).toHaveAttribute("data-state", "ok");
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
  await expect(answer(page).locator(".before s")).toBeVisible();
  await expect(answer(page).locator(".checks li.repaired").first()).toBeVisible();
  await expect(answer(page).locator(".diff ins").first()).toBeVisible();
  await page.getByRole("button", { name: french[2].question }).click();
  await expect(answer(page).locator("h3")).toHaveText(french[2].question);
  await expect(answer(page).locator(".big")).toContainText("416");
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
