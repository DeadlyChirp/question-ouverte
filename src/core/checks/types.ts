import type { EntityId, Measure } from "../contract/index.ts";
import type { Engine, Node, Row } from "../sql/ast.ts";

export type CheckId = "repetition" | "partage" | "perdues" | "taille" | "extremes" | "periode" | "grandeur" | "structure" | "unite";
/** `repaired`: the check failed, the query was corrected and the check passes on the corrected query. */
export type Status = "ok" | "repaired" | "warn" | "fail" | "skip";

export interface Verdict {
  id: CheckId;
  status: Status;
  facts: Record<string, number | string | null>;
  /** The query that decided. Shown to the reader. */
  probe?: string;
  /** Rows of the probe that prove the verdict. Totals only, never one sale. */
  proof?: Row[];
}

export interface Context {
  engine: Engine;
  root: Node;
  /** Lower case, accents removed. */
  question: string;
  /** What the model says about its own result. The reader sees it, so it is checked too. */
  said?: Said;
}

export interface Said {
  unite?: string;
  phrase?: string;
  hypothese?: string;
}

export interface MeasureUse {
  table: string;
  column: string;
  entity: EntityId;
  key: string;
  measure: Measure;
}
