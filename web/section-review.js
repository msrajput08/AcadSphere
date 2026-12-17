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

// Recognize only explicitly named scopes, not free-form inferred section titles.
const scopePattern = /^(?:#{1,6}\s+)?(?:(Abstract|Executive summary|Summary|Introduction|Background|Methods?|Methodology|Results|Discussion|Conclusion|Literature review|Appendix|References|Bibliography)\s*:|Section\s+"([^"|\r\n]{1,100})"\s*:)\s*(.*)$/i;
export const sectionScope = (line) => scopePattern.test(line.trim());

export function sectionBriefs(documents) {
  const found = new Map();
  for (const doc of documents) {
    for (const raw of doc.text.split(/[\n;]+|(?<=\.)\s+/)) {
      const match = raw.trim().match(scopePattern);
      if (!match) continue;
      const heading = match[1] || match[2], key = normalize(heading);
      const phrase = match[3].trim().replace(/(?<=\d),(?=\d{3}\b)/g, "").replace(/\.$/, "");
      const range = phrase.match(/^(?:between\s+)?(\d{1,6})\s*(?:[-–—]|to|and)\s*(\d{1,6})\s+words?$/i);
      const bound = phrase.match(/^(minimum(?: of)?|at least|maximum(?: of)?|at most|no more than|up to|word limit)\s*:?\s*(\d{1,6})\s+words?$/i);
      if (!range && !bound) continue;
      const entry = found.get(key) || { heading, lows: new Set(), highs: new Set(), sources: [] };
      if (range) {
        entry.lows.add(+range[1]);
        entry.highs.add(+range[2]);
      } else {
        (/^(minimum|at least)/i.test(bound[1]) ? entry.lows : entry.highs).add(+bound[2]);
      }
      entry.sources.push((doc.name ? doc.name + " · " : "") + raw.trim().slice(0, 320));
      found.set(key, entry);
    }
  }
  const list = [], conflicts = [];
  for (const { heading, lows, highs, sources } of found.values()) {
    const min = [...lows][0] ?? 0, max = [...highs][0] ?? 999999;
    if (lows.size > 1 || highs.size > 1 || min > max) {
      conflicts.push(heading);
      continue;
    }
    list.push({ heading, min, max, source: sources.join(" / ") });
  }
  return { list: list.slice(0, 40), conflicts };
}
