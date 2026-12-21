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

// Structured imports require named columns. A previous student's score is
// never used as a criterion maximum or transferred to a new assessment.
const columnTypes = [
  ["label", /^(?:criterion|criteria|criterion name)$/i],
  ["max", /^(?:(?:max(?:imum)?\s+)?(?:marks?|points?)|max(?:imum)?)$/i],
  ["percent", /^(?:weights?\s*)?(?:\(%\)|%)$/i],
  ["levels", /^(?:levels?|performance levels?|descriptions?|descriptors?)$/i],
  ["concept", /^(?:assessed )?concept$/i],
  ["ignore", /^(?:awarded|score|marks awarded|points awarded)$/i],
];

export function reviewRubricSource(input) {
  if (typeof input !== "string" || input.length > 50000)
    throw Error("Copy one rubric with at most 50,000 characters.");
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.length > 600) throw Error("Copy one rubric with at most 600 lines.");
  const start = lines.findIndex(line => line.trim());
  if (start < 0) throw Error("Paste a rubric or select a file.");
  const title = /^#*\s*(?:(?:assessment|marking|evaluation)\s+)?rubric\s*:?\s*$/i;
  const first = title.test(lines[start]) ? start + 1 : start;
  const header = lines[first] || "";
  const separator = header.includes("\t") ? "\t" : "|";
  const split = line => line.split(separator).map(x => x.trim());
  const keys = split(header).map(cell => columnTypes.find(([,pattern]) => pattern.test(cell))?.[0]);
  if (keys.length < 2 || !keys.includes("label") ||
      (separator === "|" && keys.length === 2 && headerAt(header)))
    return parseWeightedRubric(input);
  if (keys.some(k => !k) || new Set(keys).size !== keys.length ||
      keys.includes("max") === keys.includes("percent"))
    throw Error("Use one Criterion column, one Marks or Weight (%) column, and optional Levels, Concept or Awarded columns. Remove unknown or duplicate headings.");
  const unit = keys.includes("percent") ? "percent" : "max";
  const rows = [];
  const labels = new Set();
  let total = 0, declared;
  for (let i = first + 1; i < lines.length; i++) {
    const cells = split(lines[i]);
    if (cells.every(x => !x)) continue;
    const fail = reason => { throw Error("Row " + (i + 1) + " · " + reason); };
    if (cells.length !== keys.length) fail("Keep the same number of columns as the header.");
    if (declared !== undefined) fail("The total must be the last row.");
    const item = Object.fromEntries(keys.map((key,j) => [key,cells[j]]));
    const amount = /^(\d{1,6}(?:\.\d{1,2})?)\s*(%|marks?|points?)?$/i.exec(item[unit]);
    if (!amount || (amount[2] && (amount[2] === "%") !== (unit === "percent")))
      fail("Use a numeric maximum in the header's units.");
    const max = hundredths(amount[1]);
    if (max <= 0) fail("Maximums must be positive.");
    if (/^total(?:\s+(?:marks|points|weight))?$/i.test(item.label)) {
      declared = max;
      continue;
    }
    if (max > 1000000 || !/\p{L}/u.test(item.label) || optional.test(item.label) ||
        item.label.length > 200 || item.levels?.length > 1000 || item.concept?.length > 80)
      fail("Check the criterion name, maximum, concept and levels. Resolve optional items first.");
    const key = item.label.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
    if (labels.has(key)) fail("Duplicate criterion.");
    labels.add(key);
    total += max;
    rows.push({label:item.label, max:max/100, levels:item.levels || "", concept:item.concept || ""});
    if (rows.length > 60) fail("Use up to 60 criteria.");
  }
  if (rows.length < 2 && !(rows.length && keys.includes("levels") && keys.includes("ignore")))
    throw Error("Enter at least two explicitly weighted criteria.");
  if ((declared !== undefined && total !== declared) || (unit === "percent" && total !== 10000))
    throw Error("Criterion maximums do not match the declared total. Percentage weights must add to 100.");
  return {criteria:rows, total:total/100, unit:unit === "percent" ? "percent" : "marks", ignoredScores:keys.includes("ignore")};
}
