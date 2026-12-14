import { $, toast } from "./ui.js";
// Preview the same A4 or Letter sheets sent to the browser's print engine.
export async function paginate(layout) {
  const host = $("#print");
  host.replaceChildren();
  document.body.classList.add("previewing");
  const controls = document.createElement("div");
  controls.className = "bar noprint previewBar";
  controls.innerHTML =
    '<button id="returnToText">Back to editor</button><strong id="pageTotal"></strong><button class="primary" id="printPages">Print / save PDF</button>';
  const paper = layout.paper === "Letter" ? "Letter" : "A4",
    style = document.createElement("style");
  style.textContent = "@page { size: " + paper + "; margin:0 }";
  host.append(controls, style);
  const header = layout.header || "",
    footer =
      (layout.footer || "") +
      (/[\{]page\}/.test((layout.header || "") + (layout.footer || ""))
        ? ""
        : (layout.footer ? "   ·   " : "") + "{page}");
  let section = 1;
  const fields = (str, num, total, part) =>
    str
      .replaceAll("{page}", num)
      .replaceAll("{pages}", total)
      .replaceAll("{section}", part);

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
    sheet = document.createElement("section");
    sheet.className = "printPage";
    sheet.dataset.section = section;
    if (paper === "Letter") sheet.classList.add("usLetter");
    sheet.style.padding = Number(layout.margin) + "mm";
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
    sheet.firstChild.textContent = fields(header, pages, "888", section);
    sheet.lastChild.textContent = fields(footer, pages, "888", section);
    host.append(sheet);
  };
  const overflow = () => sheet.scrollHeight > sheet.clientHeight + 1;
  function append(block) {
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
    const refs = [...block.querySelectorAll('[data-academic="footnote"]')].map(
      (x) => {
        let li = document.createElement("li");
        li.value = Number(x.textContent);
        li.textContent = x.dataset.note;
        notes.append(li);
        return li;
      },
    );
    if (!overflow()) return;
    // Keep all inline marks and links by splitting ranges, never flattening HTML.
    if (
      !refs.length &&
      block.tagName === "P" &&
      block.textContent.length > 100 &&
      !block.querySelector("[data-academic],img,br,[data-latex],code")
    ) {
      const original = block.cloneNode(true),
        walker = document.createTreeWalker(original, NodeFilter.SHOW_TEXT);
      let node,
        words = [];
      while ((node = walker.nextNode())) {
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
        block.replaceChildren(split(mid, true));
        if (overflow()) hi = mid;
        else lo = mid;
      }
      if (lo >= 2) {
        block.replaceChildren(split(lo, true));
        const rest = block.cloneNode(false);
        rest.append(split(lo, false));
        newPage();
        append(rest);
        return;
      }
      block.replaceChildren(...original.childNodes);
    }
    if (count) {
      block.remove();
      refs.forEach((x) => x.remove());
      const prior = flow.lastElementChild,
        keep = prior && /^H[1-6]$/.test(prior.tagName) && count > 1;
      newPage();
      if (keep) flow.append(prior);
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
      .querySelectorAll(".peerCaret,.ProseMirror-widget")
      .forEach((x) => x.remove());
    let table = block.matches("table") ? block : block.querySelector("table");
    if (
      !table ||
      table.rows.length < 2 ||
      table.querySelector('[rowspan]:not([rowspan="1"])')
    ) {
      append(block);
      continue;
    }
    let rows = [...table.rows],
      head = rows.shift(),
      part;
    for (let row of rows) {
      if (!part) {
        part = document.createElement("table");
        part.append(head.cloneNode(true), row);
        append(part);
        continue;
      }
      part.append(row);
      if (overflow()) {
        newPage();
        part = document.createElement("table");
        part.append(head.cloneNode(true), row);
        append(part);
      }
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
      const line = document.createElement("p");
      line.textContent = "[" + (i + 1) + "] " + node.dataset.note;
      append(line);
    });
  }
  host.querySelectorAll(".printPage").forEach((p, i) => {
    p.firstChild.textContent = fields(header, i + 1, pages, p.dataset.section);
    p.lastChild.textContent = fields(footer, i + 1, pages, p.dataset.section);
  });
  $("#pageTotal").textContent =
    pages +
    " " +
    paper +
    " page" +
    (pages === 1 ? "" : "s") +
    (large ? " · Oversize content, check print layout" : "");
  host.scrollTo(0, 0);
}
