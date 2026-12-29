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
  result.push(
    ...authorDates(
      narrative,
      records,
      heading ? heading.index + heading[0].length : 0,
      locate,
    ),
  );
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

// Compare explicit author/year keys, never infer the identity or quality of a paper.
// Bound both the amount examined and the number of individual findings.
function authorDates(narrative, records, recordStart, locate) {
  const refs = new Map(),
    cited = new Map(),
    out = [];
  const key = (name, year) =>
    name.normalize("NFC").replaceAll("’", "'").toLowerCase() +
    " " +
    year.toLowerCase();
  const name = String.raw`[\p{Lu}\p{Lt}][\p{L}\p{M}’'-]{1,49}`;
  const year = String.raw`((?:18|19|20)\d{2}[a-z]?)`;
  const authors =
    `(` + name + `)(?:[ \\t]+et al\\.|[ \\t]+(?:&|and)[ \\t]+` + name + `)?`;
  const citation = new RegExp(
    "^" +
      authors +
      "[,][ \\t]*" +
      year +
      "(?:,[ \\t]*(?:pp?\\.|ch\\.)[ \\t]*[0-9–-]+)?$",
    "u",
  );
  const preceding = new RegExp("(?<![\\p{L}’'-])" + authors + "[ \\t]+$", "u");
  const standalone = new RegExp("^" + year + "$");
  const entry = new RegExp(
    "^[ \\t]*(?:\\[\\d{1,4}\\][ \\t]*)?(" +
      name +
      "),[ \\t]+[^()\\r\\n]{1,200}\\(" +
      year +
      "(?:,[^()\\r\\n]{1,32})?\\)",
    "gmu",
  );
  let limited = false;
  for (const m of records.matchAll(entry)) {
    if (refs.size >= 500) {
      limited = true;
      break;
    }
    const id = key(m[1], m[2]);
    if (refs.has(id)) refs.get(id).duplicate = true;
    else
      refs.set(id, {
        label: m[1] + " " + m[2],
        position: locate(recordStart + m.index, m[0].length),
      });
  }
  let seen = 0;
  for (const g of narrative.matchAll(/\(([^()\r\n]{4,360})\)/gu)) {
    if (++seen > 5000 || cited.size >= 500) {
      limited = true;
      break;
    }
    if (!/\d{4}/.test(g[1])) continue;
    let offset = g.index + 1;
    for (const piece of g[1].split(";")) {
      const part = piece.trim();
      const hit = citation.exec(part);
      const yr = standalone.exec(part);
      const before =
        yr &&
        part === g[1] &&
        preceding.exec(narrative.slice(Math.max(0, g.index - 128), g.index));
      if (hit || before) {
        const surname = hit ? hit[1] : before[1],
          date = hit ? hit[2] : yr[1];
        const id = key(surname, date);
        if (!cited.has(id)) {
          const position = hit
            ? locate(offset + piece.indexOf(part), part.length)
            : locate(
                g.index - before[0].length,
                before[0].length + g[0].length,
              );
          cited.set(id, { label: surname + " " + date, position });
        }
      }
      offset += piece.length + 1;
    }
  }
  if (limited)
    return [
      note(
        "Author–date review limit",
        "The text or reference list exceeds the comparison limit. Check the full list manually.",
      ),
    ];
  if (!cited.size) return out;
  for (const [id, { label, position }] of cited) {
    const target = refs.get(id);
    if (!target)
      out.push(
        note(
          "Author–date reference",
          label +
            " · No matching first surname and year in the parsed entries. Check name spelling, suffixes and list format.",
          position,
        ),
      );
    else if (target.duplicate)
      out.push(
        note(
          "Ambiguous author–date reference",
          label +
            " · More than one entry shares this key. Check coauthors and year suffixes.",
          target.position,
        ),
      );
    else
      out.push(
        note(
          "Author–date key",
          label +
            " · One matching key on line " +
            target.position.line +
            ". Verify the work and full author list.",
          position,
          "pass",
        ),
      );
  }
  for (const [id, { label, position }] of refs)
    if (!cited.has(id))
      out.push(
        note(
          "Reference without an author–date match",
          label +
            " · Check for an alternative citation style or an omitted reference in the text.",
          position,
        ),
      );
  if (out.length > 60)
    return [
      ...out.slice(0, 59),
      note(
        "Author–date review limit",
        "More keys remain. Check the rest of the references manually.",
      ),
    ];
  return out;
}

// A number alone can be a list, a prompt, a data value or a citation.
export function questionEvidence(text, total, locate = lineLocator(text)) {
  if (!Number.isInteger(total) || total < 1 || total > 100) return [];
  const labels = Array.from({ length: total }, (_, i) => "Q" + (i + 1));
  return paperEvidence(text, [{ labels, required: total }], locate);
}

// A label is evidence of a response, never of subject accuracy. Keep offsets
// in the original document so jumping to an answer also works after emoji.
export function paperEvidence(text, groups, locate = lineLocator(text)) {
  const wanted = new Set(groups.flatMap((g) => g.labels)),
    found = new Map(),
    checks = [];
  const pattern =
    /^[ \t]*(?:#{1,6}[ \t]+)?(?:(Q(?:uestion)?|A(?:nswer)?)[ \t]*)?([1-9]\d?|100)(?:[.:]?[ \t]*\(([a-z])\))?(?=[.):\s–-]|$)[.):–-]?[ \t]*([^\r\n]*)/gim;
  for (const match of text.split(bibliography, 1)[0].matchAll(pattern)) {
    const base = "Q" + match[2];
    const key =
      match[3] && !wanted.has(base)
        ? base + "(" + match[3].toLowerCase() + ")"
        : base;
    if (!wanted.has(key)) continue;
    const prior = found.get(key);
    const explicit = !!match[1];
    if (!explicit && !match[3] && !/^\s*\d+[.):]\s/.test(match[0])) continue;
    if (prior?.explicit && !explicit) continue;
    if (prior && prior.explicit === explicit) {
      prior.repeated = true;
      continue;
    }
    const answer = match[4].trim();
    const uncertain =
      !explicit ||
      (match[3] && key === base) ||
      !/[\p{L}\p{N}]/u.test(answer) ||
      answer.endsWith("?") ||
      /^(?:TBD|TODO|N\/?A|answer:?|(?:your )?answer here)[.!]?$/i.test(
        answer,
      ) ||
      /^#/.test(match[0].trim()) ||
      (/^q/i.test(match[1]) &&
        /^(?:what|where|how|why|which|describe|compare|explain|evaluate|define|find|solve|show|justify|calculate|derive|discuss|state|prove|write|list|give|identify|draw|analyse|analyze)\b/i.test(
          answer,
        ));
    found.set(key, {
      explicit,
      uncertain,
      position: locate(match.index, match[0].length),
      label: match[0].trim().slice(0, 100),
    });
  }
  for (const { labels, required, options = labels.map((key) => [key]) } of groups) {
    const choice = required < options.length;
    const attempted = options.filter((keys) => keys.some((key) => found.has(key)));
    const complete = attempted.filter((keys) => keys.every((key) => found.has(key)));
    const clear = complete.filter((keys) =>
      keys.every((key) => !found.get(key).uncertain && !found.get(key).repeated),
    );
    if (choice) {
      const status =
        complete.length < required
          ? "issue"
          : clear.length === required && attempted.length === required
            ? "pass"
            : "manual";
      checks.push(
        note(
          "Question choice · any " + required + " of " + options.length,
          clear.length +
            " complete choices with inline text from " +
            options.map((keys) => keys.join(" + ")).join(", ") +
            ". " +
            (complete.length < required
              ? "Check for missing answer labels or incomplete parts."
              : attempted.length > required
                ? "More choices than requested. Check which answers will be marked."
                : "Check the selected answers against the paper."),
          undefined,
          status,
        ),
      );
    }
    for (const key of choice ? attempted.flat() : labels) {
      const name = "Question " + key.slice(1),
        row = found.get(key);
      if (!row) {
        checks.push(
          note(
            name,
            "No response label found for " +
              key +
              " · Check the answer and numbering.",
            undefined,
            choice && complete.length >= required ? "manual" : "issue",
          ),
        );
        continue;
      }
      checks.push(
        note(
          name,
          "Line " +
            row.position.line +
            " · " +
            row.label +
            " · " +
            (row.repeated
              ? "Repeated labels. Review duplicates."
              : row.uncertain
                ? "Check for a copied prompt, placeholder or separate response."
                : "Label and inline response found."),
          row.position,
          row.repeated || row.uncertain ? "manual" : "pass",
        ),
      );
    }
  }
  return checks;
}
