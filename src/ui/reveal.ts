/** The reveal: the wrong number opens into the lines it was computed from, and falls as the repeated ones land on each other. */
import { buildMarks, FADE, layout, Ledger, LENGTH, medianOfSingles, phaseAt, progressAt, readSales, startOf, type Boxes, type Marks, type Sales } from "../core/field.ts";
import hero from "../data/hero.json";
import { fetchBytes } from "./engine.ts";
import { $, euro, whole } from "./lang.ts";
import { t } from "./text.ts";

const REDUCED = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Written with plain no-break spaces: the display face has no narrow one. */
const price = (x: number): string => euro(x).replace(/\u202f/g, "\u00a0");

export class Reveal {
  private readonly section = $("hero");
  private readonly button = $<HTMLButtonElement>("number");
  private readonly num = $("num");
  private readonly canvas = $<HTMLCanvasElement>("marks");
  private readonly field = $("field");
  private readonly spot = $("spot");
  private readonly tag = $("tag");
  private readonly caption = $("caption");
  private readonly sum = $("sum");
  private readonly median = $("median");
  private readonly range = $<HTMLInputElement>("time");
  private readonly key = $("key");
  private readonly steps = [...document.querySelectorAll<HTMLButtonElement>("#steps button")];

  private sales!: Sales;
  private marks!: Marks;
  private ledger!: Ledger;
  /** Median price of the sales left at the end, from the same lines as the average. */
  private middle = 0;
  private ready: Promise<void> | null = null;
  private a!: Boxes;
  private b!: Boxes;
  /** Where each mark starts: a point inside the digits. */
  private origin: Float32Array | null = null;
  private still: HTMLCanvasElement | null = null;
  private box = { x: 0, y: 0, w: 0, h: 0 };
  private dpr = 1;
  private time = 0;
  private frame = 0;
  private open = false;
  private demo = { sale: 0, first: 0, lines: 0 };
  private said = "";
  private readonly ink = css("--ink");
  private readonly red = css("--repeat");

  constructor() {
    this.show(hero.etapes[0].moyenne, 1);
    this.button.addEventListener("click", () => void this.touch());
    this.range.max = String(LENGTH);
    this.range.addEventListener("input", () => {
      this.pause();
      this.seek(Number(this.range.value));
    });
    const stops = [startOf("merge") - 1, startOf("rest"), LENGTH];
    this.steps.forEach((b, i) => b.addEventListener("click", () => (this.pause(), this.seek(stops[i]))));
    let width = innerWidth;
    addEventListener("resize", () => {
      // Phones fire resize when the address bar hides: only a new width changes the drawing.
      if (!this.open || innerWidth === width) return;
      width = innerWidth;
      this.origin = null;
      this.measure();
      this.seek(this.time);
    });
    // The lines are small (37 kB): fetched at once so that the touch answers without waiting.
    void this.prepare().catch(() => undefined);
  }

  private prepare(): Promise<void> {
    this.ready ??= fetchBytes("/data/hero.bin.gz").then((bytes) => {
      this.sales = readSales(bytes.buffer);
      this.marks = buildMarks(this.sales);
      this.ledger = new Ledger(this.sales, this.marks);
      this.middle = medianOfSingles(this.sales);
      let first = 0;
      let at = 0;
      this.sales.lines.forEach((k, sale) => {
        if (k > this.sales.lines[this.demo.sale]) this.demo.sale = sale;
      });
      for (let s = 0; s < this.demo.sale; s++) at += this.sales.lines[s];
      first = at;
      this.demo = { ...this.demo, first, lines: this.sales.lines[this.demo.sale] };
    });
    this.ready.catch(() => (this.ready = null));
    return this.ready;
  }

  private async touch(): Promise<void> {
    if (this.open) {
      // A second touch plays the film again.
      this.play(0);
      return;
    }
    try {
      await this.prepare();
    } catch {
      this.caption.textContent = t.reveal.failed;
      return;
    }
    this.open = true;
    const glyphs = REDUCED.matches ? null : this.sampleDigits();
    const before = this.button.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(this.num).fontSize);
    this.section.classList.add("open");
    this.button.setAttribute("aria-label", t.reveal.again);
    this.measure(glyphs);
    const after = this.button.getBoundingClientRect();
    const scale = size / parseFloat(getComputedStyle(this.num).fontSize);
    if (!REDUCED.matches && (scale !== 1 || before.top !== after.top))
      this.button.animate([{ transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${scale})` }, { transform: "none" }], { duration: 900, easing: "cubic-bezier(.6,0,.2,1)" });
    if (REDUCED.matches) this.seek(startOf("merge") - 1);
    else this.play(0);
    document.dispatchEvent(new CustomEvent("opened"));
  }

  /** Points inside the digits, read from the number as the browser drew it. Page coordinates. */
  private sampleDigits(): Float32Array {
    const style = getComputedStyle(this.num);
    const rect = this.num.getBoundingClientRect();
    const c = document.createElement("canvas");
    c.width = Math.ceil(rect.width);
    c.height = Math.ceil(rect.height);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    g.textBaseline = "alphabetic";
    const text = this.num.firstChild as Text;
    const m = g.measureText("0");
    const base = (rect.height - parseFloat(style.paddingBottom) + m.actualBoundingBoxAscent) / 2;
    const r = document.createRange();
    for (let i = 0; i < text.length; i++) {
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      g.fillText(text.data[i], r.getBoundingClientRect().left - rect.left, base);
    }
    const pixels = g.getImageData(0, 0, c.width, c.height).data;
    const inside: number[] = [];
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) inside.push((i - 3) / 4);
    const out = new Float32Array(this.marks.n * 2);
    for (let i = 0; i < this.marks.n; i++) {
      // A fixed stride through the glyph pixels: scattered, and the same at each run.
      const p = inside[Math.floor((((i * 0.618033988749895) % 1) * inside.length))] ?? 0;
      out[i * 2] = rect.left + scrollX + (p % c.width) + ((i * 0.37) % 1);
      out[i * 2 + 1] = rect.top + scrollY + Math.floor(p / c.width) + ((i * 0.71) % 1);
    }
    return out;
  }

  private measure(glyphs?: Float32Array | null): void {
    const host = this.section.getBoundingClientRect();
    const top = this.field.getBoundingClientRect().top + scrollY;
    const controls = $("controls").offsetHeight;
    const free = innerHeight - top - controls - 20;
    this.field.style.height = `${Math.round(Math.max(innerWidth < 700 ? 250 : 300, Math.min(620, free)))}px`;
    const f = this.field.getBoundingClientRect();
    this.box = { x: f.left - host.left, y: f.top - host.top, w: f.width, h: f.height };
    const h = this.box.y + this.box.h + 2;
    // Always two pixels per point: the smallest marks are 2 points wide and would show a moiré at one.
    this.dpr = 2;
    this.canvas.width = Math.round(host.width * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${host.width}px`;
    this.canvas.style.height = `${h}px`;
    this.a = layout(this.sales, this.marks, this.box.w, this.box.h, () => true);
    this.b = layout(this.sales, this.marks, this.box.w, this.box.h, (i) => this.marks.block[i] === 0);
    for (const l of [this.a, this.b]) for (let i = 0; i < l.length; i += 4) (l[i] += this.box.x), (l[i + 1] += this.box.y);
    if (glyphs) {
      this.origin = glyphs;
      for (let i = 0; i < glyphs.length; i += 2) (glyphs[i] -= host.left + scrollX), (glyphs[i + 1] -= host.top + scrollY);
    }
    // Lines that never move until the end are drawn once.
    this.still = document.createElement("canvas");
    this.still.width = this.canvas.width;
    this.still.height = this.canvas.height;
    const g = this.still.getContext("2d")!;
    g.scale(this.dpr, this.dpr);
    g.fillStyle = this.ink;
    for (let i = 0; i < this.marks.n; i++) if (!this.marks.block[i]) this.tile(g, this.a, i);
    // A frame around the lines of one sale. Its label sits inside when there is room, else to its right.
    let [x0, y0, x1, y1] = [Infinity, Infinity, 0, 0];
    for (let i = this.demo.first; i < this.demo.first + this.demo.lines; i++) {
      const k = i * 4;
      x0 = Math.min(x0, this.a[k]);
      y0 = Math.min(y0, this.a[k + 1]);
      x1 = Math.max(x1, this.a[k] + this.a[k + 2]);
      y1 = Math.max(y1, this.a[k + 1] + this.a[k + 3]);
    }
    const wide = x1 - x0 - 1;
    const high = y1 - y0 - 1;
    Object.assign(this.spot.style, { left: `${x0 - this.box.x}px`, top: `${y0 - this.box.y}px`, width: `${wide}px`, height: `${high}px` });
    const beside = wide < 170;
    this.tag.style.left = `${beside ? wide + 3 : (wide - 148) / 2}px`;
    this.tag.style.top = `${beside ? -3 : high / 2 - 30}px`;
  }

  private tile(g: CanvasRenderingContext2D, l: Boxes, i: number): void {
    const k = i * 4;
    this.rect(g, l[k], l[k + 1], l[k + 2], l[k + 3]);
  }
  private rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    const gap = Math.min(1, 0.17 * Math.min(w, h));
    g.fillRect(x, y, Math.max(0.3, w - gap), Math.max(0.3, h - gap));
  }

  private play(from: number): void {
    this.pause();
    if (REDUCED.matches) return this.seek(startOf("merge") - 1);
    const start = performance.now() - from;
    const tick = (now: number): void => {
      this.seek(Math.min(LENGTH, now - start));
      if (this.time < LENGTH) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
  private pause(): void {
    cancelAnimationFrame(this.frame);
  }

  /** Draws the page as it is at one moment. Everything on screen is a function of `time`. */
  seek(time: number): void {
    this.time = Math.max(0, time);
    const { phase, p } = phaseAt(this.time);
    const { merge, removal } = progressAt(this.time);
    const r = this.ledger.at(merge, removal);
    const [lines, sales, single] = hero.etapes.map((e) => e.n);
    this.show(r.mean, (Math.max(r.n, sales) - sales) / (lines - sales));
    const unit = r.n > sales ? t.reveal.lines : t.reveal.sales;
    this.sum.textContent = `${euro(r.sum)} ÷ ${whole(r.n)} ${unit}`;
    this.range.value = String(this.time);
    this.range.setAttribute("aria-valuetext", `${euro(r.mean)}, ${whole(r.n)} ${unit}`);
    const stage = this.time >= LENGTH ? 2 : this.time >= startOf("rest") ? 1 : 0;
    this.steps.forEach((b, i) => b.setAttribute("aria-pressed", String(i === stage)));
    this.say(phase);
    this.spot.hidden = !(phase === "look" || (phase === "merge" && p < 0.36));
    this.tag.textContent = phase === "merge" && p >= 0.3 ? t.reveal.tagAfter(hero.exemple.prix) : t.reveal.tag(hero.exemple.lignes, hero.exemple.prix);
    const area = this.box.w * this.box.h;
    const scale = area / (removal >= 1 ? hero.etapes[2].somme : hero.etapes[0].somme);
    const side = Math.sqrt(1e7 * (phase === "gather" ? area / hero.etapes[0].somme + (scale - area / hero.etapes[0].somme) * ease(p) : scale));
    this.key.style.setProperty("--side", `${side}px`);
    this.section.dataset.phase = phase;
    this.draw(phase, p, merge, removal);
    void single;
  }

  private show(mean: number, repeated: number): void {
    const s = price(mean);
    this.num.textContent = s;
    this.num.dataset.echo = s;
    this.num.style.setProperty("--echo", String(repeated));
  }

  private say(phase: string): void {
    const key = phase === "gather" ? "end" : phase;
    if (key === this.said) return;
    this.said = key;
    const [lines, sales, last] = hero.etapes;
    const single = { ...last, mediane: this.middle };
    this.median.textContent = key === "end" ? t.reveal.median(this.middle, single.n) : "";
    this.caption.textContent = t.reveal.captions[key as keyof typeof t.reveal.captions]({ lines, sales, single });
  }

  private draw(phase: string, p: number, merge: number, removal: number): void {
    const g = this.canvas.getContext("2d")!;
    const { marks: m, a, b } = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (phase === "open" && this.origin) {
      const o = this.origin;
      g.fillStyle = this.ink;
      for (let i = 0; i < m.n; i++) {
        const late = ((i * 0.618033988749895) % 1) * 0.35;
        const e = ease(clamp((p - late) / 0.65));
        const k = i * 4;
        const w = 1.6 + (a[k + 2] - 1.6) * e;
        const h = 1.6 + (a[k + 3] - 1.6) * e;
        this.rect(g, o[i * 2] + (a[k] - o[i * 2]) * e, o[i * 2 + 1] + (a[k + 1] - o[i * 2 + 1]) * e, w, h);
      }
      return;
    }
    if (phase === "gather" || phase === "end") {
      const e = phase === "end" ? 1 : ease(p);
      g.fillStyle = this.ink;
      for (let i = 0; i < m.n; i++) {
        if (m.block[i]) continue;
        const k = i * 4;
        this.rect(g, a[k] + (b[k] - a[k]) * e, a[k + 1] + (b[k + 1] - a[k + 1]) * e, a[k + 2] + (b[k + 2] - a[k + 2]) * e, a[k + 3] + (b[k + 3] - a[k + 3]) * e);
      }
      return;
    }
    g.drawImage(this.still!, 0, 0, this.canvas.width / this.dpr, this.canvas.height / this.dpr);
    // First lines of the sales of several homes.
    g.fillStyle = this.ink;
    for (const i of m.leaving) {
      const gone = removal > 0 ? clamp((removal - m.leave[i]) / FADE) : 0;
      if (gone >= 1) continue;
      const k = i * 4;
      if (gone === 0) this.tile(g, a, i);
      else {
        g.globalAlpha = 1 - gone;
        g.strokeStyle = this.ink;
        g.lineWidth = 1;
        const s = 1 - 0.25 * ease(gone);
        const w = a[k + 2] * s;
        const h = a[k + 3] * s;
        g.strokeRect(a[k] + (a[k + 2] - w) / 2 + 0.5, a[k + 1] + (a[k + 3] - h) / 2 + 0.5, Math.max(0.2, w - 1.5), Math.max(0.2, h - 1.5));
        g.globalAlpha = 1;
      }
    }
    // The repetitions: red from the moment the page says so, then sliding onto the first line of their sale.
    const shown = phase === "look" ? Math.floor(clamp(p / 0.3) * m.landing.length) : phase === "open" ? 0 : m.landing.length;
    for (let j = m.landing.length - 1; j >= 0; j--) {
      const i = m.landing[j];
      if (m.to[i] <= merge && merge > 0) continue;
      g.fillStyle = j < shown ? this.red : this.ink;
      const e = ease(clamp((merge - m.from[i]) / (m.to[i] - m.from[i])));
      const k = i * 4;
      const f = (i - m.rank[i]) * 4;
      this.rect(g, a[k] + (a[f] - a[k]) * e, a[k + 1] + (a[f + 1] - a[k + 1]) * e, a[k + 2] + (a[f + 2] - a[k + 2]) * e, a[k + 3] + (a[f + 3] - a[k + 3]) * e);
    }
  }

  /** Compares the lines on screen with what DuckDB finds in the published file. */
  async agrees(rows: { moyenne: unknown; n: unknown; mediane?: unknown }[]): Promise<boolean> {
    await this.prepare();
    const mine = [this.ledger.at(0, 0), this.ledger.at(1, 0), this.ledger.at(1, 1)];
    if (Math.abs(Number(rows[2].mediane) - this.middle) >= 0.01) return false;
    return rows.every((r, i) => Number(r.n) === mine[i].n && Math.abs(Number(r.moyenne) - mine[i].mean) < 0.01 && Math.abs(mine[i].mean - hero.etapes[i].moyenne) < 0.01);
  }
}
