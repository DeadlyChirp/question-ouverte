import { DurableObject } from "cloudflare:workers";
import { handle, type Deps } from "./api.ts";
import { Ledger, type Refusal, type Sql } from "./ledger.ts";

interface Env {
  AI: Deps["ai"];
  BUDGET: DurableObjectNamespace<Budget>;
}

export class Budget extends DurableObject<Env> {
  private readonly ledger: Ledger;
  private salt: { day: string; value: string } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql: Sql = { exec: (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray() };
    this.ledger = new Ledger(sql);
  }

  /** The address of a visitor is never written: only a fingerprint with a random salt that lives in memory for a day at most. */
  private async fingerprint(ip: string): Promise<string> {
    const day = new Date().toISOString().slice(0, 10);
    if (this.salt?.day !== day) this.salt = { day, value: crypto.randomUUID() };
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(this.salt.value + ip));
    return Array.from(new Uint8Array(hash).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async reserve(ip: string, cost: number): Promise<{ ok: true } | { ok: false; why: Refusal }> {
    return this.ledger.reserve(await this.fingerprint(ip), cost, Date.now());
  }
  async settle(reserved: number, real: number): Promise<void> {
    this.ledger.settle(reserved, real, Date.now());
  }
  async recall(key: string): Promise<string | null> {
    return this.ledger.recall(key);
  }
  async keep(key: string, body: string): Promise<void> {
    this.ledger.keep(key, body, Date.now());
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const ledger = env.BUDGET.get(env.BUDGET.idFromName("budget"));
    return handle(request, { ai: env.AI, ledger });
  },
};
