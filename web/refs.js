import { Cite, plugins } from "@citation-js/core";
import {
  stageReferences,
  duplicateHints,
  reviseReference,
  matchesReference,
} from "./reference-identity.js";
import "@citation-js/plugin-csl";
import "@citation-js/plugin-bibtex";
import "@citation-js/plugin-ris";
import ieee from "./styles/ieee.csl";
import mla from "./styles/modern-language-association.csl";
import chicago from "./styles/chicago-author-date.csl";
import {
  $,
  all,
  app,
  page,
  user,
  api,
  modal,
  dialog,
  form,
  field,
  submit,
  select,
  download,
  on,
  files,
  toast,
  query,
  e,
  transfer,
} from "./ui.js";
for (let [key, style] of Object.entries({ ieee, mla, chicago }))
  plugins.config.get("@csl").styles.add(key, style);
export function sourceLabels(refs, style = "apa") {
  const labels = new Map();
  if (refs.length) {
    const records = new Cite(refs),
      opts = { style, format: "text", lang: "en-US" };
    labels.set("bib", records.format("bibliography", opts).trim());
    for (const ref of refs)
      labels.set(
        ref.id,
        records.format("citation", { ...opts, entry: [ref.id] }),
      );
  }
  return labels;
}
let style = "apa",
  collection;
function draw(refs, insert, initialStyle, notice = "") {
  if (
    initialStyle &&
    ["apa", "ieee", "mla", "chicago", "harvard1", "vancouver"].includes(
      initialStyle,
    )
  )
    style = initialStyle;
  function sync(html, id) {
    if (!insert) return;
    const labels = sourceLabels(refs, style);
    insert(html, id, style, labels);
  }
  let inside = !!insert;
  let markup = `<div class="${inside ? "stack" : "split"}"><section class="stack ${inside ? "" : "panel"}"><h3>Source details</h3>${form("manual", field("family", "Family name", "", "text", "required") + field("given", "Given name") + field("title", "Title", "", "text", "required") + field("year", "Year", "", "number", 'required min="1" max="9999"') + field("journal", "Journal or book series") + field("doi", "DOI, if available"), "Add reference")}
 <details><summary>Look up a DOI</summary>${form("lookup", "<p>Only the DOI is sent to Crossref.</p>" + field("doi", "DOI", "", "text", "required"), "Look up")}</details>
 <details><summary>Import BibTeX or RIS</summary>${form("importRefs", field("records", "Paste records", "", "area", 'required maxlength="80000"'), "Import records")}</details></section>
 <section class="stack ${inside ? "" : "panel"}"><h3>Bibliography</h3>${select(
   "style",
   "Citation style",
   [
     ["apa", "APA"],
     ["ieee", "IEEE"],
     ["mla", "MLA"],
     ["chicago", "Chicago author-date"],
     ["harvard1", "Harvard"],
     ["vancouver", "Vancouver"],
   ],
   style,
 )}
 <p role="status" id="referenceNotice">${e(notice)}</p><div id="bib"></div>
 ${refs.length ? '<div class="actions"><button class="primary" id="use">' + (insert ? "Insert bibliography" : "Add to report") + '</button><button id="bibtex">BibTeX</button><button id="ris">RIS</button>' + (user && !insert ? '<button id="store">Save collection</button>' : "") + "</div>" : ""}
 <small>Repeated DOI records are skipped on import. Similar titles and years are kept for your review, and DOI syntax is not proof of a valid publication. Review missing fields and the order of numeric citations before submission. Linked entries update when you change the style or source list.</small><small>Formatting by <a href="https://github.com/Juris-M/citeproc-js" rel="noreferrer">citeproc-js</a> © Frank Bennett, 2009–2019. <a href="https://github.com/citation-style-language/styles" rel="noreferrer">CSL styles</a> under <a href="https://creativecommons.org/licenses/by-sa/3.0/" rel="noreferrer">CC BY-SA 3.0</a>.</small></section></div>`;
  if (inside) modal("Citations", markup);
  else app.innerHTML = markup;
  function add(list) {
    const { added, skipped } = stageReferences(refs, list, () =>
      crypto.randomUUID(),
    );
    if (added.length) {
      refs.push(...added);
      sync();
    }
    const message =
      added.length +
      " reference" +
      (added.length === 1 ? "" : "s") +
      " added. " +
      skipped +
      " repeated DOI record" +
      (skipped === 1 ? "" : "s") +
      " skipped.";
    draw(refs, insert, style, message);
  }
  submit("#manual", (d) =>
    add([
      {
        title: d.title,
        type: d.journal ? "article-journal" : "book",
        author: [{ family: d.family, given: d.given }],
        issued: { "date-parts": [[+d.year]] },
        "container-title": d.journal,
        DOI: d.doi,
      },
    ]),
  );
  submit("#lookup", async (d) => add([await api("doi", d)]));
  submit("#importRefs", (d) => add(new Cite(d.records).data));
  on(
    "[name=style]",
    (ev) => {
      style = ev.target.value;
      sync();
      draw(refs, insert);
    },
    "change",
  );
  if (!refs.length) {
    $("#bib").textContent = "Add a source to see its formatted reference.";
    return;
  }
  let cite = new Cite(refs),
    opts = { style, format: "text", lang: "en-US" };
  let bib = cite.format("bibliography", opts).trim();
  const hints = duplicateHints(refs);
  $("#bib").innerHTML =
    '<div style="white-space:pre-line">' +
    e(bib) +
    '</div><h4>Manage sources</h4><label>Search author, title, DOI or year<input id="sourceSearch" type="search"></label>' +
    '<label><input type="checkbox" id="onlyWarnings"> Show records to review</label><small role="status" id="matchCount"></small>' +
    refs
      .map(
        (ref, i) =>
          '<div class="item" data-source-index="' +
          i +
          '"><small>' +
          (i + 1) +
          ". " +
          e(ref.title) +
          (ref.author?.length && ref.issued ? "" : " · Check author and year") +
          (hints.has(i) ? " · " + e(hints.get(i).join(" · ")) : "") +
          '</small><div class="actions">' +
          (inside ? '<button data-cite="' + i + '">Cite</button>' : "") +
          '<button data-edit-source="' +
          i +
          '">Edit</button>' +
          '<button data-earlier="' +
          i +
          '"' +
          (i ? "" : " disabled") +
          ">Move up</button>" +
          '<button data-remove="' +
          i +
          '">Remove</button></div></div>',
      )
      .join("");
  function commit(list, message) {
    // Finish formatting before mutating the shared source list.
    const labels = sourceLabels(list, style);
    refs.splice(0, refs.length, ...list);
    if (insert) insert(null, null, style, labels);
    draw(refs, insert, style, message);
  }
  const cards = all("[data-source-index]");
  function filter() {
    let total = 0;
    cards.forEach((card, i) => {
      const match =
        matchesReference(refs[i], $("#sourceSearch").value) &&
        (!$("#onlyWarnings").checked ||
          hints.has(i) ||
          !refs[i].author?.length ||
          !refs[i].issued);
      card.hidden = !match;
      card.style.display = match ? "" : "none";
      if (match) total++;
    });
    $("#matchCount").textContent =
      total + " of " + refs.length + " records. Exports include all records.";
  }
  on("#sourceSearch", filter, "input");
  on("#onlyWarnings", filter, "change");
  filter();
  all("[data-earlier]").forEach((button, i) =>
    on(button, () => {
      if (!i) return;
      const list = [...refs];
      [list[i - 1], list[i]] = [list[i], list[i - 1]];
      commit(
        list,
        "Source order updated. The bibliography follows the selected style.",
      );
    }),
  );
  all("[data-edit-source]").forEach((button, i) =>
    on(button, () => {
      const original = refs[i],
        author = original.author?.[0] || {};
      $("#editSource")?.remove();
      cards[i].insertAdjacentHTML(
        "afterend",
        form(
          "editSource",
          "<h4>Edit source " +
            (i + 1) +
            "</h4><small>Additional authors, dates and edition details are preserved. Check changes against the publication.</small>" +
            field("title", "Source title", original.title, "text", "required") +
            field(
              "family",
              author.literal ? "Organization" : "First author family name",
              author.literal || author.family,
            ) +
            field(
              "given",
              "First author given name",
              author.given,
              "text",
              author.literal ? "readonly" : "",
            ) +
            field(
              "year",
              "Publication year",
              original.issued?.["date-parts"]?.[0]?.[0],
              "number",
              'min="1" max="9999"',
            ) +
            field(
              "journal",
              "Journal or book series",
              original["container-title"],
            ) +
            field("doi", "DOI", original.DOI) +
            '<button type="button" id="cancelSource">Cancel edit</button>',
          "Update source",
        ),
      );
      $("#editSource [name=title]").focus();
      on("#cancelSource", () => {
        $("#editSource").remove();
        button.focus();
      });
      submit("#editSource", (d) => {
        if (refs[i] !== original)
          throw Error("The source changed. Reopen it first.");
        const list = [...refs];
        list[i] = reviseReference(refs, i, d);
        commit(list, "Source updated. Linked fields refreshed.");
      });
    }),
  );
  all("[data-cite]").forEach((b, i) =>
    on(b, () => {
      sync(null, refs[i].id);
      dialog.close();
    }),
  );
  all("[data-remove]").forEach((b, i) =>
    on(b, () => {
      commit(
        refs.filter((_, j) => j !== i),
        "Source removed.",
      );
    }),
  );
  on("#use", () => {
    let html =
      "<h2>References</h2>" +
      bib
        .split("\n")
        .map((line) => "<p>" + e(line) + "</p>")
        .join("");
    if (inside) {
      sync(html);
      dialog.close();
    } else transfer({ title: "References", html, refs, insert: true });
  });
  for (let key of ["ris", "bibtex"])
    on("#" + key, () =>
      download("sources." + (key === "ris" ? "ris" : "bib"), cite.format(key)),
    );
  if (collection && $("#store")) $("#store").textContent = "Update collection";
  on("#store", async (ev) => {
    const button = ev.currentTarget;
    if (saving) return;
    saving = button.disabled = true;
    const body = { refs, citationStyle: style };
    try {
      collection = collection
        ? await files("save", {
            id: collection.id,
            title: collection.title,
            revision: collection.revision,
            body,
          })
        : await files("create", {
            title: refs[0].title.slice(0, 150) + " • Sources",
            kind: "references",
            body,
          });
      history.replaceState(
        null,
        "",
        location.pathname + "?file=" + collection.id,
      );
      if ($("#store")) $("#store").textContent = "Update collection";
      toast("Collection saved");
    } finally {
      saving = button.disabled = false;
    }
  });
}
let saving = false;
export const panel = draw;
export async function start() {
  const id = query.get("file");
  collection = id ? await files("get", { id }) : null;
  if (collection && collection.kind !== "references")
    throw Error("Open a reference collection.");
  draw(collection?.body.refs || [], null, collection?.body.citationStyle);
}
