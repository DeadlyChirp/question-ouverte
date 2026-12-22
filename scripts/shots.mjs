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
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.waitForFunction(() => document.getElementById("live").dataset.state, null, { timeout: 60000 }).catch(() => problems.push("live never settled"));
  console.log(name, "overflow", wide, "live:", await page.textContent("#live"));
  await shot("8-page", true);
  const buttons = page.locator("#suggestions button");
  for (let i = 0; i < (await buttons.count()); i++) {
    await buttons.nth(i).click();
    await page.waitForFunction(() => document.getElementById("answer").getAttribute("aria-busy") === "false", null, { timeout: 60000 });
    await page.waitForTimeout(150);
    if (!want.length || want.some((w) => `a${i}`.startsWith(w))) await page.locator("#answer").screenshot({ path: `.shots/${name}-a${i}.png` });
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (w > 0) problems.push(`answer ${i} overflows by ${w}`);
  }
  console.log(name, "problems", JSON.stringify(problems));
  await ctx.close();
}
await browser.close();
