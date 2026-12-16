import { mergeMetadata } from "./merge.js";

// Derive stable identities for legacy decks on every peer. Newly created and
// imported slides use random identities, including after a replacement import.
export function identifySlides(slides) {
  if (!Array.isArray(slides) || !slides.length || slides.length > 120)
    throw Error("A presentation needs 1–120 slides.");
  const ids = new Set();
  return slides.map(({ id, html, notes = "", master }, i) => {
    id ??= "legacy-" + i;
    if (
      !/^[a-zA-Z0-9-]{1,64}$/.test(id) ||
      typeof id !== "string" ||
      ids.has(id) ||
      typeof html !== "string" ||
      typeof notes !== "string"
    )
      throw Error("Invalid slide data. Keep the original and review the file.");
    ids.add(id);
    if (master && !["Lecture", "Seminar", "Section"].includes(master))
      throw Error("Unknown slide layout.");
    return { id, html, notes, ...(master ? { master } : {}) };
  });
}

// Keep shared text edits local to unchanged paragraphs or lines. Do not
// splice HTML, attributes, entities or graphemes. Structural edits still go
// through the conservative conflict path when both peers change a field.
function joinEdits(before, ours, theirs, key) {
  if (before === ours || ours === theirs) return theirs;
  if (before === theirs) return ours;
  const row = /^<(p|h[1-6])>[^<>]*<\/\1>$/u;
  function split(value) {
    if (value.length > 200000) throw Error(key);
    if (key === "notes") return value.split("\n");
    const blocks = value.split(/(?<=\>)(?=<(?:p|h[1-6])>)/);
    if (blocks.some((b) => !row.test(b))) throw Error(key);
    return blocks;
  }
  const old = split(before),
    left = split(ours),
    right = split(theirs);
  if (
    old.length !== left.length ||
    old.length !== right.length ||
    old.length > 1000
  )
    throw Error(key);
  // A moved or duplicated line is ambiguous without paragraph IDs.
  if (new Set(old).size !== old.length) throw Error(key);
  const values = new Set(old);
  return old
    .map((original, i) => {
      const a = left[i],
        b = right[i];
      if (
        (a !== original && values.has(a)) ||
        (b !== original && values.has(b))
      )
        throw Error(key);
      if (
        key === "html" &&
        (original.match(row)[1] !== a.match(row)[1] ||
          original.match(row)[1] !== b.match(row)[1])
      )
        throw Error(key);
      if (a === original || a === b) return b;
      if (b === original) return a;
      throw Error(key);
    })
    .join(key === "notes" ? "\n" : "");
}

// Separate order from content so a change of position cannot redirect an edit.
// A single slide's speaker notes and body are independently mergeable fields.
export function mergeDeck(base, local, remote) {
  function keyed({ slides, ...metadata }) {
    return {
      ...metadata,
      pages: Object.fromEntries(
        identifySlides(slides).map((s) => ["slide-" + s.id, s]),
      ),
    };
  }
  const old = keyed(base),
    left = keyed(local),
    right = keyed(remote);
  for (const [id, slide] of Object.entries(old.pages)) {
    const a = left.pages[id],
      b = right.pages[id];
    if (!a || !b) continue;
    for (const key of ["html", "notes"]) {
      a[key] = b[key] = joinEdits(slide[key], a[key], b[key], key);
    }
  }
  const { pages, ...merged } = mergeMetadata(old, left, right);
  const ids = (items) =>
    items.slides.map((s) => s.id).filter((id) => pages["slide-" + id]);
  const previous = ids(base),
    ours = ids(local),
    theirs = ids(remote);
  const prefix = (list) => previous.every((id, i) => list[i] === id);
  let order;
  if (prefix(ours) && prefix(theirs))
    order = [...new Set([...theirs, ...ours])];
  else
    order = mergeMetadata(
      { order: previous },
      { order: ours },
      { order: theirs },
    ).order;
  if (
    !order.length ||
    order.length > 120 ||
    order.length !== Object.keys(pages).length
  )
    throw Error("slide order");
  return { ...merged, slides: order.map((id) => pages["slide-" + id]) };
}
