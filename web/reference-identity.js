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

// Patch only the fields on the editing form. CSL records may carry additional
// authors, affiliations, an edition, a full publication date and custom data.
export function reviseReference(refs, index, fields) {
  const original = refs[index];
  if (!original || !fields.title.trim()) throw Error("A title is required.");
  const updated = { ...original, title: fields.title.trim() };
  const raw = fields.doi.trim();
  const doi = canonicalDoi(raw);
  if (raw && !doi) throw Error("Check the DOI syntax or leave it blank.");
  if (doi && refs.some((r, i) => i !== index && canonicalDoi(r.DOI) === doi))
    throw Error("That DOI already belongs to another record in this list.");
  if (doi) updated.DOI = doi;
  else delete updated.DOI;
  if (fields.journal.trim()) updated["container-title"] = fields.journal.trim();
  else delete updated["container-title"];
  const author = original.author?.[0] || {};
  const family = fields.family.trim(), given = fields.given.trim();
  if (!family && (given || original.author?.length))
    throw Error("Enter a family name or organization for the first author.");
  if (family) {
    updated.author = [
      author.literal ? { ...author, literal: family } : { ...author, family, given },
      ...(original.author || []).slice(1),
    ];
  }
  const dates = original.issued?.["date-parts"] || [];
  if (fields.year || dates[0]?.[0]) {
    if (!/^\d{1,4}$/.test(fields.year) || +fields.year < 1)
      throw Error("Enter a year from 1 to 9999.");
    if (String(dates[0]?.[0]) !== fields.year) {
      updated.issued = { ...original.issued, "date-parts":
        [[Number(fields.year), ...(dates[0] || []).slice(1)], ...dates.slice(1)] };
      delete updated.issued.literal;
      delete updated.issued.raw;
    }
  }
  return updated;
}

export function matchesReference(ref, query) {
  const haystack = norm([ref.title, ref.DOI, ref["container-title"],
    ref.issued?.["date-parts"]?.[0]?.[0],
    ...(ref.author || []).flatMap(a => [a.family, a.given, a.literal])].join(" "));
  return norm(query).split(" ").every(word => haystack.includes(word));
}
