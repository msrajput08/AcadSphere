// DOI equality is a strong identity signal; title/year is only a review hint.
// Keep ambiguous records and their stable IDs rather than silently dropping sources.
const norm = (value) =>
  typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase() : "";

export function canonicalDoi(value) {
  if (typeof value !== "string") return "";
  let doi = value.trim().replace(/^doi:\s*/i, "");
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(doi)) {
    try { doi = decodeURIComponent(new URL(doi).pathname.slice(1)); } catch { return ""; }
  }
  return /^10\.\d{4,9}\/[^\s<>"\u0000-\u001f\u007f]+$/u.test(doi) ? doi.toLowerCase() : "";
}

function titleYear(ref) {
  const title = norm(ref.title);
  const year = ref.issued?.["date-parts"]?.[0]?.[0];
  if (!title || !/^\d{1,4}$/.test(String(year ?? "")) || Number(year) < 1)
    return "";
  return JSON.stringify([title, Number(year)]);
}

export function stageReferences(refs, incoming, newId) {
  if (!Array.isArray(incoming) || incoming.some(r => !r || typeof r.title !== "string" || !r.title.trim()))
    throw Error("Each record needs a title. No references were added.");
  const known = new Set(refs.map(r => canonicalDoi(r.DOI)).filter(Boolean));
  const added = [];
  let skipped = 0;
  for (const entry of incoming) {
    const doi = canonicalDoi(entry.DOI);
    if (doi && known.has(doi)) {
      skipped++;
      continue;
    }
    if (doi) known.add(doi);
    added.push({ ...entry, ...(doi ? { DOI: doi } : {}), id: newId() });
  }
  return { added, skipped };
}

export function duplicateHints(refs) {
  const doiGroups = new Map(), titleGroups = new Map(), hints = new Map();
  const append = (groups, key, index) => {
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  };
  refs.forEach((r, index) => {
    append(doiGroups, canonicalDoi(r.DOI), index);
    append(titleGroups, titleYear(r), index);
    if (r.DOI && !canonicalDoi(r.DOI)) hints.set(index, ["Check DOI syntax"]);
  });
  for (const [groups, text] of [
    [doiGroups, "Same DOI as another record"],
    [titleGroups, "Same title and year as another record — compare authors and edition"],
  ]) {
    for (const indices of groups.values()) {
      if (indices.length < 2) continue;
      for (const index of indices) {
        const labels = hints.get(index) || [];
        labels.push(text);
        hints.set(index, labels);
      }
    }
  }
  return hints;
}
