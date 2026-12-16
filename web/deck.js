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
  const { pages, ...merged } = mergeMetadata(
    keyed(base),
    keyed(local),
    keyed(remote),
  );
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
