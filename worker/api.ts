/** One route: a question in, a query out. The query is never run here, only in the visitor's browser. */
import { guessTokens, LIMITS, messages, modelInput, neurons, outputOf, read, Unreadable, type Draft, type Model } from "../src/core/model.ts";
import type { Refusal } from "./ledger.ts";

export const MODEL: Model = "@cf/google/gemma-4-26b-a4b-it";
export type Code = "bad-request" | "too-long" | "too-short" | Refusal | "allocation" | "unreadable" | "model";

export interface Deps {
  ai: { run(model: string, input: unknown): Promise<unknown> };
  ledger: {
    reserve(ip: string, cost: number): Promise<{ ok: true } | { ok: false; why: Refusal }>;
    settle(reserved: number, real: number): Promise<void>;
    recall(key: string): Promise<string | null>;
    keep(key: string, body: string): Promise<void>;
  };
}

class Refused extends Error {
  readonly code: Code;
  readonly status: number;
  constructor(code: Code, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (url.pathname !== "/api/sql") throw new Refused("bad-request", 404);
    if (request.method !== "POST") return Response.json({ error: "bad-request" }, { status: 405, headers: { allow: "POST" } });
    const from = request.headers.get("origin");
    if (from && new URL(from).host !== url.host) throw new Refused("bad-request", 403);
    const body = await request.text();
    if (body.length > 2000) throw new Refused("too-long", 413);
    const { question, english } = readQuestion(body);
    const draft = await ask(question, english, request.headers.get("cf-connecting-ip") ?? "local", deps);
    return Response.json({ draft, model: MODEL }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof Refused) return Response.json({ error: e.code }, { status: e.status });
    if (e instanceof Unreadable) return Response.json({ error: "unreadable" satisfies Code }, { status: 502 });
    const spent = /allocation|neurons|4006/i.test(String((e as Error)?.message));
    return Response.json({ error: (spent ? "allocation" : "model") satisfies Code }, { status: spent ? 429 : 502 });
  }
}

function readQuestion(body: string): { question: string; english: boolean } {
  let raw: unknown;
  let english = false;
  try {
    const sent = JSON.parse(body) as { question?: unknown; lang?: unknown } | null;
    raw = sent?.question;
    english = sent?.lang === "en";
  } catch {
    throw new Refused("bad-request", 400);
  }
  if (typeof raw !== "string") throw new Refused("bad-request", 400);
  const q = raw.replace(/\s+/g, " ").trim();
  if (q.length > LIMITS.question) throw new Refused("too-long", 400);
  if (q.replace(/[^\p{L}\p{N}]/gu, "").length < 6) throw new Refused("too-short", 400);
  return { question: q, english };
}

/** Short fingerprint of a text. It tells two versions of the prompt apart, nothing more. */
function stamp(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

async function ask(question: string, english: boolean, ip: string, deps: Deps): Promise<Draft> {
  const chat = messages(question, { english });
  // The prompt is part of the key: an answer given under another prompt, or in the other language, is not served again.
  const key = `${MODEL}|${stamp(chat[0].content)}|${question.toLowerCase()}`;
  const known = await deps.ledger.recall(key);
  if (known) return JSON.parse(known) as Draft;
  const cost = neurons(MODEL, guessTokens(chat[0].content.length + question.length), LIMITS.outputTokens);
  const pass = await deps.ledger.reserve(ip, cost);
  if (!pass.ok) throw new Refused(pass.why, 429);
  let real = 0;
  try {
    const out = outputOf((await deps.ai.run(MODEL, modelInput(MODEL, chat))) as Record<string, unknown>);
    // An unreadable answer was paid for all the same: the cost is known before it is read.
    real = neurons(MODEL, out.input, out.output);
    const draft = read(out.text);
    await deps.ledger.keep(key, JSON.stringify(draft));
    return draft;
  } finally {
    await deps.ledger.settle(cost, real);
  }
}
