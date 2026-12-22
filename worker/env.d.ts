/** The few Cloudflare types this Worker uses. Written by hand so that the project does not need the whole type package. */
interface DurableObjectState {
  storage: { sql: { exec(query: string, ...values: (string | number)[]): { toArray(): Record<string, unknown>[] } } };
}
interface DurableObjectNamespace<T> {
  idFromName(name: string): unknown;
  get(id: unknown): T;
}
declare module "cloudflare:workers" {
  export class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}
