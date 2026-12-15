// Deliberately conservative. Never silently convert ambiguous prose into a grade.
export function proposals(input) {
  const values = [],
    add = (key, value, source) => {
      if (
        value !== undefined &&
        !values.some((x) => x.key === key && x.value === value)
      )
        values.push({ key, value, source: source.slice(0, 320) });
    };
  for (const line of input
    .slice(0, 50000)
    .split(/[\n;]+|(?<=\.)\s+/)
    .slice(0, 600)) {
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
      .replace(/\b(?:must|shall|should)\s+not\s+exceed\b|\bnot\s+to\s+exceed\b|\bnot\s+more\s+than\b/gi, "no more than")
      .replace(/\b(?:must|shall|should)\s+not\s+be\s+(?:less|fewer)\s+than\b/gi, "at least");
    // The checker has document-wide word and formatting bounds only.
    // Do not turn a bound for an abstract or an individual answer into a global rule.
    const scoped = /\b(?:abstract|summary|appendix|appendices|each (?:answer|question|section|chapter|paragraph)|per (?:answer|question|section|chapter|paragraph))\b/i.test(s);
    if (scoped && /\b(?:words?|pages?|pt|points?|font|spacing|margins?)\b/i.test(s))
      continue;
    if (/\b(?:not|never|without|avoid|prohibited|forbidden|exclude|excluding)\b/i.test(s))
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
    const pages = s.match(
      /(?:no more than|maximum(?: of)?|up to|at most|limit of)\s+(\d{1,3})\s+pages?\b/i,
    );
    if (pages) add("pages", +pages[1], line);
    const margin =
      s.match(
        /(?:(?:left|all)\s+)?margins?\s*(?:of|:|=)?\s*(\d+(?:\.\d+)?)\s*(cm|mm|inch(?:es)?)\b/i,
      ) ||
      s.match(
        /\b(\d+(?:\.\d+)?)\s*(cm|mm|inch(?:es)?)\s+(?:left\s+)?margins?\b/i,
      );
    if (margin && !/\b(right|top|bottom)\b/i.test(s))
      add(
        "margin",
        +(
          +margin[1] * ({ mm: 1, cm: 10 }[margin[2].toLowerCase()] || 25.4)
        ).toFixed(2),
        line,
      );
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
  const keys = new Map();
  for (const item of values) keys.set(item.key, (keys.get(item.key) || 0) + 1);
  const low = values.find((x) => x.key === "min"),
    high = values.find((x) => x.key === "max");
  return values
    .filter(
      (item) =>
        keys.get(item.key) === 1 &&
        !(["min", "max"].includes(item.key) && low?.value > high?.value),
    )
    .slice(0, 40);
}
