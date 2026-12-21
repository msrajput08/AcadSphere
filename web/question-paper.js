// A paper can require particular parts, a choice from a set, or both.
// Each label belongs to exactly one group so the same answer cannot count twice.
export function questionGroups(plan, count) {
  if (plan == null || plan === "") return [];
  if (typeof plan !== "string" || plan.length > 2500)
    throw Error("Limit the question plan to 2,500 characters.");
  if (!plan.trim()) return [];
  if (Number(count || 0) !== 0)
    throw Error(
      "Use the question plan or the Q1…Qn count. Set the count to zero for a plan.",
    );
  const seen = new Map();
  const groups = [];
  for (const row of plan.trim().split(/\r?\n/)) {
    if (!row.trim()) continue;
    const match = /^(all|any\s+([1-9]\d?|100))\s*:\s*(.+)$/i.exec(row.trim());
    if (!match)
      throw Error(
        "Start each line with All or Any followed by the number of answers to choose.",
      );
    const labels = match[3].split(",").map((entry) => {
      const part = /^Q([1-9]\d?|100)(?:\(([a-z])\))?$/i.exec(entry.trim());
      if (!part)
        throw Error("Use comma-separated labels such as Q1, Q2(a), Q2(b).");
      const base = "Q" + part[1];
      const suffix = (part[2] || "").toLowerCase();
      const parts = seen.get(base) || new Set();
      if (parts.has(suffix) || parts.has("") || (!suffix && parts.size))
        throw Error(
          "List each question once. Use either its parent label or its individual parts.",
        );
      parts.add(suffix);
      seen.set(base, parts);
      return suffix ? base + "(" + suffix + ")" : base;
    });
    const required = +match[2] || labels.length;
    if (required > labels.length)
      throw Error("The requested number exceeds the listed choices.");
    groups.push({ labels, required });
  }
  if (groups.reduce((n, g) => n + g.labels.length, 0) > 100)
    throw Error("Use at most 100 question labels.");
  return groups;
}

const instruction =
  /^(?:answer|attempt|complete)\s+(all|any\s+([1-9]\d?|100|one|two|three|four|five|six|seven|eight|nine|ten))\s+(?:(?:of\s+)?(?:the\s+)?(?:following\s+)?)questions?(?:\s+in\s+this\s+section)?\s*[:.!]?$/i;
const numbers = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

// Keep the existing simple all-questions rule for a single Q1…Qn series.
// Only expand directions that are explicit, ordered and unambiguous.
export function paperProposal(input) {
  if (!/\b(?:answer|attempt|complete)\s+(?:all|any)\b/i.test(input))
    return null;
  const groups = [];
  let current,
    last = 0,
    part = 0,
    directions = [],
    total = 0;
  for (const line of input.split(/\r?\n/)) {
    const row = line.trim().replace(/^#{1,6}\s+/, "");
    if (!row) continue;
    const direction = instruction.exec(row);
    if (direction) {
      const n = direction[2]?.toLowerCase();
      current = { count: n ? +n || numbers.indexOf(n) : 0, labels: [] };
      groups.push(current);
      directions.push(row);
      continue;
    }
    if (
      /\b(?:optional|either|choose|choice of|any|select|example|bonus|extra credit|alternative|or|except|not required|omit)\b/i.test(
        row,
      ) ||
      /^(?:answer|attempt|complete)\b/i.test(row) ||
      /^\([a-z]\)/i.test(row)
    )
      return null;
    const question =
      /^Q(?:uestion)?\s*([1-9]\d?|100)(?:[.:]?\s*\(([a-z])\))?(?:\s*[.):–-]\s*|\s+)(\S.*)$/i.exec(
        row,
      );
    if (!question) {
      if (/^(?:Q(?:uestion)?\s*\d|\d+[.)]\s)/i.test(row)) return null;
      continue;
    }
    if (
      !current ||
      ++total > 100 ||
      /^(?:\([a-z]\)|[a-z]\))/i.test(question[3])
    )
      return null;
    const n = +question[1],
      suffix = question[2]?.toLowerCase();
    const letter = suffix ? suffix.charCodeAt(0) - 96 : 0;
    if (n === last + 1 && letter <= 1) last = n;
    else if (n !== last || !part || letter !== part + 1) return null;
    part = letter;
    // Choosing whole questions with nested parts needs a human interpretation.
    if (suffix && current.count) return null;
    current.labels.push("Q" + n + (suffix ? "(" + suffix + ")" : ""));
  }
  if (
    total < 2 ||
    groups.some((g) => !g.labels.length || g.count > g.labels.length)
  )
    return null;
  if (
    groups.length === 1 &&
    !groups[0].count &&
    total === last &&
    !groups[0].labels.some((k) => k.includes("("))
  )
    return null;
  const value = groups
    .map(
      (g) => (g.count ? "Any " + g.count : "All") + ": " + g.labels.join(", "),
    )
    .join("\n");
  return { key: "questionPlan", value, source: directions.join(" / ") };
}
