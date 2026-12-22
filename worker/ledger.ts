/**
 * What this site may spend, and who spends it. Runs inside one Durable Object, so a reservation is atomic:
 * two visitors cannot both take the last neurons of the day.
 */
export interface Sql {
  exec(query: string, ...values: (string | number)[]): Record<string, unknown>[];
}
export type Refusal = "day" | "hour";

/** Neurons per day for this site. The account has 10,000 free ones, shared with other projects. */
export const DAY_LIMIT = 3000;
/** Questions per visitor and hour. */
export const HOUR_LIMIT = 10;
const CACHE_ROWS = 2000;

export class Ledger {
  private readonly sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.exec("CREATE TABLE IF NOT EXISTS spent (day TEXT PRIMARY KEY, neurons REAL NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS visits (visitor TEXT, hour INTEGER, n INTEGER NOT NULL, PRIMARY KEY (visitor, hour))");
    sql.exec("CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)");
  }

  private static day = (now: number): string => new Date(now).toISOString().slice(0, 10);

  /** Takes `cost` neurons in advance. Refuses when the day or the hour is used up. */
  reserve(visitor: string, cost: number, now: number): { ok: true } | { ok: false; why: Refusal } {
    const day = Ledger.day(now);
    const hour = Math.floor(now / 3_600_000);
    if (this.spentToday(now) + cost > DAY_LIMIT) return { ok: false, why: "day" };
    const n = Number(this.sql.exec("SELECT n FROM visits WHERE visitor = ? AND hour = ?", visitor, hour)[0]?.n ?? 0);
    if (n >= HOUR_LIMIT) return { ok: false, why: "hour" };
    if (n === 0) {
      // Nothing about a visitor is kept longer than two hours.
      this.sql.exec("DELETE FROM visits WHERE hour < ?", hour - 1);
      this.sql.exec("DELETE FROM spent WHERE day < ?", Ledger.day(now - 7 * 86_400_000));
    }
    this.sql.exec("INSERT INTO visits VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", visitor, hour);
    this.sql.exec("INSERT INTO spent VALUES (?, ?) ON CONFLICT DO UPDATE SET neurons = neurons + excluded.neurons", day, cost);
    return { ok: true };
  }

  /** Replaces the reservation by the real cost (0 when the call failed). */
  settle(reserved: number, real: number, now: number): void {
    this.sql.exec("UPDATE spent SET neurons = MAX(0, neurons + ?) WHERE day = ?", real - reserved, Ledger.day(now));
  }

  spentToday(now: number): number {
    return Number(this.sql.exec("SELECT neurons FROM spent WHERE day = ?", Ledger.day(now))[0]?.neurons ?? 0);
  }

  recall(key: string): string | null {
    return (this.sql.exec("SELECT body FROM cache WHERE key = ?", key)[0]?.body as string | undefined) ?? null;
  }

  keep(key: string, body: string, now: number): void {
    this.sql.exec("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, body, now);
    const rows = Number(this.sql.exec("SELECT COUNT(*) AS n FROM cache")[0].n);
    if (rows > CACHE_ROWS) this.sql.exec("DELETE FROM cache WHERE key IN (SELECT key FROM cache ORDER BY at LIMIT ?)", rows - CACHE_ROWS + 200);
  }
}
