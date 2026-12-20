// Count evidence that survives import, and leave an unknown result when
// extraction could have omitted graphics. A label cannot verify diagram content.
const key = (text) =>
  String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const descriptions = /^\s*(Figure|Table)\s+(\d+)[.:]\s*(.*)$/i;
function captionFor(element, kind) {
  const parent = element.parentElement;
  const block =
    parent?.matches("p") &&
    !parent.textContent.trim() &&
    parent.querySelectorAll("img").length === 1
      ? parent
      : element;
  const direct = element.matches("table")
    ? element.caption
    : parent?.matches("figure")
      ? parent.querySelector("figcaption")
      : null;
  if (direct) return direct;
  for (const adjacent of [
    block.nextElementSibling,
    block.previousElementSibling,
  ]) {
    if (!adjacent?.matches("p")) continue;
    const match = adjacent.textContent.match(descriptions);
    if (match && key(match[1]) === kind) return adjacent;
  }
}
export function objectEvidence(doc, body, r, text, locate) {
  const result = [];
  const rich =
    !!body.html &&
    !["pdf", "txt", "md"].includes(body.ext) &&
    !body.ocr?.length;
  const images = Array.from(doc.images);
  const tables = Array.from(doc.querySelectorAll("table"));
  const figures = images.filter((img) =>
    /^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/i.test(
      img.getAttribute("src") || "",
    ),
  );
  const nonempty = tables.filter((table) => table.textContent.trim());
  const add = (requirement, pass, evidence, el) => {
    const row = {
      requirement,
      status: pass == null ? "manual" : pass ? "pass" : "issue",
      evidence,
    };
    const label = el?.textContent.trim();
    if (label) {
      const offset = text.indexOf(label);
      if (offset >= 0 && text.indexOf(label, offset + 1) < 0)
        row.position = locate(offset, label.length);
    }
    result.push(row);
  };
  for (const [prop, items, label] of [
    ["figures", figures, "images"],
    ["tables", nonempty, "nonempty tables"],
  ]) {
    if (+r[prop])
      add(
        "Minimum " + r[prop] + " " + label,
        items.length >= +r[prop] ? true : rich ? false : null,
        items.length +
          " detected of " +
          r[prop] +
          " required. Check the original for omitted objects.",
      );
  }
  if (rich && images.length !== figures.length)
    add(
      "Image data",
      null,
      images.length -
        figures.length +
        " image links lack embedded PNG or JPEG data. Check the original and embed the figures.",
    );
  const captions = new Map(),
    used = new Set();
  for (const [kind, items] of [
    ["figure", figures],
    ["table", nonempty],
  ]) {
    const seen = new Set();
    for (const [i, item] of items.entries()) {
      const caption = captionFor(item, kind);
      const label = caption?.textContent.trim() || "";
      const match = label.match(descriptions);
      const duplicate = caption && used.has(caption);
      if (caption) used.add(caption);
      if (!duplicate) captions.set(item, caption);
      const name = (kind === "figure" ? "Figure " : "Table ") + (i + 1);
      if (r.numberCaptions && rich) {
        const number = match ? +match[2] : null;
        const message = duplicate
          ? "Caption is shared by adjacent objects."
          : !match
            ? "Add a numbered caption beside the object."
            : seen.has(number)
              ? "Duplicate " + kind + " number."
              : number !== i + 1
                ? "Check the numbering sequence."
                : !match[3].trim()
                  ? "Add descriptive caption text."
                  : "";
        add(
          name + " caption",
          !message,
          (message + " " + label.slice(0, 140)).trim(),
          caption,
        );
        if (number != null) seen.add(number);
      }
    }
  }
  if (r.numberCaptions && !rich)
    add(
      "Numbered captions",
      null,
      "Check the original layout. Text alone cannot link captions to objects.",
    );
  const phrases = String(r.diagramLabels || "")
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (phrases.length > 30 || phrases.some((v) => !key(v) || v.length > 120))
    throw Error(
      "Use up to 30 diagram labels with 1–120 characters and at least one letter or number.",
    );
  for (const phrase of phrases) {
    const matches = (value) =>
      (" " + key(value) + " ").includes(" " + key(phrase) + " ");
    const item = figures.find(
      (img) => matches(img.alt) || matches(captions.get(img)?.textContent),
    );
    const caption = captions.get(item);
    add(
      "Diagram label · " + phrase,
      item ? true : rich ? false : null,
      item
        ? "Figure " +
            (figures.indexOf(item) + 1) +
            " · " +
            (matches(item.alt) ? item.alt : caption.textContent).slice(0, 140) +
            ". Verify the diagram itself."
        : "No corresponding embedded image label found. Review the original caption and image description.",
      caption,
    );
  }
  return result;
}
