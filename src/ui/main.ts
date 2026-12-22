import "@fontsource-variable/antonio/wght.css";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./styles.css";
import hero from "../data/hero.json";
import stored from "../data/stored.json";
import { Ask, type Ready, type Stored } from "./ask.ts";
import { ACCIDENT_FILES, Duck, DVF_FILES } from "./engine.ts";
import { $, el, lang, typo } from "./lang.ts";
import { Reveal } from "./reveal.ts";
import { contract, evaluation, sources } from "./sections.ts";
import { t } from "./text.ts";

document.documentElement.lang = lang;
document.title = t.title;
for (const node of document.querySelectorAll<HTMLElement>("[data-t]")) {
  const value = node.dataset.t!.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], t);
  node.textContent = String(value);
}
for (const a of document.querySelectorAll<HTMLAnchorElement>("[data-lang]")) if (a.dataset.lang === lang) a.setAttribute("aria-current", "true");
$("question").textContent = t.question;
const steps = { lines: hero.etapes[0], sales: hero.etapes[1], single: { ...hero.etapes[2], mediane: hero.etapes[2].mediane! } };
document.querySelectorAll("#steps button").forEach((b, i) => (b.textContent = t.reveal.steps(steps)[i]));
$("time").setAttribute("aria-label", t.reveal.slider);
$("query-list").append(...hero.etapes.map((e, i) => el("div", null, el("h3", null, t.reveal.queryNames[i]), el("pre.sql", { tabindex: "0" }, e.sql), /logements_vente/.test(e.sql) ? el("p.note", null, t.reveal.column) : "")));
const [before, after] = t.foot.split("{name}");
$("foot").append(before, el("a", { href: "https://portfolio.longtang.workers.dev", rel: "author" }, "Thanh Long Tang"), after);
$("contract").append(...contract());
$("evaluation").append(...evaluation());
$("sources").append(...sources());

const live = $("live");
const reveal = new Reveal();

/** The engine starts once, whoever asks first. Paris 2025 is enough for the first number; questions need every table. */
let engine: Promise<Duck> | null = null;
let onEngine: (a: number, b: number) => void = () => undefined;
const start = (): Promise<Duck> => {
  engine ??= Duck.start((a, b) => onEngine(a, b));
  engine.catch(() => (engine = null));
  return engine;
};
let all: Promise<void> | null = null;
let onData: (a: number, b: number) => void = () => undefined;
const ready: Ready = async (e, d) => {
  onEngine = e;
  onData = d;
  const duck = await start();
  all ??= duck.load([...DVF_FILES, ...ACCIDENT_FILES], (a, b) => onData(a, b));
  all.catch(() => (all = null));
  await all;
  return duck;
};

/** Runs the three queries of the reveal in the browser and compares them with the marks on screen. */
let proved = false;
async function prove(): Promise<void> {
  if (proved) return;
  proved = true;
  onEngine = (a, b) => (live.textContent = `${t.live.before(hero.calculeLe)} ${t.live.engine(a, b)}`);
  try {
    const duck = await start();
    live.textContent = `${t.live.before(hero.calculeLe)} ${t.live.data}`;
    await duck.load(["dvf-75"]);
    const rows = [];
    for (const e of hero.etapes) rows.push((await duck.run(e.sql))[0] as { moyenne: unknown; n: unknown; mediane?: unknown });
    const same = await reveal.agrees(rows);
    // The three numbers are the reveal: they are not written here before the visitor has touched the first one.
    const say = (): void => void (live.textContent = !same ? t.live.off : $("hero").classList.contains("open") ? t.live.ok(steps) : t.live.same);
    say();
    document.addEventListener("opened", say, { once: true });
    live.dataset.state = same ? "ok" : "off";
  } catch {
    live.textContent = t.live.failed;
    live.dataset.state = "failed";
  }
}
live.textContent = `${t.live.before(hero.calculeLe)} ${t.live.wait}`;
document.addEventListener("opened", () => void prove(), { once: true });
// Eight megabytes are not taken without asking on a metered connection; elsewhere the engine warms up behind the first screen.
const saver = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
if (!saver) addEventListener("load", () => setTimeout(() => void prove(), 1200));

new Ask(ready, stored as Stored[]);
void typo;
