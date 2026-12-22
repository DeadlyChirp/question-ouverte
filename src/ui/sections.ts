/** The parts of the page below the questions: what was measured, what the checks know, where the data come from. */
import { ENTITIES, TABLES } from "../core/contract/index.ts";
import results from "../data/eval.json";
import manifest from "../data/manifest.json";
import { day, dec, el, lang, megabytes, percent, whole } from "./lang.ts";
import { t } from "./text.ts";

const F = lang === "fr";

export function contract(): HTMLElement[] {
  return TABLES.map((table) =>
    el("details.table", null,
      el("summary", null, el("code", null, table.name), el("span", null, table.row[lang])),
      table.traps.length ? el("div.traps", null, el("h3", null, t.know.traps), el("ul", null, ...table.traps.map((x) => el("li", null, x.text[lang])))) : "",
      el("div.scroll", { tabindex: "0", role: "region", "aria-label": table.name },
        el("table", null,
          el("thead", null, el("tr", null, el("th", { scope: "col" }, t.know.column), el("th", { scope: "col" }, t.know.about), el("th", { scope: "col" }, t.know.belongs))),
          el("tbody", null, ...table.columns.map((c) => {
            const m = c.measure;
            const about = [c.about[lang], m ? t.know.plausible(`${whole(m.plausible[0])}`, `${whole(m.plausible[1])} ${m.unit[lang]}`) : ""].filter(Boolean).join(" ; ");
            return el("tr", null, el("td", null, el("code", null, c.name)), el("td", null, about), el("td", null, c.of ? `${F ? "" : "one "}${ENTITIES[c.of].one[lang]}` : t.know.row));
          })),
        )),
    ),
  );
}

interface Group { id: string; n: number; alone: number; checked: number }
interface Results {
  model: string;
  date: string;
  questions: number;
  answerable: number;
  groups: Group[];
  refused: { asked: number; right: number };
  wrongRefusals: number;
  falseAlarms: { correct: number; changed: number; warned: number };
  warned?: { model: string; n: number; alone: number; checked: number } | null;
}

export function evaluation(): HTMLElement[] {
  const r = results as Results;
  if (!r.questions) return [el("p", null, F ? "L'évaluation n'a pas encore été faite." : "The evaluation has not been run yet.")];
  const name = (id: string): string => (({ simple: F ? "Questions sans piège" : "Questions without a trap", piege: F ? "Questions qui touchent un piège" : "Questions that meet a trap" }) as Record<string, string>)[id] ?? id;
  const total = r.groups.reduce((a, g) => ({ n: a.n + g.n, alone: a.alone + g.alone, checked: a.checked + g.checked }), { n: 0, alone: 0, checked: 0 });
  const line = (label: string, g: { n: number; alone: number; checked: number }): HTMLElement => el("tr", null, el("th", { scope: "row" }, label), el("td.n", null, whole(g.n)), el("td.n", null, whole(g.alone)), el("td.n", null, whole(g.checked)));
  return [
    el("p.lead", null, F
      ? `${r.questions} questions écrites pour ce projet, avec une requête de référence relue à la main. Une réponse est juste quand son résultat est celui de la référence. Modèle : ${r.model.split("/").pop()}, le ${day(r.date)}.`
      : `${r.questions} questions written for this project, each with a reference query reviewed by hand. An answer is right when its result is the result of the reference. Model: ${r.model.split("/").pop()}, on ${day(r.date)}.`),
    el("div.scroll", { tabindex: "0", role: "region", "aria-label": t.evaluation.title },
      el("table.measure", null,
        el("thead", null, el("tr", null, el("th", { scope: "col" }, ""), el("th.n", { scope: "col" }, "Questions"), el("th.n", { scope: "col" }, F ? "Justes, modèle seul" : "Right, model alone"), el("th.n", { scope: "col" }, F ? "Justes, avec vérifications" : "Right, with checks"))),
        el("tbody", null, ...r.groups.map((g) => line(name(g.id), g))),
        el("tfoot", null, line("Total", total)))),
    el("ul.facts", null,
      el("li", null, F
        ? `${r.refused.right} questions sans réponse possible sur ${r.refused.asked} ont été refusées comme il faut. Le modèle a refusé à tort ${r.wrongRefusals} question${r.wrongRefusals > 1 ? "s" : ""} sur ${r.answerable}.`
        : `${r.refused.right} of ${r.refused.asked} questions that cannot be answered were refused, as they should be. The model wrongly refused ${r.wrongRefusals} of ${r.answerable}.`),
      el("li", null, F
        ? `Sur les ${r.falseAlarms.correct} requêtes justes du modèle, les vérifications en ont abîmé ${r.falseAlarms.changed}.`
        : `Of the ${r.falseAlarms.correct} right queries of the model, the checks broke ${r.falseAlarms.changed}.`),
      r.warned ? el("li", null, F
        ? `Prévenir le modèle des pièges dans la consigne aide sans suffire : ${r.warned.alone} questions à piège justes sur ${r.warned.n}, et ${r.warned.checked} avec les vérifications.`
        : `Warning the model about the traps in its instructions helps but is not enough: ${r.warned.alone} of ${r.warned.n} trap questions right, and ${r.warned.checked} with the checks.`) : ""),
    el("p.note", null, F ? "Ces questions et ces pièges ont été choisis par la même personne : ce tableau dit que les vérifications font leur travail ici, pas qu'elles suffiraient ailleurs." : "The same person chose these questions and these traps: this table says that the checks do their job here, not that they would be enough elsewhere."),
  ];
}

export function sources(): HTMLElement[] {
  const d = manifest.dvf;
  const out = d.natures.filter((n) => n.nature !== "Vente").reduce((a, n) => a + n.lignes, 0);
  const list = d.departements.map((x) => x.nom).join(", ");
  const link = (href: string, text: string): HTMLElement => el("a", { href, rel: "noopener" }, text);
  return F
    ? [
        el("p", null, link(d.page, "Demandes de valeurs foncières géolocalisées"), `, publiées par Etalab d'après la DGFiP. ${whole(d.lignes)} lignes, ${whole(d.ventes)} ventes, du ${day(d.du)} au ${day(d.au)}, dans 12 départements : ${list}. L'Alsace et la Moselle ne sont pas dans ce fichier.`),
        el("p", null, link(manifest.accidents.page, "Accidents corporels de la circulation routière"), `, publiés par le ministère de l'Intérieur (ONISR), année ${manifest.accidents.annee}, France entière. Une personne tuée est une personne morte dans les 30 jours.`),
        el("p", null, `Les deux jeux sont sous Licence Ouverte 2.0. Fichiers préparés le ${day(manifest.construitLe)}, ${megabytes(manifest.octets)} Mo au total.`),
        el("ul.facts", null,
          el("li", null, `Seule la nature « Vente » est gardée : ${whole(out)} lignes d'échanges, d'adjudications, d'expropriations, de terrains à bâtir et de logements vendus sur plan sont écartées.`),
          el("li", null, "Les adresses, les parcelles, les coordonnées et les numéros d'origine sont retirés avant publication. La page n'affiche aucune vente isolée et demande aux moteurs de recherche de ne pas l'indexer."),
          el("li", null, "Le prix d'un appartement vendu avec une cave ou un parking comprend cette cave ou ce parking. Quand un local commercial est vendu avec lui, il y est compris aussi."),
          el("li", null, "Votre question est envoyée au modèle, hébergé par Cloudflare. Les données et la réponse restent dans votre navigateur. N'écrivez rien de personnel."),
          el("li", null, `Les vérifications connaissent ${TABLES.flatMap((x) => x.traps).length} pièges de ces deux jeux. Un autre jeu de données aurait les siens, à écrire à la main.`)),
      ]
    : [
        el("p", null, link(d.page, "Demandes de valeurs foncières géolocalisées"), `, published by Etalab from the French tax administration. ${whole(d.lignes)} rows, ${whole(d.ventes)} sales, from ${day(d.du)} to ${day(d.au)}, in 12 departments: ${list}. Alsace and Moselle are not in this file.`),
        el("p", null, link(manifest.accidents.page, "Road accidents with injuries"), `, published by the French Ministry of the Interior (ONISR), year ${manifest.accidents.annee}, all of France. A person killed is a person who died within 30 days.`),
        el("p", null, `Both sets are under Licence Ouverte 2.0. Files prepared on ${day(manifest.construitLe)}, ${megabytes(manifest.octets)} MB in total.`),
        el("ul.facts", null,
          el("li", null, `Only transactions of the kind "Vente" are kept: ${whole(out)} rows of exchanges, auctions, expropriations, building land and homes sold off plan are left out.`),
          el("li", null, "Addresses, plots, coordinates and original numbers are removed before publication. The page shows no single sale and asks search engines not to index it."),
          el("li", null, "The price of a flat sold with a cellar or a parking space includes it. When business premises are sold with the flat, they are included too."),
          el("li", null, "Your question is sent to the model, hosted by Cloudflare. The data and the answer stay in your browser. Write nothing personal."),
          el("li", null, `The checks know ${TABLES.flatMap((x) => x.traps).length} traps of these two sets. Another set would have its own, to be written by hand.`)),
      ];
}
void dec;
void percent;
