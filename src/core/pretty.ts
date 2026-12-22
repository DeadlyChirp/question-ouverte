/** Lays out the one-line SQL that DuckDB writes, and compares two layouts line by line. Pure. */

const BREAK = /^(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|INNER JOIN|LEFT JOIN|RIGHT JOIN|FULL JOIN|CROSS JOIN|JOIN|UNION ALL|UNION|QUALIFY)\b/;

export function pretty(sql: string): string {
  // DuckDB writes IN (SELECT ...) as = ANY(SELECT ...).
  const text = unwrap(sql.trim()).replace(/ = ANY\((?=\s*SELECT\b)/g, " IN (");
  let out = "";
  let depth = 0;
  /** For each open parenthesis: does it hold a subquery, and so an indented block? */
  const stack: number[] = [];
  let i = 0;
  let between = false;
  const line = (): void => {
    out = out.trimEnd() + "\n" + "  ".repeat(depth);
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < text.length && (text[j] !== c || text[j + 1] === c)) j += text[j] === c ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "(") {
      const block = /^\(\s*(SELECT|WITH|FROM)\b/.test(text.slice(i));
      // A subquery inside a condition starts from the indentation of that condition.
      const step = block ? (/\n *AND\b[^\n]*$/.test(out) ? 2 : 1) : 0;
      stack.push(step);
      out += "(";
      i++;
      if (block) {
        depth += step;
        line();
        while (text[i] === " ") i++;
      }
      continue;
    }
    if (c === ")") {
      const step = stack.pop() ?? 0;
      if (step) {
        depth--;
        line();
        depth -= step - 1;
      }
      out += ")";
      i++;
      continue;
    }
    const atWord = i === 0 || /[\s)]/.test(text[i - 1]);
    const inCall = stack.length > 0 && stack[stack.length - 1] === 0;
    if (atWord && !inCall) {
      const rest = text.slice(i);
      const m = BREAK.exec(rest);
      if (m) {
        line();
        out += m[0];
        i += m[0].length;
        continue;
      }
      if (/^BETWEEN\b/.test(rest)) between = true;
      if (/^AND\b/.test(rest)) {
        if (between) between = false;
        else {
          line();
          out += "  AND";
          i += 3;
          continue;
        }
      }
      if (/^SELECT\b/.test(rest) && out && !/\($|\n\s*$/.test(out)) line();
    }
    out += c;
    i++;
  }
  return out.split("\n").map((l) => l.trimEnd()).filter(Boolean).join("\n");
}

/** DuckDB puts every condition between parentheses: WHERE ((a) AND (b)). Drops the pairs that change nothing. */
function unwrap(sql: string): string {
  let s = sql.replaceAll("count_star()", "count(*)").replace(/\s+/g, " ");
  const drop = (at: number): boolean => {
    let d = 0;
    let quoted = false;
    for (let j = at; j < s.length; j++) {
      if (s[j] === "'") quoted = !quoted;
      if (quoted) continue;
      if (s[j] === "(") d++;
      if (s[j] === ")" && --d === 0) {
        const inside = s.slice(at + 1, j);
        if (/\bOR\b/.test(inside) || /^\s*(SELECT|WITH|FROM)\b/.test(inside)) return false;
        // A list of values keeps its parentheses, a condition does not need them here.
        s = s.slice(0, at) + inside + s.slice(j + 1);
        return true;
      }
    }
    return false;
  };
  for (const word of ["WHERE ", "AND ", "ON ", "HAVING "]) {
    let at = 0;
    while ((at = s.indexOf(word + "(", at)) >= 0) if (s.slice(0, at).endsWith("DISTINCT ") || !drop(at + word.length)) at += word.length + 1;
  }
  return s.replace(/CAST\('([^']*)' AS "?DATE"?\)/g, "DATE '$1'");
}

export interface DiffLine {
  mark: " " | "+" | "-";
  text: string;
}

/** Longest common subsequence on lines, indentation ignored. */
export function diff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const same = (i: number, j: number): boolean => a[i].trim() === b[j].trim();
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = same(i, j) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(i, j)) {
      out.push({ mark: " ", text: b[j] });
      i++;
      j++;
    } else if (i < a.length && (j >= b.length || best[i + 1][j] >= best[i][j + 1])) out.push({ mark: "-", text: a[i++] });
    else out.push({ mark: "+", text: b[j++] });
  }
  return out;
}
