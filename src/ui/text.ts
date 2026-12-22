/** Every sentence of the page, in both languages. Figures always come in as arguments. */
import { ENTITIES, columnOf, tableOf, type EntityId } from "../core/contract/index.ts";
import type { Verdict } from "../core/checks/index.ts";
import { day, dec, euro, lang, megabytes, millions, percent, share, typo, whole } from "./lang.ts";

interface Step { moyenne: number; n: number; somme: number }
type Steps = { lines: Step; sales: Step; single: Step & { mediane: number } };

const many = (id: unknown): string => ENTITIES[id as EntityId]?.many[lang] ?? "";
const one = (id: unknown): string => ENTITIES[id as EntityId]?.one[lang] ?? "";
const num = (x: unknown): number => Number(x);
const measure = (name: unknown): string => (["dvf", "usagers", "lieux"].map((x) => columnOf(tableOf(x)!, String(name))).find(Boolean)?.about[lang] ?? String(name)).replace(/ (en euros|in euros)$/, "");
const years = (from: unknown, to: unknown): string => (lang === "fr" ? `du ${day(String(from))} au ${day(String(to))}` : `from ${day(String(from))} to ${day(String(to))}`);

const fr = {
  title: "Question ouverte : la requête s'exécute sans erreur, la réponse est fausse",
  skip: "Aller aux questions",
  question: "Combien coûte un appartement à Paris ?",
  claim: "La requête s'exécute sans erreur.",
  claim2: "La réponse est fausse.",
  touch: "Touchez-la.",
  sqlNote: "Moyenne des ventes de 2025, fichier officiel des transactions immobilières (DVF).",
  live: {
    before: (date: string) => `Calculé le ${day(date)} avec cette requête.`,
    engine: (a: number, b: number) => `DuckDB se charge dans votre navigateur pour refaire le calcul : ${megabytes(a)} sur ${megabytes(b)} Mo.`,
    data: "Le calcul est en train d'être refait dans votre navigateur.",
    same: "DuckDB vient de refaire le calcul dans votre navigateur, sur le fichier, et trouve le même nombre.",
    ok: (s: Steps) => `Refait à l'instant par DuckDB dans votre navigateur, sur le fichier : ${euro(s.lines.moyenne)}, ${euro(s.sales.moyenne)}, ${euro(s.single.moyenne)}, et une médiane de ${euro(s.single.mediane)}. Ce sont les mêmes nombres.`,
    off: "DuckDB ne trouve pas les mêmes nombres que cette page. Ne vous fiez pas au résultat ci-dessus.",
    failed: "DuckDB n'a pas pu se charger. Les nombres affichés sont ceux calculés à la construction de la page, avec la même requête.",
    wait: "Le calcul sera refait par DuckDB dans votre navigateur quand vous toucherez le nombre.",
  },
  reveal: {
    again: "Revoir le calcul",
    failed: "Les lignes n'ont pas pu être téléchargées. Vérifiez la connexion et touchez le nombre à nouveau.",
    lines: "lignes",
    sales: "ventes",
    tag: (n: number, p: number) => `${whole(n)} lignes, une seule vente à ${millions(p)}`,
    tagAfter: (p: number) => `1 vente à ${millions(p)}`,
    key: "10 M€ dans la somme",
    slider: "Avancer ou reculer dans le calcul",
    steps: (s: Steps) => [`${whole(s.lines.n)} lignes`, `${whole(s.sales.n)} ventes`, `${whole(s.single.n)} ventes d'un seul logement`],
    captions: {
      open: (s: Steps) => `Ce nombre est la moyenne de ${whole(s.lines.n)} lignes. Les voici.`,
      look: (s: Steps) => `Une marque est une ligne du fichier, sa surface est le prix qu'elle ajoute à la somme. En rouge, ${whole(s.lines.n - s.sales.n)} prix déjà comptés.`,
      merge: () => "Le fichier répète le prix de la vente sur chaque appartement vendu. Les lignes d'une même vente se rejoignent.",
      rest: (s: Steps) => `Chaque vente compte une fois : ${euro(s.sales.moyenne)}. Restent ${whole(s.sales.n - s.single.n)} ventes de plusieurs logements, dont le prix n'est celui d'aucun appartement.`,
      remove: () => "On retire les immeubles et les lots vendus en bloc.",
      end: (s: Steps) => `Un appartement vendu seul à Paris en 2025 a coûté ${euro(s.single.moyenne)} en moyenne. Le premier nombre était ${dec(s.lines.moyenne / s.single.moyenne)} fois trop grand.`,
    },
    median: (x: number, n: number) => `Médiane des mêmes ${whole(n)} ventes : ${euro(x)}`,
    column: "logements_vente n'est pas dans le fichier officiel. C'est le nombre d'appartements et de maisons de chaque vente, compté à la préparation des données. La valeur 1 garde les ventes d'un seul logement.",
    queries: "Les trois requêtes",
    queryNames: ["La requête de départ", "Une ligne par vente", "Un seul logement par vente"],
  },
  ask: {
    title: "Posez votre question",
    intro: "Un modèle écrit la requête SQL. DuckDB l'exécute dans votre navigateur. Neuf vérifications relisent le résultat, sans modèle.",
    label: "Votre question sur les ventes immobilières ou les accidents de la route",
    button: "Demander",
    try: "Ou essayez une de celles-ci, choisies parmi les réponses justes. Le modèle a écrit la requête d'avance, le calcul et les vérifications se font maintenant.",
    legend: "Chaque nombre est celui du modèle seul, calculé à la construction de la page. S'il est décalé en rouge, une vérification l'a refusé. Touchez la question pour voir la correction.",
    scope: "Ventes immobilières de 2024 et 2025 dans 12 départements. Accidents corporels de la route de 2025, France entière.",
    writing: "Le modèle écrit la requête.",
    loading: (a: number, b: number) => `Téléchargement des données : ${megabytes(a)} sur ${megabytes(b)} Mo.`,
    engine: (a: number, b: number) => `Téléchargement du moteur SQL : ${megabytes(a)} sur ${megabytes(b)} Mo.`,
    checking: "Calcul et vérifications.",
    stored: (model: string, date: string) => `Requête écrite par ${model} le ${day(date)}, enregistrée. Calcul et vérifications faits à l'instant dans votre navigateur.`,
    written: (model: string) => `Requête écrite à l'instant par ${model}. Calcul et vérifications faits dans votre navigateur.`,
    storedNo: (model: string, date: string) => `Réponse de ${model}, enregistrée le ${day(date)}. Aucun calcul n'a été fait.`,
    writtenNo: (model: string) => `Réponse de ${model}, à l'instant. Aucun calcul n'a été fait.`,
    withheld: (why: string) => `Ce résultat n'est pas présenté comme une réponse, car ${why}.`,
    rows: "Voir ce que la requête a calculé",
    scopeSales: "Seules les ventes de nature « Vente » sont comptées. Les logements vendus sur plan ne le sont pas.",
    without: "Sans les vérifications, la réponse aurait été",
    withoutTable: "Sans les vérifications, le premier résultat aurait été",
    result: "Résultat",
    assumption: "Hypothèse du modèle",
    checks: "Vérifications",
    proof: "Voir la requête de contrôle",
    proofTable: (id: unknown) => ({ fois: `Lignes par ${one(id)}`, unites: many(id).replace(/^./, (c) => c.toUpperCase()), lignes: "Lignes" }),
    sql: "Requête exécutée",
    sqlFixed: "Requête corrigée",
    diff: "Les lignes marquées − viennent du modèle et ont été retirées, les lignes marquées + ont été ajoutées par la correction.",
    count: "Nombre",
    more: (n: number) => `Seules les ${n} premières lignes sont affichées.`,
    none: "La requête ne renvoie aucune ligne. Vérifiez l'orthographe du lieu : les ventes couvrent 12 départements.",
    empty: "aucune valeur",
    yes: "oui",
    no: "non",
  },
  proof: {
    refused: "refusé par une vérification",
    none: "absent des données",
    error: "erreur",
    unseen: "Faux, et aucune vérification ne le voit",
    sheet: (n: number, refused: number, failed: number) => `Le modèle seul, sur les ${n} questions qui ont une réponse. Les vérifications ont refusé ${refused} nombres, décalés en rouge, et laissé passer ${n - refused - failed}. Requête en erreur : ${failed}. Quand la réponse est un tableau, c'est le nombre de sa première ligne.`,
  },
  cannot: "Ces données ne permettent pas de répondre.",
  missing: "Absent des données\u00a0:",
  errors: {
    short: "Écrivez une question d'au moins quelques mots.",
    long: "La question est trop longue. Restez sous 300 caractères.",
    day: "Le quota gratuit du modèle est épuisé pour aujourd'hui. Les questions enregistrées ci-dessous marchent toujours.",
    hour: "Vous avez posé 10 questions en une heure, c'est la limite de cette démonstration. Les questions enregistrées marchent toujours.",
    model: "Le modèle n'a pas répondu correctement. Reformulez la question, ou essayez une question enregistrée.",
    offline: "Le modèle est injoignable. Les questions enregistrées ci-dessous marchent toujours.",
    guard: {
      syntax: "La requête écrite par le modèle n'est pas une lecture valide. Elle n'a pas été exécutée.",
      table: "La requête du modèle demande une table qui n'existe pas ici. Elle n'a pas été exécutée.",
      function: "La requête du modèle utilise une fonction interdite sur cette page. Elle n'a pas été exécutée.",
      column: "La requête du modèle utilise une colonne qui n'existe pas. Elle n'a pas été exécutée.",
      listing: "Cette page ne montre pas de vente isolée : les conditions d'utilisation des données interdisent d'aider à reconnaître des personnes. Demandez une moyenne, un total ou un nombre.",
    },
    run: "DuckDB a refusé la requête du modèle.",
    browser: "Ce navigateur ne peut pas exécuter DuckDB (WebAssembly ou la décompression manque). Une version récente de Chrome, Edge, Firefox ou Safari suffit.",
    load: "Le téléchargement a échoué. Vérifiez la connexion et recommencez.",
  },
  status: { ok: "Vérifié", repaired: "Corrigé", warn: "À savoir", fail: "Échec", skip: "" },
  checkNames: { repetition: "Répétition", partage: "Prix partagé", perdues: "Lignes perdues", taille: "Taille", extremes: "Valeurs extrêmes", periode: "Période", grandeur: "Ordre de grandeur", structure: "Structure", unite: "Unité" },
  know: {
    title: "Ce que les vérifications savent des données",
    intro: "Le modèle reçoit le nom et la description des colonnes officielles. Il ne reçoit pas la liste des pièges ci-dessous : elle a été écrite pour ce projet, et seules les vérifications la lisent.",
    cover: "Couverture\u00a0:",
    traps: "Pièges connus",
    column: "Colonne",
    about: "Contenu",
    belongs: "Vaut pour",
    row: "une ligne",
    plausible: (a: string, b: string) => `moyenne plausible entre ${a} et ${b}`,
    computed: "calculée ici",
  },
  evaluation: {
    title: "Ce que les vérifications changent, mesuré",
  },
  data: { title: "Données et limites" },
  foot: "Projet personnel de {name}, construit avec l'aide de l'IA en décembre 2026.",
};

const en: typeof fr = {
  title: "Question ouverte: the query runs without error, the answer is wrong",
  skip: "Go to the questions",
  question: "What does a flat cost in Paris?",
  claim: "The query runs without error.",
  claim2: "The answer is wrong.",
  touch: "Touch it.",
  sqlNote: "Average of the sales of 2025, official French file of property transactions (DVF).",
  live: {
    before: (date) => `Computed on ${day(date)} with this query.`,
    engine: (a, b) => `DuckDB is loading in your browser to do the sum again: ${megabytes(a)} of ${megabytes(b)} MB.`,
    data: "The calculation is being done again in your browser.",
    same: "DuckDB has just done the calculation again in your browser, on the file, and finds the same number.",
    ok: (s) => `Done again just now by DuckDB in your browser, on the file: ${euro(s.lines.moyenne)}, ${euro(s.sales.moyenne)}, ${euro(s.single.moyenne)}, and a median of ${euro(s.single.mediane)}. The numbers are the same.`,
    off: "DuckDB does not find the same numbers as this page. Do not trust the result above.",
    failed: "DuckDB could not load. The numbers shown were computed with the same query when the page was built.",
    wait: "DuckDB will do the calculation again in your browser when you touch the number.",
  },
  reveal: {
    again: "Play the calculation again",
    failed: "The rows could not be downloaded. Check the connection and touch the number again.",
    lines: "rows",
    sales: "sales",
    tag: (n, p) => `${whole(n)} rows, one single sale at ${millions(p)}`,
    tagAfter: (p) => `1 sale at ${millions(p)}`,
    key: "€10M in the sum",
    slider: "Move back and forth in the calculation",
    steps: (s) => [`${whole(s.lines.n)} rows`, `${whole(s.sales.n)} sales`, `${whole(s.single.n)} sales of one home`],
    captions: {
      open: (s) => `This number is the average of ${whole(s.lines.n)} rows. Here they are.`,
      look: (s) => `One mark is one row of the file, its area is the price it adds to the sum. In red, ${whole(s.lines.n - s.sales.n)} prices already counted.`,
      merge: () => "The file repeats the price of the sale on every flat sold. The rows of one sale come together.",
      rest: (s) => `Each sale counts once: ${euro(s.sales.moyenne)}. That leaves ${whole(s.sales.n - s.single.n)} sales of several homes, whose price is the price of no flat.`,
      remove: () => "Buildings and flats sold together are taken out.",
      end: (s) => `A flat sold on its own in Paris in 2025 cost ${euro(s.single.moyenne)} on average. The first number was ${dec(s.lines.moyenne / s.single.moyenne)} times too large.`,
    },
    median: (x, n) => `Median of the same ${whole(n)} sales: ${euro(x)}`,
    column: "logements_vente is not in the official file. It is the number of flats and houses in each sale, counted when the data were prepared. The value 1 keeps the sales of one single home.",
    queries: "The three queries",
    queryNames: ["The first query", "One row per sale", "One home per sale"],
  },
  ask: {
    title: "Ask your question",
    intro: "A model writes the SQL query. DuckDB runs it in your browser. Nine checks read the result again, without a model.",
    label: "Your question about property sales or road accidents",
    button: "Ask",
    try: "Or try one of these, chosen among the right answers. The model wrote the query in advance; the calculation and the checks happen now.",
    legend: "Each number is the one of the model alone, computed when the page was built. If it has a red offset, a check refused it. Touch the question to see the correction.",
    scope: "Property sales of 2024 and 2025 in 12 French departments. Road accidents with injuries in 2025, all of France.",
    writing: "The model is writing the query.",
    loading: (a, b) => `Downloading the data: ${megabytes(a)} of ${megabytes(b)} MB.`,
    engine: (a, b) => `Downloading the SQL engine: ${megabytes(a)} of ${megabytes(b)} MB.`,
    checking: "Calculation and checks.",
    // The English answers were stored before the instructions of the model were completed (README, Results).
    stored: (model, date) => `Query written by ${model} on ${day(date)} with its first instructions, and stored. Calculation and checks done just now in your browser.`,
    written: (model) => `Query written just now by ${model}. Calculation and checks done in your browser.`,
    storedNo: (model, date) => `Answer by ${model} with its first instructions, stored on ${day(date)}. Nothing was calculated.`,
    writtenNo: (model) => `Answer by ${model}, just now. Nothing was calculated.`,
    withheld: (why) => `This result is not given as an answer, because ${why}.`,
    rows: "See what the query calculated",
    scopeSales: "Only transactions of the kind \"Vente\" are counted. Homes sold off plan are not.",
    without: "Without the checks, the answer would have been",
    withoutTable: "Without the checks, the first result would have been",
    result: "Result",
    assumption: "Assumption of the model",
    checks: "Checks",
    proof: "See the control query",
    proofTable: (id) => ({ fois: `Rows per ${one(id)}`, unites: many(id).replace(/^./, (c) => c.toUpperCase()), lignes: "Rows" }),
    sql: "Query that ran",
    sqlFixed: "Corrected query",
    diff: "Lines marked − came from the model and were removed, lines marked + were added by the correction.",
    count: "Count",
    more: (n) => `Only the first ${n} rows are shown.`,
    none: "The query returns no row. Check the spelling of the place: the sales cover 12 departments.",
    empty: "no value",
    yes: "yes",
    no: "no",
  },
  proof: {
    refused: "refused by a check",
    none: "not in the data",
    error: "error",
    unseen: "Wrong, and no check sees it",
    sheet: (n, refused, failed) => `The model alone, on the ${n} questions that have an answer, asked in French. The checks refused ${refused} numbers, printed with a red offset, and let ${n - refused - failed} through. Query with an error: ${failed}. When the answer is a table, this is the number of its first row.`,
  },
  cannot: "These data cannot answer the question.",
  missing: "Not in the data:",
  errors: {
    short: "Write a question of at least a few words.",
    long: "The question is too long. Stay under 300 characters.",
    day: "The free quota of the model is used up for today. The stored questions below still work.",
    hour: "You asked 10 questions in one hour, the limit of this demo. The stored questions still work.",
    model: "The model did not answer properly. Rephrase the question, or try a stored one.",
    offline: "The model cannot be reached. The stored questions below still work.",
    guard: {
      syntax: "The query written by the model is not a valid read. It was not run.",
      table: "The query of the model asks for a table that does not exist here. It was not run.",
      function: "The query of the model uses a function that is not allowed on this page. It was not run.",
      column: "The query of the model uses a column that does not exist. It was not run.",
      listing: "This page shows no single sale: the terms of use of the data forbid helping to recognise people. Ask for an average, a total or a count.",
    },
    run: "DuckDB refused the query of the model.",
    browser: "This browser cannot run DuckDB (WebAssembly or decompression is missing). A recent Chrome, Edge, Firefox or Safari is enough.",
    load: "The download failed. Check the connection and try again.",
  },
  status: { ok: "Checked", repaired: "Corrected", warn: "Good to know", fail: "Failed", skip: "" },
  checkNames: { repetition: "Repetition", partage: "Shared price", perdues: "Lost rows", taille: "Size", extremes: "Extreme values", periode: "Period", grandeur: "Order of magnitude", structure: "Structure", unite: "Unit" },
  know: {
    title: "What the checks know about the data",
    intro: "The model gets the names and descriptions of the official columns. It does not get the list of traps below: it was written for this project, and only the checks read it.",
    cover: "Coverage:",
    traps: "Known traps",
    column: "Column",
    about: "Content",
    belongs: "Holds for",
    row: "one row",
    plausible: (a, b) => `plausible average between ${a} and ${b}`,
    computed: "computed here",
  },
  evaluation: { title: "What the checks change, measured" },
  data: { title: "Data and limits" },
  foot: "Personal project by {name}, built with AI assistance in December 2026.",
};

const deep = <T>(x: T): T => {
  if (typeof x === "string") return typo(x) as T;
  if (typeof x === "function") return ((...a: unknown[]) => deep((x as unknown as (...a: unknown[]) => unknown)(...a))) as T;
  if (Array.isArray(x)) return x.map(deep) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v)])) as T;
  return x;
};
export const t = deep(lang === "fr" ? fr : en);

const LABEL: Record<string, string> = { "@cf/google/gemma-4-26b-a4b-it": "Gemma 4 26B", "@cf/openai/gpt-oss-20b": "gpt-oss 20B" };
export const modelName = (id: string): string => LABEL[id] ?? id;

const F = lang === "fr";
/** « 1 ligne », « 2 lignes », « 1 personne », « 1 rows » never happens. */
const rowsOf = (n: unknown): string => `${whole(num(n))} ${F ? (num(n) < 2 ? "ligne" : "lignes") : num(n) === 1 ? "row" : "rows"}`;
const unitsOf = (n: unknown, id: unknown): string => `${whole(num(n))} ${(F ? num(n) < 2 : num(n) === 1) ? one(id) : many(id)}`;

const UNREPAIRED = F ? "La requête n'a pas pu être corrigée." : "The query could not be corrected.";

/** Why a result is withheld: the end of the sentence « ce résultat n'est pas présenté comme une réponse, car … ». */
export function reason(v: Verdict): string {
  const f = v.facts;
  const say = (french: string, english: string): string => typo(F ? french : english);
  switch (v.id) {
    case "unite":
      return f.cause === "absent"
        ? say("il est annoncé au mètre carré alors que la requête ne divise aucun prix par une surface", "it is announced per square metre while the query divides no price by a surface")
        : say("la requête calcule un prix au mètre carré et la réponse ne le dit pas", "the query calculates a price per square metre and the answer does not say so");
    case "periode":
      return say(`la question porte sur ${f.asked} et les données vont ${years(f.from, f.to)}`, `the question is about ${f.asked} and the data run ${years(f.from, f.to)}`);
    case "structure":
      return say(`la requête trouve ${whole(num(f.found))} résultats et en garde ${whole(num(f.kept))} sans dire lequel choisir`, `the query finds ${whole(num(f.found))} results and keeps ${whole(num(f.kept))} without saying which`);
    case "grandeur":
      return say(`${dec(num(f.value), 0)} est hors de la plage plausible pour une moyenne (${whole(num(f.low))} à ${whole(num(f.high))})`, `${dec(num(f.value), 0)} is outside the plausible range for an average (${whole(num(f.low))} to ${whole(num(f.high))})`);
    case "partage":
      return say("il lit le prix de ventes de plusieurs logements comme celui d'un logement, et la requête n'a pas pu être corrigée", "it reads the price of sales of several homes as the price of one, and the query could not be corrected");
    case "repetition":
      return say("des lignes répétées y sont comptées plusieurs fois et la requête n'a pas pu être corrigée", "repeated rows are counted several times in it and the query could not be corrected");
    default:
      return say("une vérification a échoué", "a check failed");
  }
}

/** One sentence per verdict, built from its facts. */
export function sentence(v: Verdict): string {
  const f = v.facts;
  const s = ((): string => {
    switch (v.id) {
      case "unite":
        if (f.cause === "absent") return F ? "La réponse annonce un prix au mètre carré, mais la requête ne divise aucun prix par une surface." : "The answer announces a price per square metre, but the query divides no price by a surface.";
        if (f.cause === "hidden") return F ? `La requête divise un prix par une surface, mais la réponse ne dit pas que c'est un prix au mètre carré.` : "The query divides a price by a surface, but the answer does not say that it is a price per square metre.";
        return F ? "La requête divise bien un prix par une surface, comme l'unité l'annonce." : "The query does divide a price by a surface, as the unit says.";
      case "repetition":
        if (f.cause === "unit") return F ? `La question demande des ${many(f.entity)}, mais la requête lit des tables où l'on ne peut pas les compter.` : `The question asks for ${many(f.entity)}, but the query reads tables where they cannot be counted.`;
        if (f.cause === "blind") return F ? `La requête a perdu le numéro de la ${one(f.entity)} : impossible de vérifier qu'aucune n'est comptée deux fois.` : `The query dropped the ${one(f.entity)} number: nobody can check that none is counted twice.`;
        if (v.status === "ok") return f.units == null ? (F ? `La requête garde une ligne par ${one(f.entity)}.` : `The query keeps one row per ${one(f.entity)}.`) : F ? `${rowsOf(f.rows)} pour ${unitsOf(f.units, f.entity)} : rien n'est compté deux fois.` : `${rowsOf(f.rows)} for ${unitsOf(f.units, f.entity)}: nothing is counted twice.`;
        return `${
          f.kind === "count"
            ? F ? `La requête du modèle comptait ${rowsOf(f.rows)} pour ${unitsOf(f.units, f.entity)}.` : `The query of the model counted ${rowsOf(f.rows)} for ${unitsOf(f.units, f.entity)}.`
            : F
              ? `Le ${measure(f.measure)} était lu sur ${rowsOf(f.rows)} pour ${unitsOf(f.units, f.entity)}.`.replace("Le âge", "L'âge").replace("Le prix de la vente", "Le prix de vente")
              : `The ${measure(f.measure)} was read on ${rowsOf(f.rows)} for ${unitsOf(f.units, f.entity)}.`
        } ${v.status === "fail" ? UNREPAIRED : f.shared ? (F ? `Chaque ${one(f.entity)} compte maintenant une seule fois par groupe ; celles qui sont dans plusieurs groupes comptent dans chacun.` : `Each ${one(f.entity)} now counts once per group; those in several groups count in each.`) : F ? `Chaque ${one(f.entity)} compte maintenant une seule fois.` : `Each ${one(f.entity)} now counts once.`}`;
      case "partage":
        return v.status === "ok"
          ? F ? "Chaque vente retenue porte sur un seul logement : son prix est bien le prix de ce logement." : "Each sale kept covers one single home: its price is the price of that home."
          : F
            ? `${whole(num(f.blocks))} ventes sur ${whole(num(f.sales))} portent sur plusieurs logements, jusqu'à ${whole(num(f.max))}${f.min === 0 ? ", ou sur aucun" : ""}. Leur prix n'est pas celui d'un logement${v.status === "fail" ? `. ${UNREPAIRED}` : " : elles sont retirées."}`
            : `${whole(num(f.blocks))} sales out of ${whole(num(f.sales))} cover several homes, up to ${whole(num(f.max))}${f.min === 0 ? ", or none" : ""}. Their price is not the price of a home${v.status === "fail" ? `. ${UNREPAIRED}` : ": they are left out."}`;
      case "perdues":
        if (f.cause === "join") return F ? `La jointure garde ${whole(num(f.rows) - num(f.lost))} ${many(f.entity)} sur ${whole(num(f.rows))}.` : `The join keeps ${whole(num(f.rows) - num(f.lost))} ${many(f.entity)} out of ${whole(num(f.rows))}.`;
        if (f.cause === "none") return F ? "La requête ne laisse tomber aucune ligne vide." : "The query drops no empty row.";
        return F
          ? num(f.lost) ? `${rowsOf(f.lost)} sur ${whole(num(f.rows))} (${share(num(f.lost) / num(f.rows))}) ${num(f.lost) < 2 ? "n'a pas la valeur demandée et est ignorée" : "n'ont pas la valeur demandée et sont ignorées"}.` : `Les ${whole(num(f.rows))} lignes lues ont toutes la valeur demandée.`
          : num(f.lost) ? `${rowsOf(f.lost)} out of ${whole(num(f.rows))} (${share(num(f.lost) / num(f.rows))}) ${num(f.lost) === 1 ? "lacks the value asked for and is" : "lack the value asked for and are"} ignored.` : `All ${whole(num(f.rows))} rows read have the value asked for.`;
      case "taille":
        return num(f.few)
          ? F
            ? `${num(f.groups) === 1 ? `Le résultat repose sur ${unitsOf(f.smallest, f.entity)}` : `${whole(num(f.few))} résultats sur ${whole(num(f.groups))} reposent sur moins de ${f.limit} ${many(f.entity)}`} : trop peu pour généraliser.`
            : `${num(f.groups) === 1 ? `The result rests on ${unitsOf(f.smallest, f.entity)}` : `${whole(num(f.few))} results out of ${whole(num(f.groups))} rest on fewer than ${f.limit} ${many(f.entity)}`}: too few to generalise.`
          : F
            ? num(f.groups) === 1 ? `Le résultat repose sur ${unitsOf(f.smallest, f.entity)}.` : `Chaque résultat repose sur ${unitsOf(f.smallest, f.entity)} ou plus.`
            : num(f.groups) === 1 ? `The result rests on ${unitsOf(f.smallest, f.entity)}.` : `Each result rests on ${unitsOf(f.smallest, f.entity)} or more.`;
      case "extremes": {
        const weight = percent(num(f.share), num(f.share) < 0.1 ? 1 : 0);
        const top = F ? `La valeur la plus grande pèse ${weight} de la somme.` : `The largest value weighs ${weight} of the sum.`;
        if (f.mode === "sum") return top;
        const digits = Math.abs(num(f.median)) < 100 ? 1 : 0;
        return F ? `Moyenne ${dec(num(f.mean), digits)}, médiane ${dec(num(f.median), digits)}${v.status === "warn" ? " : quelques valeurs élevées tirent la moyenne." : "."} ${top}` : `Mean ${dec(num(f.mean), digits)}, median ${dec(num(f.median), digits)}${v.status === "warn" ? ": a few high values pull the mean." : "."} ${top}`;
      }
      case "periode":
        if (v.status === "fail") return F ? `La question porte sur ${f.asked}. Les données vont ${years(f.from, f.to)} : le résultat ne répond pas à la question.` : `The question is about ${f.asked}. The data run ${years(f.from, f.to)}: the result does not answer the question.`;
        if (v.status === "warn") return F ? `La requête a lu les dates ${years(f.from, f.to)}, ce qui ne correspond pas à la période demandée.` : `The query read dates ${years(f.from, f.to)}, which is not the period asked for.`;
        return F ? `Dates lues : ${years(f.from, f.to)}.` : `Dates read: ${years(f.from, f.to)}.`;
      case "structure":
        return v.status === "fail"
          ? F ? `La requête trouve ${whole(num(f.found))} résultats et en garde ${whole(num(f.kept))} sans dire lequel choisir. Le nombre obtenu est arbitraire : posez la question autrement.` : `The query finds ${whole(num(f.found))} results and keeps ${whole(num(f.kept))} without saying which. The figure obtained is arbitrary: ask the question in another way.`
          : F ? "La requête réunit plusieurs calculs. Chacun est vérifié, leur réunion ne l'est pas." : "The query puts several calculations together. Each one is checked, their union is not.";
      case "grandeur":
        return v.status === "fail"
          ? F ? `${dec(num(f.value), 0)} est hors de la plage plausible pour une moyenne (${whole(num(f.low))} à ${whole(num(f.high))}).` : `${dec(num(f.value), 0)} is outside the plausible range for an average (${whole(num(f.low))} to ${whole(num(f.high))}).`
          : F ? `Le résultat est dans la plage plausible fixée d'avance (${whole(num(f.low))} à ${whole(num(f.high))}).` : `The result is within the plausible range set in advance (${whole(num(f.low))} to ${whole(num(f.high))}).`;
    }
  })();
  return typo(s);
}
