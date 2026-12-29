import { folioNumber, folioLabel } from "./folios.js";
import { noteBody } from "./fields.js";
import { $, toast } from "./ui.js";
// Preview the same portrait or landscape sheets sent to the print engine.
const paperSizes = {
  A4: ["academicA4", "A4", false, false],
  Letter: ["academicLetter", "Letter", true, false],
  "A4 Landscape": ["academicA4Landscape", "A4 landscape", false, true],
  "Letter Landscape": ["academicLetterLandscape", "Letter landscape", true, true],
};
const validPaper = (value) => Object.hasOwn(paperSizes, value) ? value : "A4";
export async function paginate(layout) {
  const host = $("#print");
  host.replaceChildren();
  document.body.classList.add("previewing");
  const controls = document.createElement("div");
  controls.className = "bar noprint previewBar";
  controls.innerHTML =
    '<button id="returnToText">Back to editor</button><strong id="pageTotal"></strong><button class="primary" id="printPages">Print / save PDF</button>';
  const paper = validPaper(layout.paper),
    style = document.createElement("style");
  style.textContent =
    "@page { size: " +
    paperSizes[paper][1] +
    "; margin:0 } " +
    Object.values(paperSizes).map(([name, size]) =>
      "@page " + name + "{size:" + size + ";margin:0}"
    ).join(" ");
  host.append(controls, style);
  const sizes = new Set();
  const region = (index, page, first) => {
    const style = layout.sections?.[Number(index) - 1] || {};
    const prefix = first && style.firstPage === true
      ? "first" : layout.evenPages === true && page % 2 === 0 ? "even" : "";
    const header = String((prefix ? style[prefix + "Header"] : undefined) ?? style.header ?? layout.header ?? "");
    const base = String((prefix ? style[prefix + "Footer"] : undefined) ?? style.footer ?? layout.footer ?? "");
    const size = validPaper(style.paper || paper);
    const padding = ["top", "right", "bottom", "left"]
      .map(
        (k) =>
          Math.min(40, Math.max(10, Number(style[k] ?? layout.margin) || 25)) +
          "mm",
      )
      .join(" ");
    const footer =
      base +
      ((header + base).includes("{page}") || (prefix && Object.hasOwn(style, prefix + "Footer"))
        ? ""
        : (base ? "   ·   " : "") + "{page}");
    return { size, padding, header, footer };
  };
  const pageCounts = new Map();
  let section = 1, folio = 0;
  const fields = (str, num, total, part) =>
    str
      .replaceAll("{page}", folioLabel(num, layout.sections?.[Number(part) - 1]?.pageFormat))
      .replaceAll("{pages}", total)
      .replaceAll("{section}", part)
      .replaceAll("{sectionPages}", pageCounts.get(String(part)) ?? "888")
      .replaceAll("{title}", () => $("#title").value);

  const close = () => {
    document.body.classList.remove("previewing");
    host.replaceChildren();
    document.removeEventListener("keydown", escape);
    $("#previewPages").focus();
  };
  const escape = (e) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", escape);
  $("#returnToText").onclick = close;
  $("#returnToText").focus();
  $("#printPages").onclick = () => window.print();
  await document.fonts.ready;
  await Promise.all(
    [...document.querySelectorAll(".tiptap img")].map((img) =>
      img.decode().catch(() => {}),
    ),
  );
  if (!host.contains(controls)) return;
  let sheet,
    flow,
    notes,
    pages = 0,
    large = false;
  const newPage = () => {
    const first = !sheet || Number(sheet.dataset.section) !== section;
    sheet = document.createElement("section");
    sheet.className = "printPage";
    sheet.dataset.section = section;
    sheet.dataset.firstPage = first ? "true" : "false";
    folio = folioNumber(folio, first, layout.sections?.[section - 1]);
    sheet.dataset.folio = folio;
    const { size, padding, header, footer } = region(section, folio, first);
    sizes.add(size);
    const [name, , letter, landscape] = paperSizes[size];
    if (letter) sheet.classList.add("usLetter");
    if (landscape) sheet.classList.add("landscape");
    sheet.style.page = name;
    sheet.style.padding = padding;
    sheet.innerHTML =
      '<div class="running"></div><div class="reading"></div><ol class="pageNotes"></ol><div class="folio"></div>';
    flow = sheet.children[1];
    notes = sheet.children[2];
    Object.assign(flow.style, {
      fontFamily: layout.font + ", serif",
      fontSize: Number(layout.size) + "pt",
      lineHeight: Number(layout.spacing),
    });
    pages++;
    sheet.firstChild.textContent = fields(header, folio, "888", section);
    sheet.lastChild.textContent = fields(footer, folio, "888", section);
    host.append(sheet);
  };
  const overflow = () => sheet.scrollHeight > sheet.clientHeight + 1;
  // A split can move a note to the next page. Account for the space used
  // by its text at every candidate cut, keeping each note with its marker.
  function addNotes(block) {
    const created = [];
    for (const marker of block.querySelectorAll('[data-academic="footnote"]')) {
      const li = document.createElement("li");
      li.value = Number(marker.textContent);
      li.innerHTML = noteBody(marker.dataset.note);
      notes.append(li);
      created.push(li);
    }
    return created;
  }
  function append(block) {
    if (sheet.classList.contains("oversize") && block.tagName !== "HR")
      newPage();
    if (block.tagName === "HR") {
      newPage();
      return;
    }
    const marker = block.querySelector('[data-academic="section"]');
    if (marker && block.tagName === "P") {
      const before = document.createRange(),
        after = document.createRange();
      before.selectNodeContents(block);
      before.setEndBefore(marker);
      after.selectNodeContents(block);
      after.setStartAfter(marker);
      const prefix = block.cloneNode(false),
        suffix = block.cloneNode(false);
      prefix.append(before.cloneContents());
      suffix.append(after.cloneContents());
      if (prefix.textContent || prefix.querySelector("img")) append(prefix);
      section++;
      newPage();
      if (suffix.textContent || suffix.querySelector("img")) append(suffix);
      return;
    }
    let count = flow.children.length;
    flow.append(block);
    let refs = addNotes(block);
    const replace = (content) => {
      refs.forEach((el) => el.remove());
      block.replaceChildren(content);
      refs = addNotes(block);
    };
    if (!overflow()) return;
    // Split text at word boundaries only, never inside a field or math atom.
    if (block.tagName === "P" && block.textContent.length > 100) {
      const original = block.cloneNode(true),
        walker = document.createTreeWalker(original, NodeFilter.SHOW_TEXT);
      let node,
        words = [];
      while ((node = walker.nextNode())) {
        if (
          node.parentElement.closest("[data-academic],[data-latex],.katex,code")
        )
          continue;
        for (const space of node.data.matchAll(/\s+/gu))
          words.push([node, space.index + space[0].length]);
      }
      const split = (index, left) => {
        let r = document.createRange();
        r.selectNodeContents(original);
        const [node, offset] = words[index];
        if (left) r.setEnd(node, offset);
        else r.setStart(node, offset);
        return r.cloneContents();
      };
      let lo = -1,
        hi = words.length - 1;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        replace(split(mid, true));
        if (overflow()) hi = mid;
        else lo = mid;
      }
      if (lo >= 2) {
        replace(split(lo, true));
        const rest = block.cloneNode(false);
        rest.append(split(lo, false));
        newPage();
        append(rest);
        return;
      }
      const fragment = document.createDocumentFragment();
      fragment.append(...original.childNodes);
      replace(fragment);
    }
    if (count) {
      block.remove();
      refs.forEach((x) => x.remove());
      const prior = flow.lastElementChild,
        keep = prior && /^H[1-6]$/.test(prior.tagName) && count > 1;
      if (keep) {
        prior.remove();
        notes.replaceChildren();
        addNotes(flow);
      }
      newPage();
      if (keep) {
        flow.append(prior);
        addNotes(prior);
      }
      append(block);
      return;
    }
    // Preserve content even if an indivisible block exceeds a sheet.
    if (overflow()) {
      large = true;
      sheet.classList.add("oversize");
    }
  }
  newPage();
  for (const node of $(".tiptap").children) {
    let block = node.cloneNode(true);
    block
      .querySelectorAll(".peerCaret,.ProseMirror-widget,.ProseMirror-separator")
      .forEach((x) => x.remove());
    const table = block.matches("table")
      ? block
      : block.querySelector(":scope > table");
    if (!table || table.rows.length < 2 || table.querySelector("table")) {
      append(block);
      continue;
    }

    // Never cut a vertically merged cell. Compute the transitive group
    // when another span starts inside one already in progress.
    const rows = [...table.rows];
    const header =
      rows[0].querySelector("th") &&
      [...rows[0].cells].every((cell) => cell.rowSpan === 1)
        ? rows.shift()
        : null;
    let part;
    for (let i = 0; i < rows.length;) {
      const group = [];
      let end = i + 1;
      while (i < Math.min(rows.length, end)) {
        const row = rows[i];
        for (const cell of row.cells) end = Math.max(end, i + cell.rowSpan);
        group.push(row);
        i++;
      }
      if (part && !sheet.classList.contains("oversize")) {
        part.append(...group);
        const added = group.flatMap(addNotes);
        if (!overflow()) continue;
        added.forEach((li) => li.remove());
        newPage();
      }
      part = document.createElement("table");
      if (header) part.append(header.cloneNode(true));
      part.append(...group);
      append(part);
    }
  }
  const endNotes = [
    ...document.querySelectorAll(".tiptap [data-academic=endnote]"),
  ];
  if (endNotes.length) {
    const title = document.createElement("h2");
    title.textContent = "Endnotes";
    append(title);
    endNotes.forEach((node, i) => {
      const line = document.createElement(
        node.dataset.note?.includes("\n") ? "div" : "p",
      );
      line.innerHTML = "[" + (i + 1) + "] " + noteBody(node.dataset.note);
      append(line);
    });
  }
  for (const p of host.querySelectorAll(".printPage")) {
    const key = p.dataset.section;
    pageCounts.set(key, 1 + (pageCounts.get(key) || 0));
  }
  host.querySelectorAll(".printPage").forEach((p) => {
    const number = Number(p.dataset.folio);
    const { header, footer } = region(p.dataset.section, number, p.dataset.firstPage === "true");
    p.firstChild.textContent = fields(header, number, pages, p.dataset.section);
    p.lastChild.textContent = fields(footer, number, pages, p.dataset.section);
  });
  $("#pageTotal").textContent =
    pages +
    " " +
    Array.from(sizes).join(" / ") +
    " page" +
    (pages === 1 ? "" : "s") +
    (large ? " · Oversize content, check print layout" : "");
  host.scrollTo(0, 0);
}
