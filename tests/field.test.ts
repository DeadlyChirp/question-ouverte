import { describe, expect, it } from "vitest";
import { buildMarks, layout, Ledger, LENGTH, phaseAt, progressAt, startOf, type Sales } from "../src/core/field.ts";

/** Sales in decreasing order of price x lines, as in the published file. */
function sample(): Sales {
  const list: [number, number, number][] = [[695_000_000, 18, 1], [68_500_000, 158, 1], [9_000_000, 12, 1], [4_000_000, 2, 1], [900_000, 1, 1]];
  for (let i = 0; i < 400; i++) list.push([700_000 - i * 1500.25, 1, 0]);
  return { price: Float64Array.from(list, (x) => x[0]), lines: Uint16Array.from(list, (x) => x[1]), block: Uint8Array.from(list, (x) => x[2]) };
}
const s = sample();
const m = buildMarks(s);
const ledger = new Ledger(s, m);

describe("the number on screen", () => {
  it("is the mean of the marks still standing, at every moment", () => {
    for (let step = 0; step <= 200; step++) {
      const { merge, removal } = progressAt((LENGTH * step) / 200);
      let sum = 0;
      let n = 0;
      for (let i = 0; i < m.n; i++) {
        if (m.rank[i] > 0 && m.to[i] <= merge) continue;
        if (m.leave[i] >= 0 && removal > 0 && m.leave[i] <= removal) continue;
        sum += s.price[m.sale[i]];
        n++;
      }
      const r = ledger.at(merge, removal);
      expect(r.n).toBe(n);
      expect(r.mean).toBeCloseTo(sum / n, 3);
    }
  });
  it("starts with every line and ends with the sales of one flat", () => {
    expect(ledger.at(0, 0).n).toBe(18 + 158 + 12 + 2 + 1 + 400);
    expect(ledger.at(1, 0).n).toBe(405);
    expect(ledger.at(1, 1).n).toBe(400);
  });
  it("never rises while repetitions of dear sales land", () => {
    let last = Infinity;
    for (let p = 0; p <= 1; p += 0.01) {
      const { mean } = ledger.at(p, 0);
      expect(mean).toBeLessThanOrEqual(last + 1e-6);
      last = mean;
    }
  });
});

describe("the field", () => {
  const box = layout(s, m, 800, 400, () => true);
  it("gives each line an area that is its price", () => {
    const unit = (800 * 400) / ledger.total;
    for (let i = 0; i < m.n; i += 7) expect(box[i * 4 + 2] * box[i * 4 + 3] / (s.price[m.sale[i]] * unit)).toBeCloseTo(1, 1);
  });
  it("stays inside its frame", () => {
    for (let i = 0; i < m.n; i++) {
      expect(box[i * 4]).toBeGreaterThanOrEqual(-0.01);
      expect(box[i * 4] + box[i * 4 + 2]).toBeLessThanOrEqual(800.1);
      expect(box[i * 4 + 1] + box[i * 4 + 3]).toBeLessThanOrEqual(400.1);
    }
  });
  it("leaves out the marks it is told to drop", () => {
    const only = layout(s, m, 800, 400, (i) => m.block[i] === 0);
    expect(only[2]).toBe(0);
  });
});

describe("the film", () => {
  it("goes through its moments in order", () => {
    expect(phaseAt(0).phase).toBe("open");
    expect(phaseAt(startOf("merge") + 1).phase).toBe("merge");
    expect(phaseAt(LENGTH + 1).phase).toBe("end");
  });
});
