import { paperProposal } from "./question-paper.js";
import { pageProposals } from "./file-review.js";
import { deadlineProposals } from "./deadline.js";
import { sectionBriefs, sectionScope } from "./section-review.js";

// Deliberately conservative. Never silently convert ambiguous prose into a grade.
function candidates(input) {
  const values = [],
    add = (key, value, source) => {
      if (value !== undefined && values.length < 5000)
        values.push({ key, value, source: source.slice(0, 320) });
    };
  const paper = paperProposal(input);
  if (paper) add(paper.key, paper.value, paper.source);
  structured(input, add, !!paper);
  for (const line of input.slice(0, 50000).split(lines).slice(0, 600)) {
    if (
      /\b(optional|examples?|recommended|need not|not required|do not|may|can use|no need)\b/i.test(
        line,
      )
    )
      continue;
    if (
      /\b(choose|optional|either|illustration|for instance|suggested|excluding|not to exceed .+ or|instead of)\b/i.test(
        line,
      )
    )
      continue;
    let s = line
      .replace(/(?<=\d),(?=\d{3}\b)/g, "")
      .replace(
        /\b(?:must|shall|should)\s+not\s+exceed\b|\bnot\s+to\s+exceed\b|\bnot\s+more\s+than\b/gi,
        "no more than",
      )
      .replace(
        /\b(?:must|shall|should)\s+not\s+be\s+(?:less|fewer)\s+than\b/gi,
        "at least",
      );
    // The checker has document-wide word and formatting bounds only.
    // Do not turn a bound for an abstract or an individual answer into a global rule.
    const scoped =
      sectionScope(s) ||
      /\b(?:abstract|summary|appendix|appendices|each (?:answer|question|section|chapter|paragraph)|per (?:answer|question|section|chapter|paragraph))\b/i.test(
        s,
      );
    if (
      scoped &&
      /\b(?:words?|pages?|pt|points?|font|spacing|margins?)\b/i.test(s)
    )
      continue;
    if (
      /\b(?:not|never|without|avoid|prohibited|forbidden|exclude|excluding)\b/i.test(
        s,
      )
    )
      continue;
    const tolerance = s.match(
      /\b(\d{2,6})\s*(?:words?\s*)?\(?\s*(?:±|\+\s*\/\s*-)\s*(\d{1,2})\s*%\s*\)?/i,
    );
    if (tolerance && /\bwords?\b/i.test(s) && +tolerance[2] <= 50) {
      add(
        "min",
        Math.ceil((+tolerance[1] * (100 - Number(tolerance[2]))) / 100),
        line,
      );
      add(
        "max",
        Math.floor((+tolerance[1] * (100 + Number(tolerance[2]))) / 100),
        line,
      );
      continue;
    }
    const range = s.match(
      /\b(\d{1,6})\s*(?:-|–|—|to|and)\s*(\d{1,6})\s*words?\b/i,
    );
    if (range && +range[1] <= +range[2]) {
      add("min", +range[1], line);
      add("max", +range[2], line);
    }
    if (!range) {
      for (const [key, prefix] of [
        ["min", "minimum(?: of)?|at least|no fewer than"],
        ["max", "maximum(?: of)?|at most|up to|no more than|word limit"],
      ]) {
        const x = s.match(
          new RegExp(
            "\\b(?:" + prefix + ")\\s*:?\\s*(\\d{1,6})\\s*words?\\b",
            "i",
          ),
        );
        if (x) add(key, +x[1], line);
      }
    }
    const format = s.match(
      /\b(?:submit|save|upload|file format|format required)\b.{0,36}?\b(pdf|docx|txt|md)\b/i,
    );
    if (format && !/\b(or|either|and)\b/i.test(s))
      add("format", format[1].toLowerCase(), line);
    pageProposals(s, line, add);
    if (
      !/\b(?:or|either|except|binding|gutter|inner|outer|different|mirror|minimum|maximum|at least|up to|between)\b/i.test(
        s,
      )
    ) {
      const marginPattern =
        /\b(?:(left|right|top|bottom|all)\s+)?(margins?)\s*(?:of|:|=)?\s*(\d{1,3}(?:\.\d{1,3})?)\s*(cm|mm|inch(?:es)?)\b|\b(\d{1,3}(?:\.\d{1,3})?)\s*(cm|mm|inch(?:es)?)\s+(?:(left|right|top|bottom|all)\s+)?(margins?)\b/gi;
      const matches = [...s.matchAll(marginPattern)];
      // A partially understood compound instruction must not become a
      // universal margin, e.g. "left and right margins 2 cm, top 3 cm".
      if (
        matches.length ===
          (s.match(/\b(?:left|right|top|bottom)\b/gi) || []).length ||
        !/\b(?:left|right|top|bottom)\b/i.test(s)
      ) {
        for (const m of matches) {
          const side = (m[1] || m[7] || "").toLowerCase();
          const mm =
            Number(m[3] || m[5]) *
            ({ cm: 10, mm: 1 }[(m[4] || m[6]).toLowerCase()] || 25.4);
          if (mm > 100) continue;
          const key =
            side && !["all", "left"].includes(side)
              ? side + "Margin"
              : "margin";
          const count = values.length;
          add(key, +mm.toFixed(2), line);
          if (
            values.length > count &&
            (side === "all" || (!side && /s$/i.test(m[2] || m[8])))
          )
            values.at(-1).allSides = true;
        }
      }
    }
    if (
      !/\b(or|either|except|not|without|excluding|titles?|captions?|headings?|footnotes?)\b/i.test(
        s,
      )
    ) {
      const font = s.match(
        /\b(Times New Roman|Arial|Georgia|Calibri|Cambria|Garamond)\b/i,
      );
      if (font) add("font", font[1], line);
      const size = s.match(/\b(\d{1,2}(?:\.5)?)\s*(?:pt|point[s]?)\b/i);
      if (
        size &&
        +size[1] >= 6 &&
        !/\b(marks?|scores?|worth|credit|rubric|graded)\b/i.test(s) &&
        (font || /\bfont\b|\bpt\b|\dpt\b/i.test(s))
      )
        add("size", +size[1], line);
      const spacing = s.match(
        /\b(single|double|1(?:\.\d{1,2})?|2(?:\.0)?)\s*[- ]?(?:line\s+)?spac(?:ing|ed)\b/i,
      );
      if (spacing)
        add(
          "spacing",
          { single: 1, double: 2 }[spacing[1].toLowerCase()] ??
            Number(spacing[1]),
          line,
        );
    }
    const sections = s.match(
      /(?:required\s+)?(?:sections?|headings?)\s*:\s*(.+)/i,
    );
    if (sections)
      add(
        "headings",
        sections[1]
          .replace(/\.$/, "")
          .split(/\s*,\s*|\s+and\s+/)
          .filter(Boolean)
          .join("\n"),
        line,
      );
    for (const m of s.matchAll(
      /\b(\d{1,2})\s+(questions?|tables?|figures?)\b/gi,
    )) {
      if (
        /\b(at most|maximum|up to|fewer than|choose|any|or|no more than)\b/i.test(
          s,
        )
      )
        continue;
      add(m[2].toLowerCase().replace(/s?$/, "s"), +m[1], line);
    }
  }
  return values;
}

// Table rows from DOCX imports arrive as lines with cell separators.
// Only propose explicit lists. The user must choose each proposal.
function structured(input, add, hasPlan) {
  const rows = input
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const optional =
    /\b(?:optional|any|either|choose|choice of|attempt only|select|example|bonus|extra credit|alternative|or|not required|may omit)\b/i;
  const list = (start, pattern, cap) => {
    const result = [];
    for (const row of rows.slice(start + 1)) {
      if (row.length > 500) return [];
      const match = pattern.exec(row);
      if (!match) break;
      if (result.length === cap || optional.test(row)) return [];
      result.push(match);
    }
    return result;
  };
  for (const [index, row] of rows.entries()) {
    if (
      /^(?:#{1,6}\s*)?(?:required|mandatory)\s+(?:sections|headings)\s*:?$/i.test(
        row,
      )
    ) {
      const lines = list(index, /^(?:[-*•]|\d{1,2}[.)])\s+(.{1,100})$/, 40);
      if (lines.length && new Set(lines.map((x) => x[1])).size === lines.length)
        add(
          "headings",
          lines.map((x) => x[1]).join("\n"),
          [row, ...lines.map((x) => x[0])].join(" / "),
        );
    }
    if (
      /^(?:#{1,6}\s*)?(?:(?:assessment|marking|evaluation)\s+)?(?:rubric|criteria|criterion)(?:\s*[:|–-]?\s*(?:marks?|points?|weights?|out of \d{1,3}|%))?\s*:?$/i.test(
        row,
      )
    ) {
      const lines = list(
        index,
        /^(?:[-*•]\s+|\d{1,2}[.)]\s+)?(.{2,110}?)\s*(?:[|:–—(-]\s*|\s+)(\d{1,3}(?:\.\d{1,2})?)\s*(%|marks?|points?)?\)?$/i,
        61,
      );
      const entries = lines.filter((x) => !/^total\b/i.test(x[1]));
      if (
        entries.length < 2 ||
        entries.length > 60 ||
        entries.some((x) => !(+x[2] > 0) || !/\p{L}/u.test(x[1]))
      )
        continue;
      const labels = entries.map((x) => x[1].trim());
      if (new Set(labels.map((x) => x.toLowerCase())).size !== labels.length)
        continue;
      if (
        entries.some((x) => x[3] === "%") &&
        (!entries.every((x) => x[3] === "%") ||
          Math.abs(entries.reduce((n, x) => n + Number(x[2]), 0) - 100) > 0.001)
      )
        continue;
      add(
        "reviewCriteria",
        labels.join("\n"),
        [row, ...lines.map((x) => x[0])].join(" / "),
      );
    }
  }
  // A partial scan must not turn unsupported subparts into whole questions.
  if (hasPlan || rows.some(s => /^(?:#{1,6}\s*)?(?:(?:Q(?:uestion)?\s*)?\d+\s*[.:]?\s*)?\([a-z]\)/i.test(s))) return;
  const questions = rows
    .map((s) =>
      /^(?:#{1,6}\s*)?Q(?:uestion)?\s*([1-9]\d{0,2})\s*[.):–-]\s*(\S.*)$/i.exec(
        s,
      ),
    )
    .filter(Boolean);
  if (
    questions.length > 1 &&
    questions.length <= 100 &&
    questions.every((q, i) => Number(q[1]) === i + 1) &&
    !optional.test(input) &&
    /\b(?:attempt|answer|complete)\s+all\s+(?:the\s+)?questions\b/i.test(input)
  )
    add("questions", questions.length, questions.map((x) => x[0]).join(" / "));
}

const lines = /[\n;]+|(?<=\.)\s+/;
export function compareBriefs(documents) {
  if (!Array.isArray(documents) || documents.length > 5)
    throw Error("Choose at most five documents.");
  const merged = new Map();
  for (const doc of documents) {
    if (doc.text.length > 50000 || doc.text.split(lines, 601).length > 600)
      return { list: [], conflicts: [], limited: true };
    for (const item of candidates(doc.text)) {
      const id = JSON.stringify([item.key, item.value, !!item.allSides]);
      const label = doc.name ? doc.name + " · " + item.source : item.source;
      if (merged.has(id)) merged.get(id).source += " / " + label;
      else merged.set(id, { ...item, source: label });
    }
  }
  const values = Array.from(merged.values());
  const conflicts = new Set();
  const mixedMargin =
    values.some((x) => x.allSides) &&
    values.filter((x) => /margin$/i.test(x.key)).length > 1;
  const seen = new Set();
  for (const item of values) {
    if (seen.has(item.key) || (mixedMargin && /margin$/i.test(item.key)))
      conflicts.add(item.key);
    seen.add(item.key);
  }
  if (seen.has("questionPlan") && seen.has("questions")) {
    conflicts.add("questions");
    conflicts.add("questionPlan");
  }
  const lows = values.filter((x) => x.key === "min"),
    highs = values.filter((x) => x.key === "max");
  if (lows.some((x) => highs.some((y) => x.value > y.value))) {
    conflicts.add("min");
    conflicts.add("max");
  }
  const floor = values.find(x => x.key === "minPages");
  const ceiling = values.find(x => x.key === "pages");
  if (conflicts.has("minPages") || conflicts.has("pages") || floor?.value > ceiling?.value) {
    if (floor) conflicts.add("minPages");
    if (ceiling) conflicts.add("pages");
  }
  const sections = sectionBriefs(documents);
  const deadline = deadlineProposals(documents);
  if (deadline.proposal) values.push(deadline.proposal);
  if (deadline.conflict) conflicts.add("deadline");
  return {
    list: values.filter((item) => !conflicts.has(item.key)).slice(0, 40),
    deadlineUnclear: !!deadline.unclear,
    sectionList: sections.list,
    sectionConflicts: sections.conflicts,
    conflicts: Array.from(conflicts),
    limited: false,
  };
}
export function proposals(input) {
  return compareBriefs([{ text: input }]).list;
}
