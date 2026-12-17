// Import only explicit, internally consistent maximums. Never infer a grade.
const heading = /^(?:#{1,6}\s*)?(?:(?:assessment|marking|evaluation)\s+)?(?:rubric|criteria|criterion)(?:\s*(?:[|:–-]\s*)?(?:(?:maximum|max)\s+)?(marks?|points?|weights?\s*(?:\(%\)|%)|%))?(?:\s*(?:[:–-]\s*)?out of\s+(\d{1,6}(?:\.\d{1,2})?))?\s*:?$/i;
const rowPattern = /^(?:[-*•]\s+|\d{1,2}[.)]\s+)?(.{1,120}?)(?:\s*\|\s*|\s*:\s*|\s+)(\d{1,6}(?:\.\d{1,2})?)\s*(%|marks?|points?)?$/i;
const optional = /\b(?:optional|either|choose|choice of|attempt only|select|bonus|extra credit|alternative|or|not required|may omit)\b/i;
const unitOf = (s) => s ? (s.includes("%") ? "percent" : "marks") : "";
const hundredths = (n) => Math.round(Number(n) * 100);
const headerAt = (line) => heading.exec(line);

export function parseWeightedRubric(input) {
  if (typeof input !== "string" || input.length > 50000)
    throw Error("Copy one rubric with at most 50,000 characters.");
  const lines = input.split(/\r?\n/).map((line) => line.trim());
  if (lines.length > 600) throw Error("Copy one rubric with at most 600 lines.");
  const headers = lines.map((line, i) => headerAt(line) ? i : -1).filter(i => i >= 0);
  if (!headers.length)
    throw Error("Start with a Rubric or Criteria | Marks heading.");
  let start = headers[0], end = start;
  let [, declared, expected] = headerAt(lines[start]);
  let unit = unitOf(declared);
  // A copied DOCX table may follow a separate Rubric heading.
  for (const next of headers.slice(1)) {
    if (lines.slice(end + 1, next).some(Boolean))
      throw Error("More than one rubric found. Copy just one rubric.");
    const [, nextUnit, nextTotal] = headerAt(lines[next]);
    if (!nextUnit || (unit && unit !== unitOf(nextUnit)) || (expected && nextTotal && hundredths(expected) !== hundredths(nextTotal)))
      throw Error("Rubric headings are ambiguous or conflicting.");
    unit ||= unitOf(nextUnit);
    expected ||= nextTotal;
    end = next;
  }
  let i = end + 1;
  while (!lines[i] && i < lines.length) i++;
  const entries = [], seen = new Set();
  let rowTotal = null;
  const unspecified = [];
  for (; i < lines.length && lines[i] && !/^#{1,6}\s/.test(lines[i]); i++) {
    const match = rowPattern.exec(lines[i]);
    if (!match || optional.test(lines[i]) || /[|:]\s*$/.test(match[1]) || /[-−]\s*$/.test(match[1]))
      throw Error("Unclear rubric row: " + lines[i].slice(0, 100));
    const [, raw, amount, suffix] = match;
    const label = raw.trim(), value = hundredths(amount), explicit = unitOf(suffix);
    if (!/\p{L}/u.test(label) || label.includes("|") || value <= 0 || value > 1000000)
      throw Error("Use positive maximums up to 10,000, with one label per row.");
    if (explicit && unit && explicit !== unit)
      throw Error("Do not mix percentage weights and marks.");
    unit ||= explicit;
    if (/^total(?:\s+(?:marks|points|weight))?$/i.test(label)) {
      if (rowTotal !== null) throw Error("More than one total found.");
      rowTotal = value;
      continue;
    }
    if (!explicit) unspecified.push(label);
    if (rowTotal !== null) throw Error("The total must be the last rubric row.");
    const key = label.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) throw Error("Duplicate criterion: " + label);
    seen.add(key);
    entries.push({ label, max: value / 100 });
    if (entries.length > 60) throw Error("Import no more than 60 criteria.");
  }
  if (lines.slice(i).some(line => rowPattern.test(line)))
    throw Error("Additional weighted rows found after the rubric. Copy only one complete block.");
  const declaredUnit = headers.some(index => unitOf(headerAt(lines[index])[1]));
  if (!unit || (!declaredUnit && unspecified.length))
    throw Error("Specify marks or percentages in the heading or on every criterion.");
  if (entries.length < 2) throw Error("Enter at least two explicitly weighted criteria.");
  const total = entries.reduce((n, entry) => n + hundredths(entry.max), 0);
  if ((unit === "percent" && total !== 10000) ||
      (rowTotal !== null && rowTotal !== total) ||
      (expected && hundredths(expected) !== total))
    throw Error("Criterion maximums do not match the declared total.");
  return { criteria: entries, total: total / 100, unit, source: lines.slice(start, i).join("\n") };
}
