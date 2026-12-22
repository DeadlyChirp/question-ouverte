// Screenshots for review. Needs a server on port 5184. Usage: node scripts/shots.mjs [name of a scene ...]
import { chromium } from "@playwright/test";
const want = process.argv.slice(2);
const browser = await chromium.launch();
const sizes = [["phone", 375, 740, 2], ["desk", 1280, 800, 1]];
for (const [name, width, height, scale] of sizes) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: name === "phone", isMobile: name === "phone", locale: "fr-FR" });
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  const shot = (n, full = false) => (!want.length || want.some((w) => n.startsWith(w)) ? page.screenshot({ path: `.shots/${name}-${n}.png`, fullPage: full }) : null);
  await page.goto("http://localhost:5184/", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await shot("0-closed");
  await page.click("#number");
  await page.waitForTimeout(420);
  await shot("1-flight");
  const seek = (t) => page.evaluate((v) => { const r = document.getElementById("time"); r.value = String(v); r.dispatchEvent(new Event("input")); }, t);
  for (const [n, t] of [["2-look", 2900], ["3-merge-a", 4400], ["4-merge-b", 6200], ["5-rest", 8600], ["6-remove", 11300], ["7-end", 13300]]) {
    await seek(t);
    await page.waitForTimeout(120);
    await shot(n);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.waitForFunction(() => document.getElementById("live").dataset.state, null, { timeout: 60000 }).catch(() => problems.push("live never settled"));
  console.log(name, "overflow", wide, "live:", await page.textContent("#live"));
  for (const part of ["ask", "measured", "know", "data"]) if (!want.length || want.includes(part)) await page.locator(`#${part}`).screenshot({ path: `.shots/${name}-s-${part}.png` });
  const buttons = page.locator("#suggestions button");
  for (let i = 0; i < (await buttons.count()); i++) {
    await buttons.nth(i).click();
    await page.waitForFunction(() => document.getElementById("answer").getAttribute("aria-busy") === "false", null, { timeout: 60000 });
    await page.waitForTimeout(150);
    if (!want.length || want.some((w) => `a${i}`.startsWith(w))) await page.locator("#answer").screenshot({ path: `.shots/${name}-a${i}.png` });
    const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (w > 0) problems.push(`answer ${i} overflows by ${w}`);
  }
  console.log(name, "problems", JSON.stringify(problems));
  await ctx.close();
}
// The English page. LIVE="a question" asks the model through the Worker as well, and spends about 14 neurons.
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const problems = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.push(m.text()));
  await page.goto("http://localhost:5184/?lang=en", { waitUntil: "load" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: ".shots/en-0.png" });
  const settled = () => page.waitForFunction(() => document.getElementById("answer").getAttribute("aria-busy") === "false", null, { timeout: 60000 });
  await page.locator("#suggestions button").first().click();
  await settled();
  await page.waitForTimeout(900);
  await page.screenshot({ path: ".shots/en-answer.png" });
  if (process.env.LIVE) {
    await page.fill("#q", process.env.LIVE);
    const start = Date.now();
    await page.keyboard.press("Enter");
    await settled();
    console.log("live question:", Date.now() - start, "ms:", (await page.textContent("#answer")).slice(0, 260));
    await page.locator("#answer").screenshot({ path: ".shots/en-live.png" });
  }
  console.log("english page problems", JSON.stringify(problems));
  await page.locator("#measured").screenshot({ path: ".shots/en-measured.png" });
  await page.close();
}
// What a visitor sees right after a question, and a withheld answer. The model is played by this script.
for (const [name, width, height] of [["phone", 375, 812], ["desk", 1280, 800]]) {
  const page = await browser.newPage({ viewport: { width, height }, locale: "fr-FR" });
  await page.route("**/api/sql", (r) => r.fulfill({ json: { model: "@cf/google/gemma-4-26b-a4b-it", draft: { possible: true, sql: "SELECT ville, avg(valeur_fonciere) AS prix_moyen FROM dvf GROUP BY ville ORDER BY prix_moyen DESC LIMIT 1", unite: "€/m²", phrase: "La ville la plus chère est {ville}.", hypothese: "On compare le prix moyen au mètre carré.", manque: "" } } }));
  await page.goto("http://localhost:5184/", { waitUntil: "load" });
  await page.locator("#suggestions button").first().click();
  await page.waitForFunction(() => document.querySelector("#answer .big"), null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `.shots/${name}-fold.png` });
  await page.fill("#q", "Quelle est la ville la plus chère ?");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#answer .withheld"), null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `.shots/${name}-withheld.png` });
  await page.evaluate(() => document.querySelectorAll("#answer details").forEach((d) => (d.open = true)));
  await page.locator("#answer").screenshot({ path: `.shots/${name}-panels.png` });
  await page.close();
}
// The number must fit at every width: its right edge, its red prints included, against the window.
for (const lang of ["fr", "en"]) for (const [width, height] of [[320, 640], [375, 740], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]]) {
  const page = await browser.newPage({ viewport: { width, height }, locale: "fr-FR" });
  await page.goto(`http://localhost:5184/?lang=${lang}`, { waitUntil: "load" });
  await page.waitForTimeout(400);
  const edge = () => page.evaluate(() => {
    const num = document.getElementById("num");
    const r = document.createRange();
    r.selectNodeContents(num);
    return Math.round(document.documentElement.clientWidth - r.getBoundingClientRect().right - 0.056 * parseFloat(getComputedStyle(num).fontSize));
  });
  const closed = await edge();
  if ([1024, 1440].includes(width)) await page.screenshot({ path: `.shots/${lang}-w${width}-0.png` });
  await page.click("#number");
  await page.waitForTimeout(3600);
  if ([1024, 1440].includes(width)) await page.screenshot({ path: `.shots/${lang}-w${width}-1.png` });
  console.log(`${lang} ${width}: room right of the number, closed ${closed} px, open ${await edge()} px; page scrolls sideways: ${await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)}`);
  await page.close();
}
await browser.close();
