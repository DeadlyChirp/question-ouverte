/** The sentence of the model with the computed figure put in it. The model never writes the figure itself. Pure. */

/** Units written as a symbol stay with the figure. Words (« personnes », « ventes ») go next to it. */
export const isSymbol = (unit: string): boolean => /^(€|euros?|%|pour ?cent\w*|percent)|m²|m2/i.test(unit.trim());

/**
 * `value` is the figure as displayed, with its symbol if it has one; null when the result is a table.
 * A placeholder left over makes the sentence useless: the sentence is dropped.
 */
export function phrase(text: string, value: string | null, unit: string): string {
  if (value === null) return /[{}]/.test(text) ? "" : text;
  const word = unit.trim();
  // The word is added only where the sentence has none: « {n} en 2025 » needs it, « {n} cyclistes » does not.
  const bare = /\{[^{}]*\}\s*(?:$|[.,;:!?)]|(?:en|à|au|aux|dans|sur|par|pour|ont|sont|in|on|at|per|by|for|of|were|was|are)(?!\p{L}))/iu.test(text);
  const said = !word || !bare || text.toLowerCase().includes(word.toLowerCase());
  const s = isSymbol(unit) ? text.replace(/\{[^{}]*\}(\s*(€\/m[²2]|€|euros?\b|%))?/g, value) : text.replace(/\{[^{}]*\}/g, said ? value : `${value} ${word}`);
  return /[{}]/.test(s) ? "" : s;
}
