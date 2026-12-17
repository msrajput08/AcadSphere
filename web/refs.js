import { Cite, plugins } from "@citation-js/core";
import { stageReferences, duplicateHints } from "./reference-identity.js";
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
let style = "apa";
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
    const { added, skipped } = stageReferences(refs, list, () => crypto.randomUUID());
    if (added.length) {
      refs.push(...added);
      sync();
    }
    const message = added.length + " reference" + (added.length === 1 ? "" : "s") +
      " added. " + skipped + " repeated DOI record" + (skipped === 1 ? "" : "s") +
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
    "</div>" +
    refs
      .map(
        (ref, i) =>
          '<div class="item"><small>' +
          e(ref.title) +
          (ref.author?.length && ref.issued ? "" : " · Check author and year") +
          (hints.has(i) ? " · " + e(hints.get(i).join(" · ")) : "") +
          '</small><div class="actions">' +
          (inside ? '<button data-cite="' + i + '">Cite</button>' : "") +
          '<button data-remove="' +
          i +
          '">Remove</button></div></div>',
      )
      .join("");
  all("[data-cite]").forEach((b, i) =>
    on(b, () => {
      let text = cite.format("citation", { ...opts, entry: [refs[i].id] });
      sync(null, refs[i].id);
      dialog.close();
    }),
  );
  all("[data-remove]").forEach((b, i) =>
    on(b, () => {
      refs.splice(i, 1);
      sync();
      draw(refs, insert);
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
  on("#store", async () => {
    await files("create", {
      title: refs[0].title.slice(0, 150) + " • Sources",
      kind: "references",
      body: { refs },
    });
    toast("Collection saved");
  });
}
export const panel = draw;
export async function start() {
  const id = query.get("file");
  draw(id ? (await files("get", { id })).body.refs : []);
}
