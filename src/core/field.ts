/**
 * The reveal as pure data: where each line of the file sits, and what the average is at any moment.
 * The number on screen is always sum / count of the marks that are still standing, never an eased value.
 */

export interface Sales {
  /** Price of the sale in euros. */
  price: Float64Array;
  /** How many flats the sale holds: the file repeats the price on that many lines. */
  lines: Uint16Array;
  /** 1 when the sale is not the sale of one single home. */
  block: Uint8Array;
}

/** Reads hero.bin: n (uint32), padding (uint32), n prices (float64), n line counts (uint16), n flags (uint8). */
export function readSales(buffer: ArrayBuffer): Sales {
  const n = new Uint32Array(buffer, 0, 1)[0];
  if (buffer.byteLength !== 8 + n * 11) throw new Error("hero.bin: unexpected length");
  return { price: new Float64Array(buffer, 8, n), lines: new Uint16Array(buffer, 8 + n * 8, n), block: new Uint8Array(buffer, 8 + n * 10, n) };
}

/** Median price of the sales of one single home. */
export function medianOfSingles(s: Sales): number {
  const p = s.price.filter((_, i) => s.block[i] === 0).sort();
  const half = p.length >> 1;
  return p.length % 2 ? p[half] : (p[half - 1] + p[half]) / 2;
}

export interface Marks {
  /** Number of marks: one per line of the file. */
  n: number;
  sale: Uint32Array;
  /** 0 for the first line of a sale, 1, 2, 3... for its repetitions. */
  rank: Uint16Array;
  /** 1 when the sale is not the sale of one single flat. */
  block: Uint8Array;
  /** When the mark leaves its place and when it has landed, both in 0..1 of the merge. First lines never move: -1. */
  from: Float32Array;
  to: Float32Array;
  /** Repetitions in the order they land. */
  landing: Uint32Array;
  /** When a sale of several flats leaves, in 0..1 of the removal. */
  leave: Float32Array;
  leaving: Uint32Array;
}

const DEMO = 0.3;

interface Turn {
  /** Position in the wave, 0..1. */
  q: number;
  /** Delay inside the batch, 0..1. 0 for the dear group that leads it. */
  delay: number;
}

/**
 * When each group of lines goes, so that the average falls all the way instead of passing below its last value and coming back.
 * With `end` the last average, mean - end = (what the groups still here add above `end`) / (lines still here). A dear group lowers
 * that excess, a cheap one raises it. So the groups go in batches: one dear group, and with it the share of cheap ones that its
 * own weight can pay for. Every average shown stays the true average of the lines that remain; only the order is chosen.
 */
function falling(groups: { id: number; price: number; lines: number }[], sum: number, n: number): Map<number, Turn> {
  const end = (sum - groups.reduce((a, g) => a + g.price * g.lines, 0)) / (n - groups.reduce((a, g) => a + g.lines, 0));
  const weighed = groups.map((g) => ({ id: g.id, excess: (g.price - end) * g.lines }));
  const dear = weighed.filter((g) => g.excess > 0).sort((x, y) => y.excess - x.excess || x.id - y.id);
  const cheap = weighed.filter((g) => g.excess <= 0).sort((x, y) => x.excess - y.excess || x.id - y.id);
  const total = (list: { excess: number }[]): number => list.reduce((a, g) => a + g.excess, 0);
  const [allDear, allCheap] = [total(dear), total(cheap)];
  const out = new Map<number, Turn>();
  let paid = 0;
  let c = 0;
  let used = 0;
  dear.forEach((g, i) => {
    const q = i / dear.length;
    out.set(g.id, { q, delay: 0 });
    paid += g.excess;
    const first = c;
    while (c < cheap.length && (i === dear.length - 1 || (used + cheap[c].excess) / (allCheap || -1) <= paid / allDear)) used += cheap[c++].excess;
    for (let j = first; j < c; j++) out.set(cheap[j].id, { q, delay: (j - first + 1) / (c - first) });
  });
  for (; c < cheap.length; c++) out.set(cheap[c].id, { q: 1, delay: 0 });
  return out;
}

export function buildMarks(s: Sales): Marks {
  let n = 0;
  for (const k of s.lines) n += k;
  const m: Marks = {
    n,
    sale: new Uint32Array(n),
    rank: new Uint16Array(n),
    block: new Uint8Array(n),
    from: new Float32Array(n).fill(-1),
    to: new Float32Array(n).fill(-1),
    landing: new Uint32Array(0),
    leave: new Float32Array(n).fill(-1),
    leaving: new Uint32Array(0),
  };
  let demo = 0;
  let total = 0;
  for (let sale = 0; sale < s.lines.length; sale++) {
    if (s.lines[sale] > s.lines[demo]) demo = sale;
    total += s.price[sale] * s.lines[sale];
  }
  const groups = (keep: (sale: number) => boolean, lines: (sale: number) => number) => Array.from(s.lines, (_, id) => id).filter(keep).map((id) => ({ id, price: s.price[id], lines: lines(id) }));
  // The sale with the most lines goes first and alone.
  const extra = s.lines[demo] - 1;
  const merging = groups((id) => s.lines[id] > 1 && id !== demo, (id) => s.lines[id] - 1);
  const turn = falling(merging, total - s.price[demo] * extra, n - extra);
  const once = s.price.reduce((a, p) => a + p, 0);
  const away = falling(groups((id) => s.block[id] === 1, () => 1), once, s.lines.length);
  const landing: number[] = [];
  const leaving: number[] = [];
  let i = 0;
  for (let sale = 0; sale < s.price.length; sale++) {
    const k = s.lines[sale];
    const block = s.block[sale] === 1;
    // The first sale goes slowly enough to be followed. The others follow in a wave.
    const start = sale === demo ? 0 : DEMO + (0.98 - DEMO - 0.12) * Math.pow(turn.get(sale)?.q ?? 0, 0.5);
    const span = sale === demo ? DEMO : 0.12;
    for (let j = 0; j < k; j++, i++) {
      m.sale[i] = sale;
      m.rank[i] = j;
      m.block[i] = block ? 1 : 0;
      if (j > 0) {
        const delay = turn.get(sale)?.delay ?? 0;
        const spread = delay || (k > 2 ? (j - 1) / (k - 2) : 0);
        m.from[i] = start + span * 0.5 * spread;
        m.to[i] = m.from[i] + span * 0.5;
        landing.push(i);
      } else if (block) {
        leaving.push(i);
      }
    }
  }
  for (const mark of leaving) m.leave[mark] = 0.7 * Math.sqrt(away.get(m.sale[mark])!.q);
  leaving.sort((x, y) => m.leave[x] - m.leave[y] || x - y);
  m.landing = Uint32Array.from(landing).sort((x, y) => m.to[x] - m.to[y] || x - y);
  m.leaving = Uint32Array.from(leaving);
  return m;
}
/** A sale that leaves is out of the average as soon as it starts to fade. */
export const FADE = 0.3;

export interface Reading {
  sum: number;
  n: number;
  mean: number;
}

/** Running totals, so that the average at any moment costs two look-ups instead of 37,033 additions. */
export class Ledger {
  readonly total: number;
  private readonly landed: Float64Array;
  private readonly left: Float64Array;
  private readonly m: Marks;
  constructor(s: Sales, m: Marks) {
    this.m = m;
    let total = 0;
    for (let i = 0; i < m.n; i++) total += s.price[m.sale[i]];
    this.total = total;
    this.landed = running(m.landing, m, s);
    this.left = running(m.leaving, m, s);
  }
  /** `merge` and `removal` are the progress of the two moments, 0 to 1. */
  at(merge: number, removal: number): Reading {
    const k = countUpTo(this.m.landing, this.m.to, merge);
    const q = removal > 0 ? countUpTo(this.m.leaving, this.m.leave, removal) : 0;
    const sum = this.total - this.landed[k] - this.left[q];
    const n = this.m.n - k - q;
    return { sum, n, mean: sum / n };
  }
}

function running(order: Uint32Array, m: Marks, s: Sales): Float64Array {
  const out = new Float64Array(order.length + 1);
  for (let i = 0; i < order.length; i++) out[i + 1] = out[i] + s.price[m.sale[order[i]]];
  return out;
}

/** How many of the sorted moments are at or before `t`. */
function countUpTo(order: Uint32Array, moment: Float32Array, t: number): number {
  let lo = 0;
  let hi = order.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (moment[order[mid]] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** x, y, w, h of every mark. */
export type Boxes = Float32Array;

/**
 * Squarified treemap of the sales, then each sale is cut into as many equal tiles as it has lines.
 * One tile is one line of the file and its area is the euros that line adds to the sum.
 * `keep` says which marks are laid out; the others get an empty box.
 */
export function layout(s: Sales, m: Marks, width: number, height: number, keep: (mark: number) => boolean): Boxes {
  const out = new Float32Array(m.n * 4);
  const first: number[] = [];
  const count: number[] = [];
  const area: number[] = [];
  let total = 0;
  for (let i = 0; i < m.n; ) {
    const sale = m.sale[i];
    let k = 0;
    const at = i;
    while (i < m.n && m.sale[i] === sale) {
      if (keep(i)) k++;
      i++;
    }
    if (!k) continue;
    first.push(at);
    count.push(k);
    area.push(s.price[sale] * k);
    total += s.price[sale] * k;
  }
  if (!total) return out;
  // Sales come in decreasing order of price x lines. When some marks are dropped that order can break: sort again.
  const order = area.map((_, i) => i).sort((a, b) => area[b] - area[a] || a - b);
  const unit = (width * height) / total;
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let i = 0;
  while (i < order.length) {
    const side = Math.min(w, h);
    let sum = 0;
    let end = i;
    let worst = Infinity;
    const max = area[order[i]] * unit;
    while (end < order.length) {
      const a = area[order[end]] * unit;
      const next = sum + a;
      if (next <= 0) {
        end++;
        continue;
      }
      const ratio = Math.max((side * side * max) / (next * next), a > 0 ? (next * next) / (side * side * a) : Infinity);
      if (ratio > worst && a > 0) break;
      if (a > 0) worst = ratio;
      sum = next;
      end++;
    }
    const thick = side > 0 ? sum / side : 0;
    let along = 0;
    for (; i < end; i++) {
      const g = order[i];
      const len = sum > 0 ? (area[g] * unit) / Math.max(thick, 1e-9) : 0;
      if (w >= h) tiles(out, first[g], count[g], x, y + along, thick, len);
      else tiles(out, first[g], count[g], x + along, y, len, thick);
      along += len;
    }
    if (w >= h) {
      x += thick;
      w = Math.max(0, w - thick);
    } else {
      y += thick;
      h = Math.max(0, h - thick);
    }
  }
  return out;
}

/** `k` tiles of equal area that fill the box, in rows as square as possible. */
function tiles(out: Boxes, at: number, k: number, x: number, y: number, w: number, h: number): void {
  if (k === 1) {
    out.set([x, y, w, h], at * 4);
    return;
  }
  const rows = Math.max(1, Math.min(k, Math.round(Math.sqrt((k * h) / Math.max(w, 1e-6)))));
  let done = 0;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.round(((r + 1) * k) / rows) - done;
    const top = y + (h * done) / k;
    const high = (h * inRow) / k;
    for (let c = 0; c < inRow; c++) out.set([x + (w * c) / inRow, top, w / inRow, high], (at + done + c) * 4);
    done += inRow;
  }
}

/** The film in milliseconds. A pure function of time: the slider and the animation read the same script. */
export const SCRIPT = { open: 1200, look: 1900, merge: 5200, rest: 2100, remove: 1700, gather: 1200 } as const;
export type Phase = keyof typeof SCRIPT | "end";
const ORDER = Object.keys(SCRIPT) as (keyof typeof SCRIPT)[];
export const LENGTH = ORDER.reduce((a, k) => a + SCRIPT[k], 0);
export const startOf = (p: Phase): number => {
  let t = 0;
  for (const k of ORDER) {
    if (k === p) return t;
    t += SCRIPT[k];
  }
  return LENGTH;
};

export function phaseAt(t: number): { phase: Phase; p: number } {
  let start = 0;
  for (const k of ORDER) {
    if (t < start + SCRIPT[k]) return { phase: k, p: Math.max(0, (t - start) / SCRIPT[k]) };
    start += SCRIPT[k];
  }
  return { phase: "end", p: 1 };
}

/** Progress of the two moments at time t. */
export function progressAt(t: number): { merge: number; removal: number } {
  const span = (p: "merge" | "remove") => Math.min(1, Math.max(0, (t - startOf(p)) / SCRIPT[p]));
  return { merge: span("merge"), removal: span("remove") };
}
