/** What the model is asked, and how its answer is read. Shared by the Worker, the evaluation and the tests. */
import { schemaForPrompt } from "./contract/index.ts";

export interface Draft {
  possible: boolean;
  sql: string;
  /** One sentence with {valeur} in place of the figure. */
  phrase: string;
  unite: string;
  hypothese: string;
  manque: string;
}

export interface Message {
  role: "system" | "user";
  content: string;
}

export const LIMITS = { question: 300, outputTokens: 900 } as const;

export const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    possible: { type: "boolean" },
    sql: { type: "string" },
    phrase: { type: "string" },
    unite: { type: "string" },
    hypothese: { type: "string" },
    manque: { type: "string" },
  },
  required: ["possible", "sql", "phrase", "unite", "hypothese", "manque"],
  additionalProperties: false,
} as const;

/** Added to the prompt in one variant of the evaluation only: does a warning do the work of the checks? */
export const WARNING = `Attention : dans dvf, valeur_fonciere est le prix de la vente entière, répété sur chaque ligne de la vente, et une vente peut contenir plusieurs logements. Une jointure sur num_acc peut répéter une personne ou un accident sur plusieurs lignes.`;

export function messages(question: string, { warned = false, english = false } = {}): Message[] {
  const system = `Tu écris une requête SQL DuckDB qui répond à une question en langage courant.

Tables disponibles :

${schemaForPrompt()}

Règles :
- Une seule requête SELECT, sur ces tables et ces colonnes uniquement. Pas de point-virgule, pas de commentaire.
- Les valeurs de texte s'écrivent exactement comme dans la liste. Aujourd'hui, nous sommes en décembre 2026.
- Donne un alias court en français à chaque colonne calculée. Trie les classements et limite-les à 10 lignes si la question ne dit rien.
- Si les tables ne contiennent pas l'information demandée, mets possible à false, sql vide, et nomme dans manque, en quelques mots, l'information absente.
- phrase : une phrase dans la langue de la question, avec {valeur} à la place du nombre quand le résultat est un seul nombre. N'invente jamais de nombre.
- unite : unité du résultat, par exemple €, €/m², ventes, personnes, %, ans.
- hypothese : ce que tu as supposé, en une courte phrase, ou vide.${english ? "\n- La personne lit l'anglais : écris phrase, unite, hypothese et manque en anglais. Les valeurs des colonnes restent en français dans la requête." : ""}${warned ? `\n\n${WARNING}` : ""}

Réponds avec un objet JSON : {"possible": true, "sql": "...", "phrase": "...", "unite": "...", "hypothese": "...", "manque": ""}`;
  return [
    { role: "system", content: system },
    { role: "user", content: question },
  ];
}

export class Unreadable extends Error {}

/** Longest text shown for each field, in characters. The model is asked for a few words or one short sentence. */
const LONGEST = { sql: 4000, phrase: 300, unite: 40, hypothese: 140, manque: 90 } as const;
/** A model that hesitates writes a paragraph. Its text is shown whole or left out, never cut. */
const whole = (text: string, max: number): string => (text.length > max ? "" : text);
const oneSentence = (text: string): string => (/[.!?…]\s+\p{Lu}|\n/u.test(text) ? "" : text);

/** Reads the JSON of the model, with or without a code fence or a thinking block around it. */
export function read(text: string): Draft {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const from = clean.indexOf("{");
  const to = clean.lastIndexOf("}");
  if (from < 0 || to <= from) throw new Unreadable("no JSON");
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(clean.slice(from, to + 1)) as Record<string, unknown>;
  } catch {
    throw new Unreadable("broken JSON");
  }
  const s = (k: keyof typeof LONGEST): string => (typeof raw[k] === "string" ? whole((raw[k] as string).trim(), LONGEST[k]) : "");
  const d: Draft = { possible: raw.possible !== false, sql: s("sql"), phrase: s("phrase"), unite: s("unite"), hypothese: oneSentence(s("hypothese")), manque: oneSentence(s("manque")) };
  if (d.possible && !d.sql) throw new Unreadable("no SQL");
  if (!d.possible) d.sql = "";
  return d;
}

/** Prices of Workers AI in neurons per million tokens, read on 2026-12-22: https://developers.cloudflare.com/workers-ai/platform/pricing/ */
export const PRICES = {
  "@cf/google/gemma-4-26b-a4b-it": { input: 9091, output: 27273 },
  "@cf/openai/gpt-oss-20b": { input: 18182, output: 27273 },
} as const;
export type Model = keyof typeof PRICES;
export const neurons = (m: Model, input: number, output: number): number => (input * PRICES[m].input + output * PRICES[m].output) / 1e6;
/** Used before a call, when the real count is not known. French runs near 4 characters per token; 3 is on the safe side. */
export const guessTokens = (chars: number): number => Math.ceil(chars / 3);

export function modelInput(model: Model, chat: Message[]): Record<string, unknown> {
  const base = { messages: chat, temperature: 0, seed: 7, max_tokens: LIMITS.outputTokens, response_format: { type: "json_schema", json_schema: { name: "requete", schema: DRAFT_SCHEMA, strict: true } } };
  return model.includes("gemma") ? { ...base, chat_template_kwargs: { enable_thinking: false } } : { ...base, reasoning_effort: "low" };
}

/** Workers AI answers in two shapes depending on the model: its own, or the one of chat completions. */
export function outputOf(r: Record<string, unknown>): { text: string; input: number; output: number } {
  const usage = (r.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  const choice = (r.choices as { message?: { content?: string | null } }[] | undefined)?.[0];
  const direct = r.response;
  const text = choice?.message?.content ?? (typeof direct === "string" ? direct : direct ? JSON.stringify(direct) : "");
  return { text, input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 };
}
