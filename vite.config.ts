import { defineConfig } from "vitest/config";
import hero from "./src/data/hero.json" with { type: "json" };

const escape = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** The question, the wrong number and its query are in the HTML, so the first screen needs no script. They come from the data file. */
const firstScreen = {
  name: "first-screen",
  transformIndexHtml: (html: string) =>
    html
      .replaceAll("%question%", "Combien coûte un appartement à Paris\u202f?")
      .replaceAll("%number%", new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(hero.etapes[0].moyenne).replace(/\s/g, "\u00a0") + "\u00a0€")
      .replaceAll("%sql%", escape(hero.requete)),
};

export default defineConfig({
  plugins: [firstScreen],
  build: { target: "es2022", chunkSizeWarningLimit: 500 },
  test: { include: ["tests/**/*.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 120_000 },
});
