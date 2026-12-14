import { $, toast } from "./ui.js";
// Preview the same A4 sheets sent to the browser's print engine.
export async function paginate(layout) {
  const host = $("#print");
  host.replaceChildren();
  document.body.classList.add("previewing");
  const controls = document.createElement("div");
  controls.className = "bar noprint previewBar";
  controls.innerHTML =
    '<button id="returnToText">Back to editor</button><strong id="pageTotal"></strong><button class="primary" id="printPages">Print / save PDF</button>';
  host.append(controls);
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
    sheet.firstChild.textContent = layout.header;
    sheet.lastChild.textContent =
      (layout.footer ? layout.footer + "   ·   " : "") + ++pages;
    host.append(sheet);
  };
  const overflow = () => sheet.scrollHeight > sheet.clientHeight + 1;
  function append(block) {
    if (
      block.tagName === "HR" ||
      block.querySelector('[data-academic="section"]')
    ) {
      newPage();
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
    if (
      !refs.length &&
      block.tagName === "P" &&
      block.childNodes.length === 1 &&
      block.firstChild.nodeType === 3 &&
      block.textContent.length > 100
    ) {
      const txt = block.textContent;
      let lo = 0,
        hi = txt.length;
      while (hi - lo > 1) {
        let m = (lo + hi) >> 1;
        block.textContent = txt.slice(0, m);
        if (overflow()) hi = m;
        else lo = m;
      }
      let cut = txt.lastIndexOf(" ", lo - 1);
      if (cut > 25) {
        block.textContent = txt.slice(0, cut);
        const rest = block.cloneNode(false);
        rest.textContent = txt.slice(cut + 1);
        newPage();
        append(rest);
        return;
      }
      block.textContent = txt;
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
  $("#pageTotal").textContent =
    pages +
    " A4 page" +
    (pages === 1 ? "" : "s") +
    (large ? " · Oversize content, check print layout" : "");
  host.scrollTo(0, 0);
}
