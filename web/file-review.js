// A saved draft may carry information from a previous import. Only a freshly
// parsed original in the checker supplies physical file and page evidence.
const formats = {
  docx: "Word document package",
  pdf: "PDF document",
  txt: "UTF-8 text",
  md: "UTF-8 Markdown source",
  html: "UTF-8 HTML source",
};

export function pageBounds({ minPages, pages }) {
  const read = (value) => {
    if (value == null || value === "") return null;
    if (
      !["string", "number"].includes(typeof value) ||
      !/^[1-9]\d{0,2}$/.test(String(value))
    )
      throw Error("Use a whole page count between 1 and 999.");
    return Number(value);
  };
  const low = read(minPages),
    high = read(pages);
  if (low && high && low > high)
    throw Error("Minimum PDF pages cannot exceed maximum PDF pages.");
  return { low, high };
}

export function fileChecks(rules, original) {
  const checks = [];
  function add(requirement, pass, evidence) {
    checks.push({
      requirement,
      status: pass == null ? "manual" : pass ? "pass" : "issue",
      evidence,
    });
  }
  const kind = original?.format;
  const required = rules.format;
  if (required && required !== "Any") {
    const parsed = Object.hasOwn(formats, kind);
    const text = ["md", "txt", "html"].includes(kind);
    const known = Object.hasOwn(formats, required);
    const ok = known && parsed ? required === kind : null;
    add(
      "File format",
      ok,
      (parsed
        ? "." +
          kind +
          " · " +
          formats[kind] +
          " parsed." +
          (text
            ? " Text formats share an encoding. Check the markup yourself."
            : "")
        : "Import the original file to check its format.") +
        (known
          ? " Required file ." + required + "."
          : " Check the brief for the requested file type."),
    );
  }
  const { low, high } = pageBounds(rules);
  if (low || high) {
    const count = original?.pages;
    const present =
      kind === "pdf" && Number.isInteger(count) && count > 0 && count <= 100;
    const label =
      low && high
        ? low === high
          ? "Exactly " + low
          : "Between " + low + " and " + high
        : low
          ? "Minimum " + low
          : "Maximum " + high;
    const pass = present
      ? (!low || count >= low) && (!high || count <= high)
      : null;
    const gap = count < low ? low - count : count - high;
    add(
      label +
        ((low || high) === 1 && (!high || high === 1) ? " page" : " pages"),
      pass,
      present
        ? count +
            (count === 1 ? " PDF page" : " PDF pages") +
            " including covers and appendices." +
            (pass
              ? ""
              : " " +
                gap +
                (gap === 1 ? " page " : " pages ") +
                (count < low ? "below the minimum." : "over the maximum."))
        : "Import the final PDF (up to 100 pages) to verify the physical page count.",
    );
  }
  return checks;
}

export function pageProposals(s, line, add) {
  if (
    !/\bpages?\b/i.test(s) ||
    /\b(?:or|except|excluding|exclude|plus|additional|references|bibliography|cover|title page|per|each|appendix|about|around|approximately)\b/i.test(
      s,
    )
  )
    return;
  const range =
    s.match(
      /(?<![\d.,−-])\b([1-9]\d{0,2})\s*(?:-|–|—|to)\s*([1-9]\d{0,2})\s*pages?\b/i,
    ) ||
    s.match(/\bbetween\s+([1-9]\d{0,2})\s+and\s+([1-9]\d{0,2})\s*pages?\b/i);
  if (range) {
    if (+range[1] <= +range[2]) {
      add("minPages", +range[1], line);
      add("pages", +range[2], line);
    }
    return;
  }
  for (const m of s.matchAll(
    /\b(no more than|maximum(?: of)?|up to|at most|(?:page )?limit of|minimum(?: of)?|at least|no fewer than|exactly)\s*:?\s*([1-9]\d{0,2})\s*pages?\b/gi,
  )) {
    if (/^(minimum|at least|no fewer than|exactly)/i.test(m[1]))
      add("minPages", +m[2], line);
    if (!/^(minimum|at least|no fewer than)/i.test(m[1]))
      add("pages", +m[2], line);
  }
}
