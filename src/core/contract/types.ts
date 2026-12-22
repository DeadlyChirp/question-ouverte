export type Lang = "fr" | "en";
export type Text = Record<Lang, string>;

export type EntityId = "vente" | "logement" | "accident" | "lieu" | "vehicule" | "usager";

/** Something that can be counted, and the column that names it once. */
export interface Entity {
  id: EntityId;
  /** The table where one row is one entity. DVF has no such table for a sale: that is its trap. */
  table: string | null;
  key: string | null;
  one: Text;
  many: Text;
  /** Words of a question that ask for this entity, accents removed. */
  words: RegExp;
}

export interface Column {
  name: string;
  type: "INTEGER" | "DOUBLE" | "VARCHAR" | "DATE" | "BOOLEAN";
  about: Text;
  /** Computed when the files are built, for the checks. The model is not told about it. */
  computed?: boolean;
  /** Closed list of values, given to the model and to the reader. */
  values?: string[];
  /** The entity this value belongs to when it is not the row itself: the value is repeated on every row of that entity. */
  of?: EntityId;
  /** Present when the column is a number that queries aggregate. */
  measure?: Measure;
}

export interface Measure {
  unit: Text;
  /** Range in which an average of this measure is plausible. Chosen by hand and shown on the page. */
  plausible: [number, number];
  /** The value covers the whole entity, not the dwelling on the row. An average "per dwelling" needs sales of one dwelling. */
  shared?: boolean;
}

export interface Table {
  name: string;
  dataset: "dvf" | "accidents";
  /** What one row is. */
  row: Text;
  /** Which part of France the rows cover. The model reads it too: without it, it takes the 12 departments of the sales for the limit of every table. */
  cover: Text;
  entity: EntityId | null;
  dateColumn?: string;
  columns: Column[];
  traps: { text: Text; source: string }[];
}
