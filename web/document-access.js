// These are checks of the supplied markup, never an accessibility certificate.
const normalize = (value) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

export function descriptionHint(alt) {
  const text = normalize(alt || "");
  if (!text) return "Missing description";
  if (
    /^(image|img|photo|picture|chart|figure|diagram|graph)(?:[\s_-]*\d+)?[.:]?$/.test(
      text,
    ) ||
    /^[^\s]+\.(png|gif|jpe?g|webp|svg)$/i.test(text)
  )
    return "Generic label or filename";
  return "";
}

export function accessChecks(doc, add) {
  const names = new Map(),
    unlabeled = [],
    vague = [],
    same = new Set();
  for (const [i, link] of [...doc.querySelectorAll("a[href]")].entries()) {
    const label = normalize(
      link.textContent +
        " " +
        [...link.querySelectorAll("img")].map((x) => x.alt).join(" "),
    );
    const href = link.getAttribute("href").trim();
    if (!label) unlabeled.push(i + 1);
    else {
      if (
        /^(click( here)?|here|more|learn more|read more|link|details|download)[.!]?$/.test(
          label,
        )
      )
        vague.push(i + 1);
      if (names.has(label) && names.get(label) !== href)
        same.add(label.slice(0, 70));
      names.set(label, href);
    }
  }
  const list = (rows) =>
    rows.slice(0, 10).join(", ") + (rows.length > 10 ? " …" : "");
  if (unlabeled.length)
    add(
      "Link text",
      false,
      "No text or image description for link " + list(unlabeled),
      "Name the destination in the link text.",
    );
  if (vague.length)
    add(
      "Link purpose",
      null,
      "Generic wording on link " + list(vague),
      "Explain the destination so the link makes sense when read alone.",
    );
  if (same.size)
    add(
      "Repeated link text",
      null,
      "Different destinations use the same label: " + list([...same]),
      "Distinguish the destinations if they serve different purposes.",
    );
  const generic = [],
    repeated = [],
    descriptions = new Map();
  for (const [i, img] of [...doc.images].entries()) {
    const alt = normalize(img.alt);
    if (!alt) continue;
    if (descriptionHint(alt)) generic.push(i + 1);
    if (
      descriptions.has(alt) &&
      descriptions.get(alt) !== img.getAttribute("src")
    )
      repeated.push(i + 1);
    descriptions.set(alt, img.getAttribute("src"));
  }
  if (generic.length)
    add(
      "Image description quality",
      null,
      "Generic label or filename on image " + list(generic),
      "Use Insert → Image descriptions to describe the main result.",
    );
  if (repeated.length)
    add(
      "Repeated image description",
      null,
      "Different images share descriptions at " + list(repeated),
      "Check each description against its own figure.",
    );
  const empty = [...doc.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(
    (h) => !h.textContent.trim(),
  );
  if (empty.length)
    add(
      "Empty headings",
      false,
      empty.length + " headings have no text",
      "Add a descriptive heading or remove the unused heading.",
    );
}
