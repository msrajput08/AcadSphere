// Keep offsets in UTF-16 units so textarea selections survive Unicode.
export function lineLocator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++)
    if (text[i] === "\n") starts.push(i + 1);
  return (start, len) => {
    let lo = 0,
      hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid] <= start) lo = mid;
      else hi = mid;
    }
    return { start, end: start + len, line: lo + 1 };
  };
}

const bibliography =
  /^[ \t]*(?:#{1,6}[ \t]+)?(?:references|bibliography|works cited|reference list)[ \t]*:?[ \t]*\r?$/im;
const note = (requirement, evidence, position, status = "manual") => ({
  requirement,
  evidence,
  position,
  status,
});
// Put a hard cap on expansion of ranges even inside very large submissions.
function numbers(group) {
  const found = new Set();
  for (const item of group.split(/[,;]/)) {
    const pair = item.trim().split(/\s*[-–—]\s*/);
    const start = Number(pair[0]),
      end = Number(pair.at(-1));
    if (
      pair.length > 2 ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 1 ||
      end < start ||
      end > 9999 ||
      end - start > 100 ||
      found.size + end - start > 100
    )
      return null;
    for (let n = start; n <= end; n++) found.add(n);
  }
  return found;
}

export function citationChecks(
  text,
  sourceCount = 0,
  locate = lineLocator(text),
) {
  const result = [];
  const heading = bibliography.exec(text);
  const narrative = heading ? text.slice(0, heading.index) : text;
  const after = heading ? text.slice(heading.index + heading[0].length) : "";
  const stop = after.search(/^[ \t]*(?:#{1,6}[ \t]+|append(?:ix|ices)\b)/im);
  const records = stop < 0 ? after : after.slice(0, stop);
  const index = new Map(),
    duplicates = new Set(),
    mentions = new Map();
  let uncertain = false,
    limited = false,
    count = 0,
    first;
  for (const m of records.matchAll(
    /^[ \t]*(?:\[(\d{1,4})\]|(\d{1,4})[.)])(?=[ \t]|$)[^\r\n]*/gm,
  )) {
    if (++count > 1000) {
      limited = true;
      break;
    }
    const number = Number(m[1] || m[2]);
    const position = locate(
      heading.index + heading[0].length + m.index,
      m[0].length,
    );
    if (index.has(number)) duplicates.add(number);
    else index.set(number, position);
    if (!number || !m[0].replace(/^\s*(?:\[\d+\]|\d+[.)])/, "").trim())
      uncertain = true;
  }
  count = 0;
  for (const m of narrative.matchAll(/\[([0-9][0-9,; \t–—-]{0,140})\]/gu)) {
    if (++count > 2000 || mentions.size >= 1000) {
      limited = true;
      break;
    }
    if (
      ["(", "["].includes(narrative[m.index + m[0].length]) ||
      /^(?:19|20)\d{2}$/.test(m[1])
    )
      continue;
    const pos = locate(m.index, m[0].length);
    const group = numbers(m[1]);
    first ??= pos;
    if (!group) {
      uncertain = true;
      continue;
    }
    for (const n of group) if (!mentions.has(n)) mentions.set(n, pos);
  }
  const authorYear = /\b(?:19|20)\d{2}[a-z]?\)/i.test(narrative);
  if (heading || sourceCount || authorYear || first)
    result.push(
      note(
        "Bibliography heading",
        heading
          ? "Found on line " +
              locate(heading.index, 0).line +
              " · " +
              sourceCount +
              " linked sources"
          : "No bibliography heading detected. Check the citation style and any separate reference list.",
        heading ? locate(heading.index, heading[0].length) : first,
        heading ? "pass" : sourceCount ? "issue" : "manual",
      ),
    );
  if (limited) {
    result.push(
      note(
        "Reference review limit",
        "Review the full list manually. Only a bounded set of citations could be read.",
        first,
      ),
    );
    return result;
  }
  const sample = (set) =>
    [...set]
      .slice(0, 6)
      .map((x) => "[" + x + "]")
      .join(", ") + (set.size > 6 ? " and " + (set.size - 6) + " more" : "");
  if (uncertain)
    result.push(
      note(
        "Unclear reference labels",
        "Review empty entries, zero identifiers and ambiguous or long ranges in the original.",
        first,
      ),
    );
  if (duplicates.size)
    result.push(
      note(
        "Repeated bibliography number",
        sample(duplicates) + " · Give each entry a distinct number.",
        index.get(duplicates.values().next().value),
        "issue",
      ),
    );
  if (!index.size) {
    if (mentions.size)
      result.push(
        note(
          "Numeric references",
          sample(mentions) +
            " · No numbered list to compare. Confirm whether these are citations or notes.",
          first,
        ),
      );
    return result;
  }
  const missing = new Set([...mentions.keys()].filter((n) => !index.has(n)));
  const unused = new Set([...index.keys()].filter((n) => !mentions.has(n)));
  if (missing.size)
    result.push(
      note(
        "Numeric references",
        sample(missing) +
          " absent from the numbered list. Check the source number, notes and list format.",
        mentions.get(missing.values().next().value),
        uncertain ? "manual" : "issue",
      ),
    );
  else if (mentions.size)
    result.push(
      note(
        "Numeric references",
        mentions.size +
          " distinct numbers found in the list. Verify source identity separately.",
        first,
        duplicates.size || uncertain ? "manual" : "pass",
      ),
    );
  if (unused.size)
    result.push(
      note(
        "Reference without a numeric citation",
        sample(unused) +
          " · Check for another citation style or a missing in-text reference.",
        index.get(unused.values().next().value),
      ),
    );
  return result;
}

// Matching a phrase points to a passage. It never awards marks.
export function rubricEvidence(text, criteria, locate = lineLocator(text)) {
  const body = text.split(bibliography, 1)[0];
  const results = [];
  for (const criterion of criteria.slice(0, 60)) {
    const label = String(criterion.label || "")
      .trim()
      .slice(0, 180);
    if (!label) continue;
    let position, matched;
    for (const term of new Set([criterion.concept, label])) {
      const phrase = String(term || "")
        .trim()
        .slice(0, 180);
      if (!phrase) continue;
      const pattern = phrase
        .replace(/[.*+?^{}$()|[\]\\]/g, "\\$&")
        .replace(/\s+/g, "[ \\t]+");
      const re = new RegExp(
        "(?<![\\p{L}\\p{N}])" + pattern + "(?![\\p{L}\\p{N}])",
        "giu",
      );
      let seen = 0;
      for (const m of body.matchAll(re)) {
        if (++seen > 25) break;
        const line = body
          .slice(
            body.lastIndexOf("\n", m.index - 1) + 1,
            body.indexOf("\n", m.index) < 0
              ? body.length
              : body.indexOf("\n", m.index),
          )
          .trim();
        if (!line.startsWith("#") && line.length > m[0].length) {
          position = locate(m.index, m[0].length);
          matched = m[0];
          break;
        }
      }
      if (position) break;
    }
    results.push(
      note(
        "Rubric · " + label,
        position
          ? "Found “" +
              matched +
              "” on line " +
              position.line +
              ". Compare the passage with the performance levels."
          : "No matching phrase in the body. Review paraphrases, calculations and figures before judging.",
        position,
      ),
    );
  }
  return results;
}
