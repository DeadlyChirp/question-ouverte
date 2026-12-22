/** The parts of the page below the questions: what was measured, what the checks know, where the data come from. */
import { ENTITIES, TABLES } from "../core/contract/index.ts";
import results from "../data/eval.json";
import manifest from "../data/manifest.json";
import { day, dec, el, lang, megabytes, percent, whole } from "./lang.ts";
import { type Proof, printed } from "./proof.ts";
import { modelName, t } from "./text.ts";

const F = lang === "fr";

export function contract(): HTMLElement[] {
  return TABLES.map((table) =>
    el("details.table", null,
      el("summary", null, el("code", null, table.name), el("span", null, table.row[lang])),
      el("p.cover", null, `${t.know.cover} ${table.cover[lang]}`),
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
interface Sum { n: number; alone: number; checked: number; unusable: number }
interface Results {
  model: string;
  date: string;
  questions: number;
  answerable: number;
  groups: Group[];
  refused: { asked: number; right: number; checked: number };
  unusable: number;
  wrongRefusals: number;
  falseAlarms: { correct: number; changed: number; warned: number };
  /** Wrong figures that the page shows as answers, because no check sees anything. */
  misled: { id: string; question: string; shown: number; right: number }[];
  warned?: (Sum & { same: Sum }) | null;
  /** The same questions with the first prompt. */
  before: Sum;
  /** A question wrongly refused on the live page, outside the 40. */
  outside: { question: string; right: number };
  /** Every question that has an answer, with the number of the model alone. */
  sheet: { id: string; question: string; wrong: boolean; seen: boolean; proof: Proof | null }[];
}

/** Why no check sees it, for the wrong answers known so far. */
const MISLED: Record<string, { fr: string; en: string; question: string }> = {
  "tues-poids-lourd": {
    fr: "Le modèle a compté les occupants du poids lourd et les piétons qu'il a heurtés, pas les occupants des autres véhicules. Aucune vérification ne le voit.",
    question: "How many people were killed in an accident with a truck in 2025?",
    en: "The model counted the people in the truck and the pedestrians it hit, not the people in the other vehicles. No check sees it.",
  },
  "tues-velo": {
    fr: "Le modèle a compté les cyclistes et les piétons qu'ils ont heurtés, pas les occupants des autres véhicules. Aucune vérification ne le voit.",
    question: "How many people were killed in an accident involving a bicycle in 2025?",
    en: "The model counted the cyclists and the pedestrians they hit, not the people in the other vehicles. No check sees it.",
  },
};

export function evaluation(): HTMLElement[] {
  const r = results as Results;
  if (!r.questions) return [el("p", null, F ? "L'évaluation n'a pas encore été faite." : "The evaluation has not been run yet.")];
  const name = (id: string): string => (({ simple: F ? "Questions sans piège" : "Questions without a trap", piege: F ? "Questions qui touchent un piège" : "Questions that meet a trap" }) as Record<string, string>)[id] ?? id;
  const total = r.groups.reduce((a, g) => ({ n: a.n + g.n, alone: a.alone + g.alone, checked: a.checked + g.checked }), { n: 0, alone: 0, checked: 0 });
  const line = (label: string, g: { n: number; alone: number; checked: number }): HTMLElement => el("tr", null, el("th", { scope: "row" }, label), el("td.n", null, whole(g.n)), el("td.n", null, whole(g.alone)), el("td.n", null, whole(g.checked)));
  return [
    el("p.lead", null, F
      ? `${r.questions} questions écrites pour ce projet, avec une requête de référence, avant de lancer le modèle. Une réponse est juste quand son résultat est celui de la référence. Modèle : ${modelName(r.model)}, le ${day(r.date)}.`
      : `${r.questions} questions written for this project, each with a reference query, before the model was run. An answer is right when its result is the result of the reference. Model: ${modelName(r.model)}, on ${day(r.date)}.`),
    el("p.sheet-note", null, t.proof.sheet(r.sheet.length, r.sheet.filter((x) => x.proof?.refused).length, r.sheet.filter((x) => !x.proof).length)),
    el("ol.sheet", null, ...r.sheet.map((x) => el("li", null,
      x.proof ? printed(x.proof) : el("span.proof-none", null, t.proof.error),
      el("span.asked", { lang: "fr" }, x.question),
      x.wrong && !x.seen ? el("strong", null, t.proof.unseen) : ""))),
    el("div.scroll", { tabindex: "0", role: "region", "aria-label": t.evaluation.title },
      el("table.measure", null,
        el("thead", null, el("tr", null, el("th", { scope: "col" }, ""), el("th.n", { scope: "col" }, "Questions"), el("th.n", { scope: "col" }, F ? "Justes, modèle seul" : "Right, model alone"), el("th.n", { scope: "col" }, F ? "Justes, avec vérifications" : "Right, with checks"))),
        el("tbody", null, ...r.groups.map((g) => line(name(g.id), g))),
        el("tfoot", null, line("Total", total)))),
    el("ul.facts", null,
      el("li", null, F
        ? `${r.refused.asked} autres questions n'ont pas de réponse dans ces données. Le modèle en a refusé ${r.refused.right} ; pour les autres (${r.refused.asked - r.refused.right}), la requête ne trouve rien et la page le dit. ${r.wrongRefusals ? `Il a refusé à tort ${r.wrongRefusals}` : "Il n'a refusé à tort aucune"} des ${r.answerable} questions du tableau.`
        : `${r.refused.asked} more questions have no answer in these data. The model refused ${r.refused.right}; for the others (${r.refused.asked - r.refused.right}), the query finds nothing and the page says so. It wrongly refused ${r.wrongRefusals || "none"} of the ${r.answerable} questions in the table.`),
      el("li", null, F
        ? `${r.unusable > 1 ? `${r.unusable} requêtes sur ${r.answerable} ne s'exécutent pas : le modèle les a mal écrites. Elles comptent comme fausses` : `${r.unusable} requête sur ${r.answerable} ne s'exécute pas : le modèle l'a mal écrite. Elle compte comme fausse`}, et la page affiche une erreur au lieu d'un nombre.`
        : `${r.unusable} of ${r.answerable} queries ${r.unusable > 1 ? "do not run, because the model wrote them badly. They count" : "does not run, because the model wrote it badly. It counts"} as wrong, and the page shows an error instead of a number.`),
      ...r.misled.map((m) => el("li", null, F
        ? `Une réponse fausse est affichée sans alerte, à la question « ${m.question} » : ${whole(m.shown)} au lieu de ${whole(m.right)}. ${MISLED[m.id]?.fr ?? ""}`
        : `One wrong answer is shown without any alert, to the question "${MISLED[m.id]?.question ?? m.question}" (asked in French): ${whole(m.shown)} instead of ${whole(m.right)}. ${MISLED[m.id]?.en ?? ""}`)),
      el("li", null, F
        ? `Sur les ${r.falseAlarms.correct} requêtes justes du modèle, les vérifications ${r.falseAlarms.changed ? `en ont abîmé ${r.falseAlarms.changed}` : "n'en ont abîmé aucune"}. Elles ont affiché une mise en garde inutile sur ${r.falseAlarms.warned}.`
        : `Of the ${r.falseAlarms.correct} right queries of the model, the checks broke ${r.falseAlarms.changed || "none"}. They showed a needless caution on ${r.falseAlarms.warned}.`),
      r.warned ? el("li", null, F
        ? `Écrire les pièges dans la consigne du modèle ne remplace pas les vérifications. Sur les ${r.warned.n} questions à piège, avec les pièges écrits : ${r.warned.alone} justes pour le modèle seul, ${r.warned.checked} avec les vérifications. Sans eux : ${r.warned.same.alone} et ${r.warned.same.checked}. Ces deux essais ont été faits avec la première consigne, une fois par question.`
        : `Writing the traps in the model's instructions does not replace the checks. On the ${r.warned.n} trap questions, with the traps written: ${r.warned.alone} right for the model alone, ${r.warned.checked} with the checks. Without them: ${r.warned.same.alone} and ${r.warned.same.checked}. Both runs used the first instructions, once per question.`) : "",
      el("li", null, F
        ? `Un refus à tort a été vu sur la page, hors de ces ${r.questions} questions : « ${r.outside.question} ». La réponse est ${whole(r.outside.right)}. La consigne du modèle ne disait pas que les fichiers d'accidents couvrent tous les départements. Elle le dit maintenant, et les ${r.questions} questions ont été posées à nouveau : c'est ce que montre le tableau. Avec la première consigne, le modèle seul avait ${r.before.alone} réponses justes sur ${r.before.n}, et ${r.before.checked} avec les vérifications.`
        : `One wrong refusal was seen on the page, outside these ${r.questions} questions: "How many fatal accidents were there in the Nord department in 2025?" (asked in French). The answer is ${whole(r.outside.right)}. The model's instructions did not say that the accident files cover every department. They do now, and the ${r.questions} questions were asked again: the table shows that run. With the first instructions, the model alone had ${r.before.alone} right answers out of ${r.before.n}, and ${r.before.checked} with the checks.`)),
    el("p.note", null, F ? "Les questions, les requêtes de référence et les vérifications ont le même auteur et la même définition d'un prix juste. Ce tableau mesure donc si les vérifications ramènent le modèle à cette définition, pas si elles suffiraient sur d'autres questions ou d'autres données." : "The questions, the reference queries and the checks have the same author and the same definition of a right price. So this table measures whether the checks bring the model back to that definition, not whether they would be enough on other questions or other data."),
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
          el("li", null, `Les vérifications connaissent ${TABLES.flatMap((x) => x.traps).length} pièges de ces deux jeux. Un autre jeu de données aurait les siens, qu'il faudrait écrire.`)),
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
          el("li", null, `The checks know ${TABLES.flatMap((x) => x.traps).length} traps of these two sets. Another set would have its own, and somebody would have to write them.`)),
      ];
}
void dec;
void percent;
