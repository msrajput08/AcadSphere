import { lineLocator } from "./evidence.js";

const normalize = (s) =>
  s.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

// Explicit, bounded rules. Scope is opted in rather than inferred from prose.
export function sectionRules(value = "") {
  if (typeof value !== "string" || value.length > 6000)
    throw Error("Section limits must be text under 6,000 characters.");
  const rows = value.split(/\r?\n/).filter((x) => x.trim());
  if (rows.length > 40) throw Error("Use at most 40 section limits.");
  const seen = new Set();
  return rows.map((row) => {
    const [heading, low, high, extra] = row.split("|").map((x) => x.trim());
    if (
      extra !== undefined || !heading || heading.length > 100 ||
      !/^\d{1,6}$/.test(low) || !/^\d{1,6}$/.test(high) ||
      Number(low) > Number(high)
    )
      throw Error("Enter each section as Heading | minimum | maximum (whole words).");
    const key = normalize(heading);
    if (seen.has(key)) throw Error("Use one word limit per section heading.");
    seen.add(key);
    return { heading, key, min: Number(low), max: Number(high) };
  });
}

export function sectionChecks(text, rules) {
  if (!rules.length) return [];
  const sections = new Map(), active = [], locate = lineLocator(text);
  let offset = 0, fence = null;
  for (const raw of text.split("\n")) {
    const part = raw.replace(/\r$/, "");
    const delim = part.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (delim && (!fence || (delim[1][0] === fence[0] &&
        delim[1].length >= fence.length && !delim[2].trim()))) {
      fence = fence ? null : delim[1];
    } else if (!fence) {
      const match = part.match(/^#{1,6}[ \t]+(.+?)\s*#*\s*$/);
      if (match) {
        const depth = part.match(/^#+/)[0].length;
        while (active.length && active.at(-1).depth >= depth) active.pop();
        const entry = { depth, words: 0, position: locate(offset, part.length) };
        const key = normalize(match[1]);
        if (!sections.has(key)) sections.set(key, []);
        sections.get(key).push(entry);
        active.push(entry);
      } else if (active.length) {
        const words = (part.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
        for (const section of active) section.words += words;
      }
    }
    offset += raw.length + 1;
  }
  return rules.map(({ heading, key, min, max }) => {
    const entries = sections.get(key) || [];
    const requirement = "Section word count: " + heading;
    if (entries.length !== 1)
      return {
        requirement, status: "manual",
        evidence: entries.length ? "Repeated heading; identify the intended section." :
          "No exact marked heading found; mark the section or review it manually.",
      };
    const { words, position } = entries[0];
    const pass = words >= min && words <= max;
    return {
      requirement, position, status: pass ? "pass" : "issue",
      evidence: words + " words; required " + min + "–" + max +
        (pass ? "" : words < min ? " · Add relevant explanation." : " · Condense this section."),
    };
  });
}
