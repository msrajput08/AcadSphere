import { forget, readJSON, write } from "./storage.js";
import { identifySlides } from "./deck.js";
import { EditorState } from "@tiptap/pm/state";
import { suggestions } from "./suggestions.js";
import { closeHistory } from "@tiptap/pm/history";
import {
  Field,
  Anchor,
  refreshFields,
  insertField,
  refer,
  jump,
  noteList,
  indexLabels,
} from "./fields.js";
import { Editor, createDocument } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import Mathematics from "@tiptap/extension-mathematics";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import CodeBlock from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import katex from "katex";
import purify from "dompurify";
import {
  $,
  all,
  page,
  app,
  user,
  plans,
  icon,
  icons,
  toast,
  modal,
  dialog,
  form,
  field,
  select,
  submit,
  on,
  e,
  files,
  openFile,
  api,
  download,
  query,
  readFile,
  convert,
  scanField,
  scanLabel,
  transfer,
  take,
  options,
} from "./ui.js";
purify.addHook("uponSanitizeAttribute", (_, attribute) => {
  if (attribute.attrName === "style") {
    attribute.attrValue = attribute.attrValue
      .split(";")
      .filter(
        (rule) =>
          /^\s*font-family:\s*["']?(Source|Inter|Arial|Georgia|Times New Roman)["']?\s*$/i.test(
            rule,
          ) ||
          /^\s*font-size:\s*([89]|[1-3]\d|4[0-8])pt\s*$/i.test(rule) ||
          /^\s*text-align:\s*(left|right|center|justify)\s*$/i.test(rule),
      )
      .join(";");
  }
  if (
    attribute.attrName === "src" &&
    !/^data:image\/(png|jpeg);base64,/i.test(attribute.attrValue)
  )
    attribute.keepAttr = false;
});
const clean = (html) =>
  purify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "style",
      "form",
      "input",
      "button",
      "iframe",
      "video",
      "audio",
      "object",
    ],
    FORBID_ATTR: ["id", "name"],
  });
let slides = page.type === "slides";
const shared = page.path === "/shared/";
let assignment;
let editor,
  file,
  active = 0,
  deck,
  layout,
  refs = [],
  reviewRules = {},
  cacheKey,
  dirty = false,
  busy = false,
  timer;
let id = query.get("file"),
  link = shared ? location.hash.slice(1) : null;
const key = () => (shared ? { link } : { id });
const titles = {
  font: "Body font",
  size: "Size (pt)",
  spacing: "Line spacing",
  margin: "Margins (mm)",
  header: "Header",
  footer: "Footer",
};
const defaults = {
  paper: "A4",
  font: "Source",
  size: 12,
  spacing: 1.5,
  margin: 20,
  header: "",
  footer: "",
};
function startMath(action) {
  const examples = [
    ["Pythagorean equation", "x^2+y^2=r^2"],
    ["Fraction and radical", "\\frac{x^{2}}{\\sqrt{2}}"],
    ["Matrix", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}"],
    ["Summation", "\\sum_{i=1}^{n}{i^{2}}"],
    ["Definite integral", "\\int_{0}^{1}{x^{2}}"],
    ["Vector and accent", "\\vec{v}+\\hat{x}"],
  ];
  modal(
    "Insert equation",
    form(
      "math",
      '<label>Equation example<select id="equationExample"><option value="">Choose an example</option>' +
        examples.map(([label], i) => '<option value="' + i + '">' + e(label) + '</option>').join("") +
        '</select></label>' +
      field(
        "latex",
        "LaTeX",
        "x^2 + y^2 = r^2",
        "area",
        'required maxlength="1200"',
      ) + '<div class="scroll" id="preview"></div>',
      action ? "Insert" : "Add to report",
    ),
  );
  let box = $("#math textarea");
  function preview() {
    katex.render(box.value, $("#preview"), {
      throwOnError: false,
      displayMode: true,
      maxSize: 10,
    });
  }
  box.oninput = preview;
  $("#equationExample").onchange = (ev) => {
    if (ev.target.value === "") return;
    box.value = examples[Number(ev.target.value)][1];
    preview();
  };
  preview();
  submit("#math", (d) => {
    katex.renderToString(d.latex, { maxSize: 10 });
    if (action) action(d.latex);
    else
      transfer({
        title: "Equation",
        html:
          '<div data-type="block-math" data-latex="' + e(d.latex) + '"></div>',
        insert: true,
      });
    dialog.close();
  });
}
function apply() {
  for (let [k, v] of Object.entries({
    "--family": layout.font,
    "--pad": layout.margin / 2.1 + "%",
    "--size": layout.size + "pt",
    "--leading": layout.spacing,
  }))
    $(".sheet").style.setProperty(k, v);
  if (slides) styleDeck($(".sheet"), deck[active]);
  if (!slides) {
    $("#head").textContent = layout.header;
    $("#foot").textContent = layout.footer;
  }
}
function format() {
  const sectionCount = slides
    ? 0
    : 1 +
      Array.from(
        document.querySelectorAll('.tiptap [data-academic="section"]'),
      ).filter((el) => el.closest("p") && !el.closest("td,th")).length;
  const sectionForm = !sectionCount
    ? ""
    : sectionCount > 200
      ? "<p>Section editing supports up to 200 sections. Split the document to edit more.</p>"
      : '<details id="sectionDetails"><summary>Section layout and margins (' +
        sectionCount +
        ")</summary><p>Blank fields use document settings. Overrides follow section order. Review them after moving a break. Use preview to check each page.</p>" +
        Array.from({ length: sectionCount }, (_, i) => {
          const v = layout.sections?.[i] || {},
            prefix = "section" + i + "_";
          return (
            '<details class="item"><summary>Section ' +
            (i + 1) +
            (Object.keys(v).length ? " · Customized" : "") +
            '</summary><div class="stack">' +
            select(
              prefix + "paper",
              "Paper",
              [["", "Document size"], "A4", "Letter", "A4 Landscape", "Letter Landscape"],
              v.paper,
            ) +
            '<div class="split">' +
            ["left", "right", "top", "bottom"]
              .map((side) =>
                field(
                  prefix + side,
                  side[0].toUpperCase() + side.slice(1) + " (mm)",
                  v[side] ?? "",
                  "number",
                  'min="10" max="40" step="0.01"',
                ),
              )
              .join("") +
            "</div>" +
            field(
              prefix + "pageStart", "Start numbering at", v.pageStart ?? "", "number",
              'min="0" max="32767" step="1" placeholder="Continue from previous section"',
            ) +
            select(
              prefix + "pageFormat", "Page numbers",
              [["decimal", "1, 2, 3"], ["lowerRoman", "i, ii, iii"], ["upperRoman", "I, II, III"]],
              v.pageFormat || "decimal",
            ) +
            "<small>Leave the start blank for continuous numbering. Use Roman numerals for pages 1–3999. Total pages always counts physical sheets.</small>" +
            ["header", "footer"]
              .map(
                (k) =>
                  field(
                    prefix + k,
                    "Section " + k,
                    v[k] || "",
                    "text",
                    'maxlength="500"',
                  ) +
                  '<label><input type="checkbox" name="' +
                  prefix +
                  "omit_" +
                  k +
                  '" ' +
                  (v[k] === "" ? "checked" : "") +
                  "> Hide document " +
                  k +
                  " text</label>",
              )
              .join("") +
            '<label><input type="checkbox" name="' + prefix + 'firstPage" ' +
            (v.firstPage === true ? "checked" : "") +
            "> Different first page in this section</label>" +
            '<fieldset class="stack runningOptions"><legend>First and even page text</legend>' +
            '<p>Blank fields inherit the regular text unless you select Hide. An explicit variant footer only prints the page number if you include {page}.</p>' +
            [
              ["firstHeader", "First page header"],
              ["firstFooter", "First page footer"],
              ["evenHeader", "Even page header"],
              ["evenFooter", "Even page footer"],
            ].map(([k, label]) =>
              field(prefix + k, label, v[k] ?? "", "text", 'maxlength="500"') +
              '<label><input type="checkbox" name="' + prefix + "omit_" + k + '" ' +
              (v[k] === "" ? "checked" : "") + "> Hide " + label.toLowerCase() + "</label>"
            ).join("") +
            "</fieldset>" +
            "</div></details>"
          );
        }).join("") +
        "</details>";
  const styles = [
    ["apa", "APA", 2, 12],
    ["ieee", "IEEE", 1, 10],
    ["mla", "MLA", 2, 12],
    ["chicago", "Chicago author-date", 2, 12],
    ["harvard1", "Harvard", 1.5, 12],
    ["vancouver", "Vancouver", 2, 12],
  ];
  const profiles = new Map([
    ...styles.map(([citationStyle, name, spacing, size]) => [
      name + " draft",
      { citationStyle, font: "Times New Roman", spacing, size, margin: 25.4 },
    ]),
    [
      "Double-spaced manuscript",
      { font: "Times New Roman", spacing: 2, size: 12, margin: 25.4 },
    ],
    [
      "Compact technical report",
      { font: "Arial", spacing: 1.15, size: 11, margin: 20 },
    ],
    [
      "Thesis draft",
      { font: "Times New Roman", spacing: 1.5, size: 12, margin: 30 },
    ],
  ]);
  const pref = "profiles:" + (user?.id || "guest");
  const stored = readJSON(pref, []);
  const saved = Array.isArray(stored)
    ? stored.filter(row => Array.isArray(row) && typeof row[0] === "string" && row[1] && typeof row[1] === "object")
    : [];
  for (const [k, v] of saved) profiles.set(k, v);
  for (const [k, v] of Object.entries(user?.formatting || {}))
    profiles.set("Account · " + k, v);
  const canSync = user && plans[user.benefit]?.profiles > 0;
  modal(
    "Page layout",
    form(
      "layout",
      (slides
        ? select(
            "master",
            "Default layout for this presentation",
            ["Lecture", "Seminar", "Section"],
            layout.master,
          ) +
          select(
            "slideMaster",
            "Layout for slide " + (active + 1),
            [["", "Use default"], "Lecture", "Seminar", "Section"],
            deck[active].master || "",
          ) +
          select(
            "deckTheme",
            "Presentation colors",
            ["Forest", "Indigo", "Aubergine", "Graphite"],
            layout.deckTheme,
          ) +
          "<small>Lecture uses a title rule. Seminar emphasizes discussion prompts. Section centers the title. The color palette applies to the whole deck.</small>"
        : select("profileName", "Formatting profile", [
            "Current settings",
            ...profiles.keys(),
          ]) +
          select(
            "citationStyle",
            "Citation style",
            styles,
            layout.citationStyle || "apa",
          ) +
          "<small>Draft profiles pair citation styles with editable typography. Check the required page format with your instructor or publisher.</small>" +
          (Object.keys(user?.formatting || {}).length
            ? '<label><input type="checkbox" name="removeProfile"> Delete the selected account profile when applying</label>'
            : "") +
          (canSync
            ? '<label><input type="checkbox" name="syncProfile"> Also save to my account on all devices</label>'
            : "") +
          field(
            "saveName",
            "Save these settings as a profile on this device (optional)",
            "",
            "text",
            'maxlength="60"',
          )) +
        select(
          "font",
          titles.font,
          ["Source", "Times New Roman", "Georgia", "Arial", "Inter"],
          layout.font,
        ) +
        ["size", "spacing", "margin"]
          .map((k, i) =>
            field(
              k,
              titles[k],
              layout[k],
              "number",
              [
                'min="8" max="28" required',
                'min="1" max="3" step=".05" required',
                'min="10" max="40" step=".1" required',
              ][i],
            ),
          )
          .join("") +
        (slides
          ? "<small>Use {title}, {page} and {pages} in your header and footer. Keep each under 161 characters. PowerPoint stores title and total at export.</small>"
          : select(
              "paper",
              "Page size",
              ["A4", "Letter", "A4 Landscape", "Letter Landscape"],
              layout.paper || "A4",
            ) +
            "<small>Use {title}, {page}, {pages}, {section} or {sectionPages} in a running header or footer. Preview to see the numbers.</small>") +
        field("header", "Header", layout.header) +
        field("footer", "Footer", layout.footer) +
        (slides
          ? ""
          : '<label><input type="checkbox" name="evenPages" ' +
            (layout.evenPages === true ? "checked" : "") +
            "> Use different even-page headers and footers</label>") +
        (sectionCount && sectionCount <= 200
          ? '<label><input type="checkbox" name="unifyMargins"> Apply the document margin to every section</label>' +
            '<small role="status" id="marginReport"></small>'
          : "") +
        sectionForm +
        '<div id="sample" class="panel">Preview of your paragraph spacing and font. Adjust the margins to match your department requirements.</div><label><input name="remember" type="checkbox"> Remember as my default on this device</label>',
      "Apply layout",
    ),
  );
  function preview() {
    let f = $("#layout").elements;
    if (f.unifyMargins) {
      let edges = 0;
      const affected = [];
      for (let i = 0; i < sectionCount; i++) {
        let customized = false;
        for (const side of ["left", "right", "top", "bottom"]) {
          const input = f["section" + i + "_" + side];
          input.disabled = f.unifyMargins.checked;
          if (input.value !== "") {
            edges++;
            customized = true;
          }
        }
        if (customized) affected.push(i + 1);
      }
      $("#marginReport").textContent = !edges
        ? "All sections use the document margin."
        : (f.unifyMargins.checked
            ? "Applying " + f.margin.value + " mm will remove "
            : "Keeping ") +
          edges +
          (edges === 1 ? " custom margin" : " custom margins") +
          " in section" +
          (affected.length === 1 ? " " : "s ") +
          affected.join(", ") +
          ". Paper sizes and running text are unchanged.";
    }
    Object.assign($("#sample").style, {
      fontFamily: f.font.value,
      fontSize: f.size.value + "pt",
      lineHeight: f.spacing.value,
      padding: f.margin.value + "px",
    });
  }
  on(
    "[name=profileName]",
    (ev) => {
      const choice = profiles.get(ev.target.value) || layout;
      for (const k of ["size", "font", "margin", "spacing"])
        $("#layout").elements[k].value = choice[k];
      $("#layout").elements.paper.value = choice.paper || layout.paper || "A4";
      $("#layout").elements.citationStyle.value =
        choice.citationStyle || layout.citationStyle || "apa";
      preview();
    },
    "change",
  );
  $("#layout").oninput = preview;
  preview();
  submit(
    "#layout",
    async ({
      remember,
      slideMaster,
      saveName,
      profileName,
      syncProfile,
      removeProfile,
      unifyMargins,
      ...d
    }) => {
      // Overrides describe this document only. Never publish running text in a reusable profile.
      let sections = layout.sections || [];
      if (sectionCount > 0 && sectionCount <= 200) {
        sections = Array.from({ length: sectionCount }, (_, i) => {
          const result = {},
            prefix = "section" + i + "_";
          for (const key of [
            "left",
            "right",
            "top",
            "bottom",
            "header",
            "footer",
            "paper",
            "firstHeader",
            "firstFooter",
            "evenHeader",
            "evenFooter",
          ]) {
            const fieldName = prefix + key;
            if (
              unifyMargins &&
              ["left", "right", "top", "bottom"].includes(key)
            )
              delete d[fieldName];
            if (d[prefix + "omit_" + key]) result[key] = "";
            else if (d[fieldName])
              result[key] = ["left", "right", "top", "bottom"].includes(key)
                ? Number(d[fieldName])
                : d[fieldName];
            delete d[fieldName];
            delete d[prefix + "omit_" + key];
          }
          const start = d[prefix + "pageStart"];
          if (start !== "" && start != null) result.pageStart = Number(start);
          const format = d[prefix + "pageFormat"];
          if (format && format !== "decimal") result.pageFormat = format;
          delete d[prefix + "pageStart"];
          delete d[prefix + "pageFormat"];
          if (d[prefix + "firstPage"]) result.firstPage = true;
          delete d[prefix + "firstPage"];
          return result;
        });
        if (!sections.some((s) => Object.keys(s).length)) sections = [];
      }
      if (!slides) d.evenPages = Boolean(d.evenPages);
      const updateLabels =
        !slides &&
        refs.length &&
        d.citationStyle !== (layout.citationStyle || "apa")
          ? (await import("./refs.js")).sourceLabels(refs, d.citationStyle)
          : null;
      if (removeProfile) {
        if (!profileName?.startsWith("Account · ") || syncProfile)
          throw Error(
            "Select one account profile and uncheck account save to delete.",
          );
        const res = await files("format_remove", {
          name: profileName.slice("Account · ".length),
        });
        user.formatting = res.formatting;
      }
      if (syncProfile) {
        if (!saveName?.trim()) throw Error("Name the account profile.");
        const res = await files("format_save", { ...d, name: saveName.trim() });
        user.formatting = res.formatting;
      }
      if (saveName?.trim()) {
        const custom = new Map(saved);
        const { size, font, margin, spacing } = d;
        custom.set("Custom · " + saveName.trim(), {
          paper: d.paper,
          citationStyle: d.citationStyle,
          size,
          font,
          margin,
          spacing,
        });
        if (!write(pref, JSON.stringify([...custom].slice(-40))))
          throw Error("Device profile unavailable. Clear the profile name to apply without saving locally.");
      }
      if (slides) {
        if (d.header.length > 160 || d.footer.length > 160)
          throw Error(
            "Limit the slide header and footer to 160 characters each.",
          );
        if (slideMaster) deck[active].master = slideMaster;
        else delete deck[active].master;
      }
      layout = { ...layout, ...d, sections };
      if (updateLabels) refreshFields(editor, updateLabels);
      const storedDefaults = !remember || write("layout", JSON.stringify(d));
      apply();
      changed();
      dialog.close();
      if (!storedDefaults) toast("Layout applied. Device defaults could not be saved.");
    },
  );
}
function snapshot() {
  let html = editor.getHTML();
  if (slides)
    deck[active] = { ...deck[active], html, notes: $("#notes").value };
  return {
    html,
    layout,
    refs,
    rules: reviewRules,
    ...(slides ? { slides: deck } : {}),
  };
}
const title = () => $("#title").value.trim() || "Untitled";
let live,
  lostAccess = false,
  merging = false;
let rescueKey,
  writingRescue = false;
function saveRescue() {
  if (!rescueKey || (!dirty && !busy) || merging || writingRescue) return;
  writingRescue = true;
  try {
    sessionStorage.setItem(
      rescueKey,
      JSON.stringify({
        revision: file.revision,
        savedAt: Date.now(),
        title: title(),
        body: snapshot(),
      }),
    );
  } catch {
    toast("Tab recovery unavailable. Export a copy before closing.");
  } finally {
    writingRescue = false;
  }
}
function offerRescue() {
  const prefix = "recover:" + user.id + ":" + file.id;
  // Every editor instance owns a separate slot. An acknowledgement, quota
  // failure or second abrupt reload must never erase an older unsaved draft.
  if (!rescueKey?.startsWith(prefix + ":pending:"))
    rescueKey = prefix + ":pending:" + crypto.randomUUID();
  if ($("#rescue")) return;
  let keys;
  try {
    keys = Object.keys(sessionStorage).filter(
      (key) => key !== rescueKey &&
        (key === prefix || key === prefix + ":held" || key.startsWith(prefix + ":pending:")),
    );
  } catch {
    return;
  }
  const show = () => {
    while (keys.length) {
      const key = keys.shift();
      let draft, original;
      try {
        original = sessionStorage.getItem(key);
        draft = JSON.parse(original);
      } catch {
        continue;
      }
      if (!draft?.body || typeof draft.body !== "object") continue;
      const name = String(draft.title || "Draft").slice(0, 165);
      const panel = document.createElement("div");
      panel.className = "panel actions noprint";
      panel.setAttribute("role", "status");
      panel.innerHTML =
        '<span></span><button id="rescue">Save recovered copy</button><button id="forgetDraft">Discard</button>';
      panel.querySelector("span").textContent =
        "Unsynced draft · " + name +
        (Number.isInteger(draft.revision) ? " · based on v" + draft.revision : "") +
        (Number.isFinite(draft.savedAt) ? " · " + new Date(draft.savedAt).toLocaleString() : "") +
        (keys.length ? " · " + keys.length + " more to review" : "");
      const clear = () => {
        // A different generation of this key is never ours to delete.
        if (sessionStorage.getItem(key) === original) sessionStorage.removeItem(key);
        panel.remove();
        show();
      };
      const saveButton = panel.querySelector("#rescue"),
        discard = panel.querySelector("#forgetDraft");
      on(discard, () => {
        if (window.confirm("Discard this unsynced draft? The saved file will stay unchanged.")) clear();
      });
      on(saveButton, async () => {
        saveButton.disabled = discard.disabled = true;
        try {
          await files("create", {
            title: name + " (recovered)",
            kind: slides ? "slides" : "document",
            body: draft.body,
          });
          clear();
          toast("Recovered copy saved in your workspace.");
        } finally {
          saveButton.disabled = discard.disabled = false;
        }
      });
      app.prepend(panel);
      return;
    }
  };
  show();
}
function pauseSharedDraft(reason) {
  lostAccess = true;
  clearTimeout(timer);
  editor.setEditable(false, false);
  editor.view.dom.setAttribute("aria-readonly", "true");
  $("#title").readOnly = true;
  if (slides) {
    $("#notes").readOnly = true;
    for (const b of all("#addSlide,#up,#down,#remove")) b.hidden = true;
  }
  for (const control of all(
    ".toolbar, #save, #sourceShelf, #Share2, #comments",
  ))
    control.hidden = true;
  $("#saved").textContent = "Sync stopped";
  const panel = document.createElement("div");
  panel.className = "panel actions noprint";
  panel.setAttribute("role", "alert");
  panel.innerHTML = "<span>" + e(reason) + "</span>";
  if (dirty) {
    saveRescue();
    const draft = JSON.stringify(snapshot());
    const name = title().slice(0, 165) + " (recovered)";
    const keep = document.createElement("button");
    keep.id = "keepLocal";
    keep.className = "primary";
    keep.textContent = "Save my draft privately";
    panel.append(keep);
    on(keep, async () => {
      keep.disabled = true;
      try {
        const copy = await files("create", {
          title: name,
          kind: slides ? "slides" : "document",
          body: JSON.parse(draft),
        });
        if (JSON.stringify(snapshot()) === draft) {
          dirty = false;
          try {
            sessionStorage.removeItem(rescueKey);
          } catch {}
        }
        const link = document.createElement("a");
        link.id = "openPrivateDraft";
        link.href = openFile(copy);
        link.className = "btn primary";
        link.textContent = "Open private copy";
        link.target = "_blank";
        link.rel = "noopener";
        keep.replaceWith(link);
        panel.querySelector("span").textContent =
          "Private copy saved. The shared document is unchanged.";
        link.focus();
      } finally {
        keep.disabled = false;
      }
    });
  }
  const reload = document.createElement("button");
  reload.textContent = "Reload";
  on(reload, () => location.reload());
  panel.append(reload);
  app.prepend(panel);
  panel.scrollIntoView({ block: "nearest" });
}
async function beginLive() {
  if (live || !user || !file || file.mode !== "edit") return;
  const metadata = () =>
    JSON.parse(
      JSON.stringify({ title: title(), layout, refs, rules: reviewRules }),
    );
  offerRescue();
  const onClose = (reason) => {
    live = null;
    if (reason) pauseSharedDraft(reason);
  };
  const onStatus = (ok) => {
    if (!ok && !dirty) {
      $("#saved").textContent = "Offline · waiting to reconnect";
      return;
    }
    if (ok) {
      try {
        sessionStorage.removeItem(rescueKey);
      } catch {}
    } else saveRescue();
    dirty = !ok;
    $("#saved").textContent = ok
      ? "Saved · v" + file.revision
      : "Reconnect to sync edits";
  };
  if (slides) {
    const { connectDeck } = await import("./deck-live.js");
    live = connectDeck({
      file,
      address: key,
      position: () => active,
      dirty: () => dirty,
      onClose,
      onStatus,
      read: () => ({
        ...metadata(),
        slides: structuredClone(snapshot().slides),
      }),
      install(m) {
        const current = deck[active];
        const next = m.slides.findIndex((s) => s.id === current.id);
        const i = next < 0 ? Math.min(active, m.slides.length - 1) : next;
        deck = m.slides;
        if (title() !== m.title) $("#title").value = m.title;
        layout = m.layout;
        refs = m.refs;
        reviewRules = m.rules;
        if (next < 0 || current.html !== deck[i].html) go(i, false);
        else {
          active = i;
          if ($("#notes").value !== deck[i].notes)
            $("#notes").value = deck[i].notes;
          slideList(i);
        }
        apply();
        update();
      },
    });
  } else {
    const { connect } = await import("./live.js");
    live = connect(
      editor,
      file,
      key,
      snapshot,
      metadata,
      (html) => createDocument(clean(html || "<p></p>"), editor.schema),
      (m) => {
        $("#title").value = m.title;
        layout = m.layout;
        refs = m.refs;
        reviewRules = m.rules;
        apply();
        update();
      },
      (fn) => {
        merging = true;
        try {
          fn();
        } finally {
          merging = false;
        }
      },
      onClose,
      onStatus,
    );
  }
  try {
    await live.sync();
  } catch {
    if (live) {
      saveRescue();
      $("#saved").textContent = "Waiting to reconnect";
    }
  }
}
function changed() {
  if (merging) {
    update();
    return;
  }
  if (!slides && editor?.isEditable)
    queueMicrotask(() => refreshFields(editor));
  dirty = true;
  $("#saved").textContent = "Unsaved";
  clearTimeout(timer);
  timer = setTimeout(() => save().catch((x) => toast(x.message)), 1100);
  update();
}
async function save(force = false) {
  if (lostAccess) return toast("Save a copy to keep your changes.");
  if (live) {
    saveRescue();
    return live.sync();
  }
  if (busy) {
    if (force) toast("A save is running.");
    return;
  }
  if (!dirty && !force) return;
  let body = snapshot(),
    name = title();
  if (!file && (!force || !user)) {
    if (!write(cacheKey, JSON.stringify({ body, title: name }))) {
      dirty = true;
      $("#saved").textContent = "Unsaved · device storage unavailable";
      toast("Cannot save on this device. Download a copy before closing.");
      return;
    }
    $("#saved").textContent = "Saved on device";
    dirty = false;
    if (force) toast("Saved on this device. Sign in for version history.");
    return;
  }
  if (!user) return;
  // Protect an in-flight save until the server acknowledges this version.
  if (file && dirty) saveRescue();
  busy = true;
  dirty = false;
  try {
    if (file)
      Object.assign(
        file,
        await files("save", {
          ...key(),
          title: name,
          body,
          revision: file.revision,
        }),
      );
    else {
      file = await files("create", {
        title: name,
        kind: slides ? "slides" : "document",
        body,
      });
      id = file.id;
      file.access = "owner";
      history.replaceState(null, "", location.pathname + "?file=" + id +
        (assignment ? "&assignment=" + encodeURIComponent(assignment.id) : ""));
      offerRescue();
      forget(cacheKey);
    }
    if (!dirty && rescueKey) {
      try { sessionStorage.removeItem(rescueKey); } catch {}
    }
    $("#saved").textContent = dirty ? "Unsaved" : "Saved · v" + file.revision;
  } catch (x) {
    dirty = true;
    if (file) saveRescue();
    $("#saved").textContent = navigator.onLine ? "Save failed" : "Offline · waiting to reconnect";
    throw x;
  } finally {
    busy = false;
  }
  if (dirty) changed();
}
let renderedSources;
function sourceShelf() {
  const panel = $("#sourceShelf");
  if (!panel) return;
  const key = JSON.stringify(refs);
  if (renderedSources === key) return;
  renderedSources = key;
  $("#sourceTotal").textContent = refs.length;
  $("#sources").innerHTML =
    refs
      .map((ref, i) => {
        const info = [
          ref.author?.[0]?.family,
          ref.issued?.["date-parts"]?.[0]?.[0],
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          '<div class="sourceEntry"><span>' +
          e(ref.title || ref.DOI || "Untitled source") +
          "</span><small>" +
          e(info) +
          '</small><button type="button" data-insert-ref="' +
          i +
          '" aria-label="Cite ' +
          e(ref.title || "source " + (i + 1)) +
          '">Cite</button></div>'
        );
      })
      .join("") || "<small>Add a source to cite it as you write.</small>";
  $("#findSource").hidden = refs.length < 2;
  $("#findSource").value = "";
  all("[data-insert-ref]").forEach((button) =>
    on(button, async () => {
      const ref = refs[Number(button.dataset.insertRef)];
      const { sourceLabels } = await import("./refs.js");
      if (!ref || !editor.isEditable || !refs.includes(ref)) return;
      const labels = sourceLabels(refs, layout.citationStyle || "apa");
      insertField(editor, "citation", labels.get(ref.id), ref.id);
      refreshFields(editor, labels);
      changed();
    }),
  );
}
function update() {
  if (slides && deck?.length) {
    $("#head").textContent = deckField(layout.header, active, deck.length);
    $("#foot").textContent = deckField(layout.footer, active, deck.length);
  }
  sourceShelf();
  if ($("#bottomNotes"))
    $("#bottomNotes").replaceChildren(noteList(editor, "footnote", editNote));
  if ($("#endNotes")) {
    const rows = noteList(editor, "endnote", editNote);
    $("#endNotes").innerHTML = rows.childElementCount
      ? "<strong>Endnotes</strong><ol></ol>"
      : "";
    $("#endNotes ol")?.append(rows);
  }
  const headings = all(".tiptap h1,.tiptap h2,.tiptap h3");
  if (
    $("#outline").dataset.keys !==
    JSON.stringify(headings.map((h) => h.textContent))
  ) {
    $("#outline").dataset.keys = JSON.stringify(
      headings.map((h) => h.textContent),
    );
    $("#outline").innerHTML =
      headings
        .map(
          (h, i) =>
            '<button data-heading="' +
            i +
            '">' +
            e(h.textContent || "Empty heading") +
            "</button>",
        )
        .join("") || "<small>Use headings to navigate your work.</small>";
    all("[data-heading]").forEach(
      (b, i) =>
        (b.onclick = () =>
          all(".tiptap h1,.tiptap h2,.tiptap h3")[i]?.scrollIntoView({
            block: "center",
          })),
    );
  }
  $("#count").textContent =
    (editor.getText().match(/[\p{L}\p{N}]+/gu) || []).length + " words";
}
function ask(label, body, fn, button = "Insert") {
  modal(label, form("promptForm", body, button));
  submit("#promptForm", async (d, f) => {
    await fn(d, f);
    if (f.isConnected) dialog.close();
  });
}
function editNote(kind, current) {
  const name = kind === "footnote" ? "Footnote" : "Endnote";
  const check = () => {
    if (!editor.isEditable || lostAccess)
      throw Error("Editing permission changed.");
    if (current && editor.state.doc.nodeAt(current.pos) !== current.node)
      throw Error("The document changed. Open this note again.");
  };
  ask(
    current ? "Edit " + kind : name,
    field(
      "note",
      name + " text",
      current?.node.attrs.note ?? "",
      "area",
      'required maxlength="1500" aria-describedby="noteGuide"',
    ) +
      '<small id="noteGuide">Start a new line with two spaces per level for a subnote. Word uses indented paragraphs within the same note.</small>',
    ({ note }) => {
      check();
      if (!note.trim()) throw Error("Enter some note text.");
      if (!current)
        return insertField(
          editor,
          kind,
          kind === "footnote" ? "1" : "[1]",
          "",
          note,
        );
      editor.view.dispatch(
        closeHistory(editor.state.tr).setNodeMarkup(current.pos, null, {
          ...current.node.attrs,
          note,
        }),
      );
    },
    current ? "Save changes" : "Insert",
  );
  const area = $("#promptForm textarea");
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.innerHTML =
    '<button type="button" id="subnote">Add subnote</button>' +
    (current
      ? '<button type="button" id="deleteNote">Remove note</button>'
      : "");
  $("#promptForm .primary").after(actions);
  on("#subnote", () => {
    const end = area.value.indexOf("\n", area.selectionEnd);
    const pos = end < 0 ? area.value.length : end;
    const line = area.value.slice(0, pos).split("\n").at(-1);
    if (!line.trim()) throw Error("Write the parent note first.");
    const depth = Math.floor(line.match(/^ */)[0].length / 2) + 1;
    if (depth > 4) throw Error("Use up to four levels of subnotes.");
    if (
      pos < area.value.length &&
      area.value.slice(pos + 1).startsWith(" ".repeat(2 * depth))
    )
      throw Error("Use the last subnote in this group to add more detail.");
    const suffix = "\n" + "  ".repeat(depth);
    if (area.value.length + suffix.length >= area.maxLength)
      throw Error("Shorten the note before adding detail.");
    area.setRangeText(suffix, pos, pos, "end");
    area.focus();
  });
  on("#deleteNote", () => {
    check();
    editor.view.dispatch(
      closeHistory(editor.state.tr).delete(
        current.pos,
        current.pos + current.node.nodeSize,
      ),
    );
    dialog.close();
    toast("Note removed. Use Undo to restore it.");
  });
}
function reviewChanges() {
  const changes = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.attrs.academic === "revision") changes.push({ pos, node });
  });
  if (!changes.length) return toast("There are no pending changes.");
  modal(
    "Review changes",
    changes
      .map(
        ({ node }, i) =>
          '<div class="item"><p><del>' +
          e(node.attrs.target) +
          "</del> <ins>" +
          e(node.attrs.note) +
          '</ins></p><div class="actions"><button data-accept="' +
          i +
          '">Accept</button><button data-reject="' +
          i +
          '">Reject</button></div></div>',
      )
      .join(""),
  );
  all("[data-accept],[data-reject]").forEach((b) =>
    on(b, () => {
      const { node, pos } =
        changes[Number(b.dataset.accept ?? b.dataset.reject)];
      if (
        !editor.isEditable ||
        lostAccess ||
        !editor.state.doc.nodeAt(pos)?.eq(node)
      )
        return toast("Document changed. Reopen Review changes.");
      const value = b.hasAttribute("data-accept")
        ? node.attrs.note
        : node.attrs.target;
      const tr = editor.state.tr;
      editor.view.dispatch(
        value
          ? tr.replaceWith(
              pos,
              pos + node.nodeSize,
              editor.schema.text(value, node.marks),
            )
          : tr.delete(pos, pos + node.nodeSize),
      );
      dialog.close();
      if (changes.length > 1) reviewChanges();
    }),
  );
}
// A second insert can replace the node selected by the first insert.
// Keep object and caption together in one undoable transaction.
function insertCaptioned(node, caption) {
  if (!editor.isEditable || lostAccess) throw Error("Editing permission changed.");
  const label = node.type === "image" ? "Figure" : "Table";
  let count = 0;
  editor.state.doc.forEach((item) => {
    if (item.type.name === node.type) count++;
  });
  const text = label + " " + (count + 1) + "." + (caption.trim() ? " " + caption.trim() : "");
  if (!editor.chain().focus().insertContent([node, {
    type: "paragraph", content: [{ type: "text", text }],
  }]).run()) throw Error("Place the cursor in the document body first.");
}
function insertMenu() {
  let buttons = [
    "Equation",
    "Image with caption",
    "Table",
    "Add row",
    "Add column",
    "Remove table",
    "Hyperlink",
    "Code block",
    "Bulleted list",
    "Numbered list",
    "Contents",
    "Table of figures",
    "Table of tables",
    "Endnote",
    "Special symbol",
    "Horizontal rule / page break",
    "Find and replace",
    "Footnote",
    "Cross-reference",
    "Format selection",
    "Merge selected cells",
    "Split cell",
    "Next section",
    "Suggest replacement",
    "Review changes",
    "Toggle first-row headers",
    "Insert or edit graph",
    "List numbering",
    "Image descriptions",
  ];
  modal(
    "Insert and edit",
    '<div class="actions">' +
      buttons
        .map(
          (label, i) => '<button data-act="' + i + '">' + label + "</button>",
        )
        .join("") +
      '</div><p class="hint">Contents and lists update when you edit headings or numbered captions.</p>',
  );
  all("[data-act]").forEach((b, i) =>
    on(b, () => {
      dialog.close();
      const cmd = () => editor.chain().focus();
      if (i === 28)
        return import("./image-descriptions.js").then(({descriptions}) =>
          descriptions(editor, () => editor.isEditable && !lostAccess));
      if (i === 27) {
        const { $from } = editor.state.selection;
        let depth = $from.depth;
        while (depth > 0 && !["orderedList", "bulletList"].includes($from.node(depth).type.name))
          depth--;
        if (!depth || $from.node(depth).type.name !== "orderedList")
          return toast("Place the cursor in a numbered list first.");
        const pos = $from.before(depth), list = $from.node(depth);
        return ask(
          "List numbering",
          select("marker", "Style", [
            ["1", "1, 2, 3"], ["a", "a, b, c"], ["A", "A, B, C"],
            ["i", "i, ii, iii"], ["I", "I, II, III"],
          ], list.attrs.type || "1") +
          field("first", "Start at", list.attrs.start ?? 1, "number",
            'required min="0" max="999999999" step="1"') +
          '<small>Use 3 for C or III. This changes only the current list.</small>',
          ({marker, first}) => {
            if (!editor.isEditable || lostAccess || editor.state.doc.nodeAt(pos) !== list)
              throw Error("This list changed. Open numbering again.");
            editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, {
              ...list.attrs, type: marker === "1" ? null : marker, start: Number(first),
            }));
            editor.commands.focus();
          }, "Apply numbering",
        );
      }
      if (i === 26)
        return import("./illustrations.js").then(({ graphDialog }) =>
          graphDialog(editor, insertCaptioned),
        );
      if (i === 25 && !cmd().toggleHeaderRow().run())
        toast("Select a cell in the table first.");
      if (i === 20 || i === 21) {
        if (!(i === 20 ? cmd().mergeCells().run() : cmd().splitCell().run()))
          toast(
            i === 20
              ? "Select adjacent table cells first."
              : "Choose a merged cell first.",
          );
      }
      if (i === 22)
        cmd()
          .insertContent({
            type: "paragraph",
            content: [
              {
                type: "academic",
                attrs: { academic: "section", label: "Section break" },
              },
            ],
          })
          .run();
      if (i === 23) {
        const { from, to, $from, $to } = editor.state.selection;
        if (
          from === to ||
          to - from > 1500 ||
          !$from.sameParent($to) ||
          !$from.parent.isTextblock
        )
          return toast("Select up to 1,500 characters within one paragraph.");
        const original = editor.state.doc.textBetween(from, to);
        if (original.length !== to - from)
          return toast("Select plain text without fields.");
        ask(
          "Suggest a replacement",
          "<p>" +
            e(original) +
            "</p>" +
            field(
              "suggestion",
              "Replacement text (leave empty for deletion)",
              original,
              "area",
              'maxlength="1500"',
            ),
          (d) => {
            if (d.suggestion === original)
              throw Error(
                "Change the wording or clear it to suggest a deletion.",
              );
            if (editor.state.doc.textBetween(from, to) !== original)
              throw Error("This passage changed. Select it again.");
            editor.commands.setTextSelection({ from, to });
            insertField(
              editor,
              "revision",
              original + " → " + (d.suggestion || "[delete]"),
              original,
              d.suggestion,
            );
          },
          "Suggest",
        );
      }
      if (i === 24) reviewChanges();
      if (i === 17) editNote("footnote");
      if (i === 18) refer(editor, ask);
      if (i === 19)
        ask(
          "Format selection",
          select("font", "Font", [
            "Georgia",
            "Times New Roman",
            "Arial",
            "Inter",
            "Source",
          ]) +
            field(
              "size",
              "Size in points",
              12,
              "number",
              "min=8 max=48 required",
            ),
          (d) =>
            cmd()
              .setFontFamily(d.font)
              .setFontSize(d.size + "pt")
              .run(),
          "Apply",
        );
      if (i === 0) startMath((latex) => cmd().insertBlockMath({ latex }).run());
      if (i === 1)
        ask(
          "Image and caption",
          field(
            "image",
            "PNG or JPEG",
            "",
            "file",
            'required accept="image/png,image/jpeg"',
          ) +
            field("alt", "Describe the image", "", "text", "required") +
            field("caption", "Caption"),
          async (d, f) => {
            if (!d.alt.trim()) throw Error("Describe the image.");
            const { doc, selection } = editor.state;
            const src = await readFile(f.elements.image.files[0]);
            if (!/^data:image\/(png|jpeg);base64,/.test(src))
              throw Error("Choose PNG or JPEG.");
            const picture = new window.Image();
            picture.src = src;
            try {
              await picture.decode();
            } catch {
              throw Error("Choose a readable PNG or JPEG.");
            }
            if (picture.naturalWidth * picture.naturalHeight > 12000000)
              throw Error("Resize this image to 12 megapixels or less.");
            if (!dialog.open || !f.isConnected) return;
            if (editor.state.doc !== doc || !selection.eq(editor.state.selection))
              throw Error("Document changed. Reopen the image tool.");
            insertCaptioned({ type: "image", attrs: { src, alt: d.alt.trim() } }, d.caption);
          },
        );
      if (i === 2)
        ask(
          "Table",
          field("rows", "Rows", 3, "number", 'required min="1" max="50"') +
            field("cols", "Columns", 3, "number", 'required min="1" max="12"') +
            field("caption", "Caption"),
          (d) => insertCaptioned({
            type: "table",
            content: Array.from({ length: +d.rows }, (_, row) => ({
              type: "tableRow",
              content: Array.from({ length: +d.cols }, () => ({
                type: row ? "tableCell" : "tableHeader",
                content: [{ type: "paragraph" }],
              })),
            })),
          }, d.caption),
        );
      if (
        i >= 3 &&
        i <= 5 &&
        !cmd()[["addRowAfter", "addColumnAfter", "deleteTable"][i - 3]]().run()
      )
        toast("Select a table cell first.");
      if (i === 6)
        ask(
          "Hyperlink",
          field("url", "HTTPS link", "https://", "url", "required") +
            field("label", "Link text", "", "text", "required"),
          (d) => {
            if (!/^https:\/\//.test(d.url)) throw Error("Use HTTPS.");
            cmd()
              .insertContent(
                '<a href="' + e(d.url) + '">' + e(d.label) + "</a>",
              )
              .run();
          },
        );
      if (i >= 7 && i <= 9)
        cmd()
          [
            ["toggleCodeBlock", "toggleBulletList", "toggleOrderedList"][i - 7]
          ]()
          .run();
      if (i >= 10 && i <= 12) {
        let kind = ["contents", "figures", "tables"][i - 10];
        const label = indexLabels(editor)[kind];
        if (!label) return toast("Add headings or numbered captions first.");
        cmd()
          .insertContent([
            {
              type: "paragraph",
              content: [
                { type: "text", marks: [{ type: "bold" }], text: buttons[i] },
              ],
            },
            {
              type: "paragraph",
              content: [{ type: "academic", attrs: { academic: kind, label } }],
            },
          ])
          .run();
      }
      if (i === 13) editNote("endnote");
      if (i === 14)
        ask(
          "Special symbol",
          select("symbol", "Symbol", [..."ΔθπλμΩαβγσ∑∫∞√≈±≤≥→°"]),
          (d) => cmd().insertContent(d.symbol).run(),
        );
      if (i === 15) cmd().setHorizontalRule().run();
      if (i === 16)
        ask(
          "Find and replace",
          field("find", "Find text", "", "text", "required") +
            field("replace", "Replace with"),
          (d) => {
            const tr = editor.state.tr,
              changes = [];
            editor.state.doc.descendants((node, pos) => {
              if (node.isText && node.text.includes(d.find))
                changes.push([pos, node]);
            });
            for (let [pos, node] of changes.reverse()) {
              let txt = node.text.replaceAll(d.find, () => d.replace);
              tr.insertText(txt, pos, pos + node.nodeSize);
            }
            editor.view.dispatch(tr);
            if (!changes.length)
              throw Error("No matches in a single text run.");
          },
          "Replace all",
        );
    }),
  );
}
async function loadImport() {
  ask(
    "Import a working copy",
    "<p>Extract text and tables, including DOCX grids nested up to four levels. Layout, unsupported equations, media and comments can be lost. Select a language for up to eight scanned pages per PDF. Check symbols and numbers. Keep your original.</p>" +
      field(
        "file",
        "File up to 4.5 MB",
        "",
        "file",
        'required accept=".docx,.pdf,.pptx,.md,.html,.txt,.csv,.xlsx"',
      ) +
      scanField("scanLanguage") +
      select("mode", "Placement", ["Append", "Replace"]),
    async (d, f) => {
      const a = await convert(f.elements.file.files[0], d.scanLanguage);
      let report = $("#importNotice");
      if (!report) {
        report = document.createElement("p");
        report.id = "importNotice";
        report.className = "hint noprint";
        report.setAttribute("role", "status");
        $(".desk").before(report);
      }
      report.textContent = [
        a.ocr?.length
          ? scanLabel(a) +
            " OCR on pages " +
            a.ocr
              .map(
                (x) =>
                  x.page +
                  " (" +
                  (x.recognized ? x.confidence + "/100" : "no text") +
                  ")",
              )
              .join(", ") +
            ". Check all detected text and numbers."
          : "",
        ...(a.warnings || []),
      ]
        .filter(Boolean)
        .join(" ");
      report.hidden = !report.textContent;
      if (!slides && d.mode === "Replace" && a.layout) {
        for (const key of [
          "font",
          "size",
          "spacing",
          "header",
          "footer",
          "paper",
          "evenPages",
        ])
          if (a.layout[key] != null) layout[key] = a.layout[key];
        layout.sections = a.layout.sections || [];
        if (a.margin >= 10 && a.margin <= 40) layout.margin = a.margin;
        apply();
      }
      if (slides && a.slides) {
        snapshot();
        if (d.mode === "Replace" && a.layout?.deckTheme) {
          layout.deckTheme = a.layout.deckTheme;
          layout.header = a.layout.header || "";
          layout.footer = a.layout.footer || "";
        }
        const incomingSlides = a.slides.map((s) => ({
          ...s,
          id: crypto.randomUUID(),
        }));
        deck = identifySlides(
          d.mode === "Replace" ? incomingSlides : deck.concat(incomingSlides),
        );
        go(0, false);
      } else if (d.mode === "Replace")
        editor.commands.setContent(clean(a.html));
      else editor.chain().focus("end").insertContent(clean(a.html)).run();
      changed();
    },
    "Import",
  );
}
function deckField(value, index, count) {
  return String(value || "")
    .replaceAll("{page}", index + 1)
    .replaceAll("{pages}", count)
    .replaceAll("{title}", () => title());
}
function styleDeck(container, slide) {
  container.dataset.master = slide.master || layout.master || "Lecture";
  container.dataset.palette = layout.deckTheme || "Forest";
}
async function printDeck(pages) {
  const host = $("#print");
  const css = document.createElement("style");
  css.textContent = "@page deckSheet{size: 320mm 180mm; margin: 0}";
  host.replaceChildren(css);
  // Build independent pages so that printing never changes the active slide
  // or broadcasts the traversal as collaborative editing.
  for (const [index, slide] of pages.entries()) {
    const panel = document.createElement("section");
    panel.className = "slideprint";
    styleDeck(panel, slide);
    const field = (text) => deckField(text, index, pages.length);
    const body = document.createElement("div");
    body.className = "tiptap";
    body.innerHTML = clean(slide.html);
    for (const tag of body.querySelectorAll("[data-latex]")) {
      const code = tag.dataset.latex;
      try {
        katex.render(code, tag, {
          throwOnError: true,
          displayMode: tag.dataset.type === "block-math",
          maxSize: 10,
          trust: false,
        });
      } catch {
        tag.textContent = code;
      }
    }
    const heading = document.createElement("small");
    const footer = document.createElement("small");
    heading.textContent = field(layout.header);
    footer.textContent = field(layout.footer);
    panel.append(heading, body, footer);
    host.append(panel);
  }
  host.classList.add("preparingDeck");
  try {
    await Promise.all(
      [...host.querySelectorAll("img")].map((img) => img.decode()),
    );
    await document.fonts.ready;
    const excess = [...host.querySelectorAll(".slideprint")].flatMap((s, i) =>
      s.scrollHeight > s.clientHeight + 1 ||
      s.scrollWidth > s.clientWidth + 1 ||
      [...s.querySelectorAll("table,pre,.katex-display")].some(
        (el) => el.scrollWidth > el.clientWidth + 1,
      )
        ? [i + 1]
        : [],
    );
    if (excess.length)
      throw Error(
        "Split long content before printing. Review slide " +
          excess.join(", ") +
          ".",
      );
  } catch (err) {
    host.replaceChildren();
    throw Error(
      err.name === "EncodingError"
        ? "An image could not be loaded. Replace it before printing."
        : err.message,
    );
  } finally {
    host.classList.remove("preparingDeck");
  }
  window.addEventListener("afterprint", () => host.replaceChildren(), {
    once: true,
  });
  window.print();
}
async function exportFile() {
  let body = snapshot();
  const bundle = !slides && user && plans[user.benefit]?.research_export;
  modal(
    "Export a copy",
    '<p>Use print preview to save a PDF. Word and PowerPoint support fractions, indexed roots, scripts, bounded matrices, accents and operators with explicitly braced operands. Check the equations after export. Unsupported TeX and slide title or table equations use source text. Review layout before submitting. Word preserves bounded nested tables; use Word rather than PowerPoint for nested grids. PowerPoint splits long slides, images and tables across slides. Notes stay on the first part. The exported deck can have up to 120 slides.</p><div class="actions">' +
      (slides
        ? ["pptx", "pdf"]
        : ["docx", "pdf", "md", "txt", "html", ...(bundle ? ["zip"] : [])]
      )
        .map(
          (v) =>
            '<button data-export="' +
            v +
            '">' +
            (v === "zip" ? "Research bundle (ZIP)" : v.toUpperCase()) +
            "</button>",
        )
        .join("") +
      "</div>" +
      (bundle
        ? "<p>One conversion creates an editable Word report, Markdown copy, linked sources, extracted tables and a checksum manifest. Review sensitive data before sharing.</p>"
        : ""),
  );
  all("[data-export]").forEach((b) =>
    on(b, async () => {
      const format = b.dataset.export;
      if (format === "pdf") {
        dialog.close();
        if (slides) {
          await printDeck(body.slides);
          return;
        }
        await (await import("./pagination.js")).paginate(layout);
        return;
        return;
      }
      let blob =
        format === "txt"
          ? [
              editor.getText(),
              ...["footnote", "endnote"].map((k) => {
                const lines = all('.tiptap [data-academic="' + k + '"]').map(
                  (x) => x.textContent + ". " + x.dataset.note,
                );
                return lines.length
                  ? "\n" +
                      (k === "footnote" ? "Footnotes" : "Endnotes") +
                      "\n" +
                      lines.join("\n")
                  : "";
              }),
            ]
              .join("\n")
              .trimEnd()
          : await api(
              "convert",
              { action: "export", format, title: title(), ...body },
              true,
            );
      download(title() + "." + format, blob);
      dialog.close();
    }),
  );
}
function go(i, remember = true) {
  if (remember) snapshot();
  active = i;
  editor.commands.setContent(clean(deck[i].html), { emitUpdate: false });
  // Undo must never restore another slide, including after a peer update.
  editor.view.updateState(
    EditorState.create({
      doc: editor.state.doc,
      plugins: editor.state.plugins,
    }),
  );
  $("#notes").value = deck[i].notes || "";
  styleDeck($(".sheet"), deck[i]);
  slideList(i);
  update();
}
function slideList(i) {
  $("#slides").innerHTML = deck
    .map(
      (s, j) =>
        '<button class="' +
        (i === j ? "active" : "") +
        '" data-slide="' +
        j +
        '">Slide ' +
        (j + 1) +
        "</button>",
    )
    .join("");
  all("[data-slide]").forEach((b, j) => (b.onclick = () => go(j)));
}
async function share() {
  if (!file || shared) return toast("Save to your own account first.");
  const display = (token) =>
    token
      ? '<label>Anyone with this link has the selected access<input readonly value="' +
        location.origin +
        "/shared/#" +
        e(token) +
        '"></label>'
      : "Private";
  modal(
    slides ? "Share presentation" : "Share document",
    form(
      "shareForm",
      select(
        "access",
        "Permission",
        ["private", "view", "comment", "edit"],
        file.mode,
      ) +
        (slides
          ? "<p>Anyone with access can read the speaker notes. Edit different slides together. Changes to the same slide text may need review.</p>"
          : "") +
        "<p>Changing access replaces the previous link. Choose Private to revoke it. Writing requires sign-in.</p>",
      "Apply permission",
    ) +
      '<div id="linkResult">' +
      display(file.link) +
      "</div>",
  );
  submit("#shareForm", async (d) => {
    await save();
    if (lostAccess || busy || dirty)
      throw Error(
        "Save your changes or reopen the shared document before changing access.",
      );
    // A slow permission response can arrive after an old poll observes the
    // newly private file. Drain writes and stop polling before rotating.
    live?.stop();
    let x;
    try {
      x = await files("share", { id, ...d, revision: file.revision });
    } catch (error) {
      pauseSharedDraft(
        "Could not confirm sharing permissions. Reopen this file to check its access.",
      );
      throw error;
    }
    file.link = x.link;
    file.mode = d.access;
    await beginLive();
    $("#linkResult").innerHTML = display(x.link);
  });
}
function versionText(body) {
  const fragment = document.createElement("template");
  const pages = Array.isArray(body.slides) ? body.slides : [body];
  const blocks = [];
  let count = 0;
  for (const item of pages) {
    fragment.innerHTML = clean(item.html || "");
    for (const el of fragment.content.querySelectorAll("img"))
      el.replaceWith("[Figure: " + (el.alt || "no description") + "]");
    for (const el of fragment.content.querySelectorAll(
      "p,h1,h2,h3,h4,h5,h6,li,br,tr,td",
    ))
      el.append(" ");
    const text = fragment.content.textContent.trim().replace(/\s+/gu, " ");
    if (text) blocks.push(text);
    if (item.notes) blocks.push("Notes · " + item.notes);
    count += text ? text.split(/\s+/u).length : 0;
  }
  return {
    text: blocks.join("\n"),
    stats:
      count +
      " preview words · " +
      (body.refs?.length || 0) +
      " sources" +
      (slides ? " · " + pages.length + " slides" : ""),
  };
}
function comparison(current, previous) {
  const a = versionText(current),
    b = versionText(previous);
  // Delimit the first changed span and stop before the common suffix.
  // Multiple disjoint changes may include unchanged words inside the span.
  let start = 0,
    end = 0;
  const limit = Math.min(a.text.length, b.text.length);
  while (start < limit && a.text[start] === b.text[start]) start++;
  while (end < limit - start && a.text.at(-1 - end) === b.text.at(-1 - end))
    end++;
  const different = a.text !== b.text;
  function preview({ text, stats }) {
    const offset = different ? Math.max(0, start - 45) : 0;
    const last = different ? text.length - end : 0;
    const span = text.slice(start, Math.min(start + 200, last));
    const snippet = different
      ? (offset ? "…" : "") +
        e(text.slice(offset, start)) +
        (span ? "<mark>" + e(span) + "</mark>" : "") +
        (last - start > 200
          ? "…"
          : e(text.slice(last, last + 45)) +
            (text.length > last + 45 ? "…" : ""))
      : e(text.slice(0, 160)) + (text.length > 160 ? "…" : "");
    return (
      "<small>" +
      stats +
      "</small>" +
      '<p tabindex="0">' +
      (snippet || "No preview text.") +
      "</p>"
    );
  }
  return [
    preview(a),
    preview(b),
    different
      ? "Text around the first change. Layout and media are omitted."
      : "Preview text matches. Layout, sources or media may differ.",
  ];
}
async function historyList() {
  if (!id || shared) return toast("Save a version in your workspace first.");
  const { items } = await files("history", { id });
  modal(
    "Version history",
    "<p>Up to 20 previous saves. Review a version before restoring it.</p>" +
      (items
        .map(
          (v) =>
            '<div class="bar item"><div class="grow"><strong>' +
            e(v.title) +
            "</strong><br><small>" +
            e(new Date(v.created).toLocaleString()) +
            '</small></div><button data-version="' +
            v.number +
            '">Review v' +
            v.number +
            "</button></div>",
        )
        .join("") || "<p>Earlier versions appear after the next save.</p>"),
  );
  for (const button of all("[data-version]"))
    on(button, async () => {
      const number = Number(button.dataset.version);
      const old = await files("version", { id, number });
      if (!dialog.open || !button.isConnected) return;
      const revision = file.revision;
      const safe = !dirty && !busy && !live && !lostAccess;
      const [currentPreview, oldPreview, note] = comparison(
        snapshot(),
        old.body,
      );
      modal(
        "Review version " + number,
        '<div class="versionCompare"><section><h3>Current · v' +
          revision +
          "</h3><strong>" +
          e(title()) +
          "</strong>" +
          currentPreview +
          "</section><section><h3>Saved · v" +
          number +
          "</h3><strong>" +
          e(old.title) +
          "</strong>" +
          oldPreview +
          "</section></div>" +
          "<p>" +
          note +
          " Private copies exclude links and comments.</p>" +
          (safe
            ? "<p>Restoring keeps this draft in history and updates shared views.</p>"
            : "<p>Save pending changes and end shared editing to restore in place. You can still make a private copy.</p>") +
          '<div class="actions"><button id="backHistory">Back</button><button id="copyVersion">Private copy</button>' +
          (safe
            ? '<button class="primary" id="applyVersion">Restore v' +
              number +
              "</button>"
            : "") +
          "</div>",
      );
      dialog.scrollTop = 0;
      on("#backHistory", historyList);
      const execute = async (copy) => {
        if (
          !copy &&
          (dirty || busy || live || lostAccess || file.revision !== revision)
        )
          throw Error("The draft changed. Save and review again.");
        const controls = all("dialog button");
        controls.forEach((b) => (b.disabled = true));
        const prevent = (ev) => ev.preventDefault();
        dialog.addEventListener("cancel", prevent);
        try {
          const saved = await files(copy ? "copy_version" : "restore_version", {
            id,
            number,
            revision,
            expectedTitle: file.title,
          });
          if (copy) {
            modal(
              "Private copy saved",
              "<p>" +
                e(saved.title) +
                '</p><p>The current file is unchanged.</p><a class="btn primary" id="openRecovered" href="' +
                e(openFile(saved)) +
                '" target="_blank" rel="noopener">Open copy in a new tab</a>',
            );
            $("#openRecovered").focus();
          } else {
            Object.assign(file, saved);
            $("#title").value = saved.title;
            load(old.body);
            $("#saved").textContent = "Restored · v" + saved.revision;
            dialog.close();
            toast(
              "Restored v" +
                number +
                ". The previous draft is in version history.",
            );
          }
        } finally {
          controls.forEach((b) => (b.disabled = false));
          dialog.removeEventListener("cancel", prevent);
        }
      };
      on("#copyVersion", () => execute(true));
      on("#applyVersion", () => execute(false));
    });
}

async function comments() {
  if (!file) return toast("Save a document first.");
  const { comments: entries, access } = await files("get", key());
  const canWrite = user && access !== "view";
  const byId = new Map(entries.map((c) => [c.id, c]));
  const children = new Map();
  for (const c of entries) {
    const key = byId.has(c.parent) ? c.parent : null;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(c);
  }
  const threads = [];
  for (const root of children.get(null) || []) {
    const stack = [root];
    const rows = [];
    // Bound visual indentation and avoid recursion on long conversations.
    while (stack.length) {
      const c = stack.pop(),
        parent = byId.get(c.parent);
      rows.push(
        '<article class="item feedbackEntry' +
          (parent ? " replyEntry" : "") +
          '">' +
          '<div class="bar"><strong>' +
          e(c.name) +
          "</strong>" +
          (canWrite
            ? '<button type="button" data-reply="' +
              e(c.id) +
              '" aria-label="Reply to ' +
              e(c.name) +
              '">Reply</button>'
            : "") +
          "</div>" +
          (parent
            ? "<small>In reply to " +
              e(parent.name) +
              " · " +
              e(parent.text.slice(0, 66)) +
              (parent.text.length > 66 ? "…" : "") +
              "</small>"
            : "") +
          "<p>" +
          e(c.text) +
          "</p></article>",
      );
      const replies = children.get(c.id) || [];
      for (let i = replies.length - 1; i >= 0; i--) stack.push(replies[i]);
    }
    threads.push(
      '<section class="discussion" aria-label="Thread by ' +
        e(root.name) +
        '">' +
        rows.join("") +
        "</section>",
    );
  }
  modal(
    "Comments",
    (threads.join("") || "<p>No comments yet.</p>") +
      (canWrite
        ? form(
            "comment",
            select("parent", "Thread", [
              ["", "New comment"],
              ...entries.map((c) => [
                c.id,
                c.name + " · " + c.text.slice(0, 40),
              ]),
            ]) +
              field(
                "text",
                "Feedback or suggestion",
                "",
                "area",
                'required maxlength="4000"',
              ),
            "Post comment",
          )
        : "<p>Read-only session</p>"),
  );
  for (const button of all("dialog [data-reply]"))
    on(button, () => {
      $("#comment [name=parent]").value = button.dataset.reply;
      $("#comment [name=text]").focus();
    });
  submit("#comment", async (d) => {
    await files("comment", { ...key(), ...d });
    await comments();
  });
}
function load(body) {
  layout = {
    ...defaults,
    ...(body.layout || readJSON("layout", {})),
  };
  refs = body.refs || [];
  reviewRules = body.rules || { headings: page.sections?.join("\n") || "" };
  if (slides) {
    deck = identifySlides(
      body.slides || [
        { html: body.html || "<h1>Presentation title</h1><p></p>", notes: "" },
      ],
    );
    go(0, false);
  } else
    editor.commands.setContent(clean(body.html || "<p></p>"), {
      emitUpdate: false,
    });
  apply();
  update();
}
export async function start() {
  if (page.type === "equation") {
    app.innerHTML =
      '<button class="primary" id="mathButton">Open equation editor</button>';
    on("#mathButton", () => startMath());
    startMath();
    return;
  }
  cacheKey = "draft-" + (user?.id || "guest") + page.path;
  if (user && !shared && !slides && query.has("assignment")) {
    try {
      assignment = await api("classes", {action:"brief", task:query.get("assignment")});
      cacheKey += "-task-" + assignment.id;
    } catch (error) {
      if (!id) throw error;
      toast("Assignment unavailable. Your saved document is still editable.");
    }
  }
  if (shared) {
    // A second /shared/#… link can be a same-document navigation. Never
    // display or save the old draft under a different sharing capability.
    window.addEventListener("hashchange", () => {
      if (location.hash.slice(1) === link) return;
      if (dirty || busy || editor?.view.composing) {
        history.replaceState(
          null,
          "",
          location.pathname + location.search + "#" + link,
        );
        toast("Finish saving this draft before opening another shared file.");
        return;
      }
      location.reload();
    });
  }
  if (shared || id) file = await files("get", key());
  if (
    file &&
    !shared &&
    !(slides
      ? file.kind === "slides"
      : ["template", "document"].includes(file.kind))
  )
    throw Error("Use the matching tool to open this file.");
  let incoming = assignment && !query.has("fromLab") ? null : take(),
    cached =
      !file && !query.has("new")
        ? readJSON(cacheKey, null)
        : null;
  if (assignment && incoming) {
    if (incoming.assignment !== assignment.id) incoming = null;
    else incoming.rules = assignment.rules;
  }
  let doc =
    file || (incoming ? { body: incoming, title: incoming.title } : cached);
  if (!doc && assignment) {
    const headings = String(assignment.rules.headings || "").split(/\r?\n/).map(v => v.trim()).filter(Boolean);
    doc = { title: assignment.title, body: {
      html: "<h1>" + e(assignment.title) + "</h1>" +
        (headings.map(h => "<h2>" + e(h) + "</h2><p></p>").join("") || "<p></p>"),
      rules: assignment.rules,
    }};
  }
  if (!doc)
    doc = {
      title: page.sections ? page.title.replace(" Template", "") : "Untitled",
      body: {
        html: page.sections
          ? "<h1>" +
            e(page.title.replace(" Template", "")) +
            "</h1>" +
            page.sections.map((x) => "<h2>" + e(x) + "</h2><p></p>").join("")
          : "",
      },
    };
  if (shared && file.kind === "slides") {
    slides = true;
    document.body.classList.add("slides");
    $(".page-title h1").textContent = "Shared presentation";
    $(".page-title p").textContent =
      user && file.access === "edit"
        ? "Collaborate on slides and speaker notes. Use Present for an audience view."
        : "Browse slides and speaker notes. Present hides the notes.";
  }
  if (shared && !slides && file.kind !== "document" && file.kind !== "template")
    throw Error("This share type is not supported.");
  const read = shared && (!user || file.access !== "edit");
  // Avoid exposing an editable document before collaboration is available.
  // A slow chunk fetch used to let the first input become the sync baseline.
  if (user && file?.mode === "edit")
    await (slides ? import("./deck-live.js") : import("./live.js"));
  app.innerHTML = `<div class="bar noprint"><input aria-label="File title" id="title" class="titleInput" value="${e(doc.title)}" ${read ? "readonly" : ""}><small id="saved"></small><small id="count"></small><div class="actions"><button id="comments">Comments</button>${shared ? '<button id="reportLink">Report</button>' : ""}${user && !slides ? '<button id="copyDoc">Make a copy</button>' : ""}${!shared ? icon("Share2", "Share") + icon("History", "History") : ""}${!read ? '<button id="save">Save</button>' : ""}${slides ? "" : '<button id="previewPages">Preview</button>'}${user?.role === "teacher" && !slides && !shared && (!file || file.kind === "document") ? '<button id="prepareAssignment">Use in class</button>' : ""}<button id="export">Export</button>${slides ? '<button id="present" class="primary">Present</button>' : '<button id="check" class="primary">Check work</button>'}</div></div>
 <div class="toolbar noprint" ${read ? "hidden" : ""}>${icon("Undo2", "Undo")}${icon("Redo2", "Redo")}<select id="heading" aria-label="Paragraph style">${options(["Paragraph", "Heading 1", "Heading 2", "Heading 3"])}</select>${icon("Bold", "Bold")}${icon("Italic", "Italic")}${icon("Underline", "Underline")}<select id="align" aria-label="Text alignment">${options(["left", "center", "right", "justify"])}</select><button id="insert">Insert</button><button id="layoutBtn">Layout</button><button id="correctStyle">Format</button><button id="cite">Citations</button><button id="import">Import</button>${icon("Columns2", "Toggle outline")}${icon("Maximize", "Fullscreen")}</div>
 <div class="desk"><aside>${slides ? '<div id="slides"></div><button id="addSlide">+ Add slide</button><button id="up">Move earlier</button><button id="down">Move later</button><button id="remove">Delete slide</button>' : ""}<h3>Outline</h3><div id="outline"></div>${!read && !slides ? '<details id="sourceShelf"><summary>Sources · <span id="sourceTotal"></span></summary><input id="findSource" type="search" autocomplete="off" aria-label="Filter sources" placeholder="Title or author"><div id="sources"></div><button type="button" id="manageSources">Manage citations</button></details>' : ""}</aside><div class="stage"><div class="sheet"><small id="head"></small><div id="paper"></div><ol id="bottomNotes" class="pageNotes"></ol><div id="endNotes"></div><small id="foot"></small></div>${slides ? '<label class="notes">Speaker notes<textarea id="notes"></textarea></label>' : ""}</div></div><div id="print"></div>`;
  const tracking = suggestions();
  editor = new Editor({
    element: $("#paper"),
    editable: !read,
    extensions: [
      Field,
      Anchor,
      StarterKit.configure({ codeBlock: false, link: { openOnClick: false } }),
      TableKit,
      Image.extend({
        addAttributes() {
          return {
            ...this.parent(),
            plot: {
              default: null,
              parseHTML: (el) => el.getAttribute("data-plot"),
              renderHTML: ({ plot }) => plot ? { "data-plot": plot } : {},
            },
          };
        },
      }).configure({ allowBase64: true }),
      Mathematics.configure({
        katexOptions: { throwOnError: false, maxSize: 10 },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyleKit,
      CodeBlock.configure({ lowlight: createLowlight(common) }),
    ],
    editorProps: {
      ...(slides || read ? {} : tracking.props),
      attributes: {
        "aria-label": "Document body",
        role: "textbox",
        "aria-multiline": "true",
        "aria-readonly": String(read),
      },
    },
    onUpdate: changed,
    onSelectionUpdate: ({ editor: ed }) => {
      for (let k of ["Bold", "Italic", "Underline"])
        $("#" + k).classList.toggle("active", ed.isActive(k.toLowerCase()));
      $("#heading").selectedIndex = ed.getAttributes("heading").level || 0;
    },
  });
  if (!slides && !read) {
    const track = document.createElement("button");
    track.id = "trackText";
    track.textContent = "Track text";
    track.setAttribute("aria-pressed", "false");
    $(".toolbar").append(track);
    const hint = document.createElement("div");
    hint.id = "suggestHelp";
    hint.className = "hint noprint";
    hint.hidden = true;
    hint.innerHTML =
      'Tracking plain text within a paragraph. Formatting, composition input and structural edits are direct. <button id="reviewText">Review changes</button>';
    $(".toolbar").after(hint);
    on(track, () => tracking.toggle(track, editor));
    on("#reviewText", reviewChanges);
  }
  load(doc.body);
  $("#saved").textContent = file
    ? file.access + " · v" + file.revision
    : cached
      ? "Recovered local draft"
      : "Local draft";
  if (incoming && cached?.body.html && incoming.insert && !file) {
    modal(
      "Start a report or append?",
      '<p>A draft is saved on this device.</p><button id="append">Append to draft</button> <button id="fresh">Use new report</button>',
    );
    on("#append", () => {
      $("#title").value = cached.title;
      load(cached.body);
      editor.chain().focus("end").insertContent(clean(incoming.html)).run();
      dialog.close();
    });
    on("#fresh", () => {
      changed();
      dialog.close();
    });
  } else if (incoming) changed();
  on("#title", changed, "input");
  if (slides && read) {
    $("#notes").readOnly = true;
    for (const b of all("#addSlide,#up,#down,#remove")) b.hidden = true;
  }
  on("#notes", changed, "input");
  for (let [id, command] of Object.entries({
    Undo2: "undo",
    Redo2: "redo",
    Bold: "toggleBold",
    Italic: "toggleItalic",
    Underline: "toggleUnderline",
  }))
    on("#" + id, () => {
      // Return focus before the click finishes. Deferring it to the next
      // frame can send the first keystroke after undo to the toolbar.
      if (!editor.isEditable) return;
      editor.view.focus();
      editor.commands[command]();
    });
  on(
    "#heading",
    (ev) => {
      let level = ev.target.selectedIndex;
      level
        ? editor.chain().focus().setHeading({ level }).run()
        : editor.chain().focus().setParagraph().run();
    },
    "change",
  );
  on(
    "#align",
    (ev) => editor.chain().focus().setTextAlign(ev.target.value).run(),
    "change",
  );
  on("#previewPages", async () =>
    (await import("./pagination.js")).paginate(layout),
  );
  on("#paper", (ev) => jump(editor, ev));
  on("#insert", insertMenu);
  on("#layoutBtn", format);
  on("#correctStyle", async () =>
    (await import("./builders.js")).corrections(editor),
  );
  on("#import", loadImport);
  on("#export", exportFile);
  on("#save", () => save(true));
  if (assignment) {
    const panel = document.createElement("section");
    panel.className = "panel assignmentBrief noprint";
    const previous = assignment.previous;
    panel.innerHTML = '<div class="bar"><strong>' + e(assignment.title) +
      '</strong><button class="primary" id="checkAssignment">Save and review for submission</button></div>' +
      '<details' + (previous?.status === "revision" ? " open" : "") +
      '><summary>Instructions and feedback · Due ' + e(new Date(assignment.due).toLocaleString()) + '</summary>' +
      '<p class="feedbackText">' + e(assignment.instructions) + '</p>' +
      (previous?.feedback ? '<h3>Feedback on attempt ' + previous.attempt +
        '</h3><p class="feedbackText">' + e(previous.feedback) + '</p>' : "") +
      '<ul>' + assignment.rubric.map((row,i) =>
        '<li><strong>' + e(row.label) + " · " + e(row.max) + '</strong> ' +
        e(row.levels) + (previous?.notes?.[i] ? '<p class="feedbackText">' +
          e(previous.notes[i]) + '</p>' : "") + '</li>').join("") + '</ul></details>';
    app.prepend(panel);
    on("#checkAssignment", async ev => {
      const button = ev.currentTarget;
      if (busy || lostAccess) return toast("Wait for the save to finish or check your access.");
      button.disabled = true;
      try {
        if (!file || dirty) await save(true);
        if (!file || dirty || busy || lostAccess) return toast("Finish saving before reviewing your submission.");
        location.assign("/classes/?work=" + encodeURIComponent(file.id) + "#assignment-" + assignment.id);
      } finally { button.disabled = false; }
    });
  }
  on("#prepareAssignment", async () => {
    if (busy || lostAccess)
      return toast("Wait for the latest save or check your access.");
    if (!file || dirty) await save(true);
    if (!file || dirty || busy || lostAccess)
      return toast("Save your document before using it in class.");
    location.assign("/classes/?material=" + encodeURIComponent(file.id));
  });
  on("#Share2", share);
  on("#History", historyList);
  on("#comments", comments);
  if (shared)
    on("#reportLink", () =>
      ask(
        "Report this shared document",
        "<p>Staff receive the file identifier and your explanation. Omit private coursework and share links.</p>" +
          select("topic", "Reason", [
            "Harassment",
            "Private information",
            "Academic misconduct",
            "Other concern",
          ]) +
          field("email", "Contact email", "", "email", "required") +
          field(
            "details",
            "What happened?",
            "",
            "area",
            'required maxlength="4000"',
          ),
        async (d) => {
          await api("contact", { ...d, report: link });
          $("#saved").textContent = "Report received for staff review.";
        },
        "Send report",
      ),
    );
  if (user?.role === "teacher" && !slides && !shared) {
    $("#copyDoc").insertAdjacentHTML(
      "afterend",
      '<button id="publishTemplate">Publish template</button>',
    );
    on("#publishTemplate", async () => {
      if (busy || lostAccess)
        throw Error("Wait for access and saving to finish.");
      if (!file || dirty) await save(true);
      if (!file || busy || dirty || lostAccess)
        throw Error("Save your latest changes first.");
      const source = { id: file.id, revision: file.revision };
      const preview = await files("preview_template", source);
      ask(
        "Publish a classroom template",
        field(
          "title",
          "Template name",
          title().slice(0, 183) + " • Template",
          "text",
          'required maxlength="200"',
        ) +
          "<p>Anyone with the link can read and keep a copy. Your original stays separate. Review the text, images and links below for private information.</p>" +
          "<small>Comments, source records, page settings and editing history stay with the original. Linked fields become static text.</small>" +
          '<div class="panel" style="overflow:auto;max-height:35vh" id="templatePreview">' +
          clean(preview.html) +
          "</div>",
        async ({ title }) => {
          if (dirty || busy || lostAccess || file.revision !== source.revision)
            throw Error("This document changed. Preview it again.");
          const copy = await files("publish_template", { ...source, title });
          const url = location.origin + "/shared/#" + copy.link;
          modal(
            "Template ready",
            '<label>Read-only link<input id="templateLink" readonly value="' +
              e(url) +
              '"></label>' +
              '<button id="copyTemplateLink">Copy link</button><p>To stop new copies, open the published template and set Share to Private. Existing copies remain available to their owners.</p>' +
              '<a id="manageTemplate" href="' +
              e(openFile(copy)) +
              '">Open published template</a>',
          );
          on("#copyTemplateLink", async () => {
            $("#templateLink").select();
            try {
              await navigator.clipboard.writeText(url);
              $("#copyTemplateLink").textContent = "Link copied";
            } catch {
              toast(
                "Link selected. Copy it with your keyboard or device menu.",
              );
            }
          });
        },
        "Publish read-only copy",
      );
    });
  }
  if (shared && file.kind === "template" && file.access === "view") {
    if (user) {
      $("#copyDoc").textContent = "Use template";
      on("#copyDoc", () =>
        ask(
          "Start a private document",
          field(
            "title",
            "Document name",
            title().slice(0, 180) + " • Copy",
            "text",
            'required maxlength="200"',
          ) +
            "<p>Only you can see your new document until you choose to share it.</p>",
          async ({ title }) => {
            const copy = await files("use_template", {
              link,
              revision: file.revision,
              title,
            });
            location.assign(openFile(copy));
          },
          "Create my copy",
        ),
      );
    } else {
      $("#saved").textContent =
        "Sign in and reopen this link to make a private copy.";
    }
  } else {
    on("#copyDoc", () =>
      ask(
        "Save a separate copy",
        field(
          "title",
          "Name",
          title().slice(0, 180) + " • Copy",
          "text",
          'required maxlength="200"',
        ) +
          select("kind", "Type", [
            ["document", "Document"],
            ["template", "Reusable template"],
          ]),
        async (d) => {
          await files("create", { ...d, body: snapshot() });
          dialog.close();
          toast("Saved in your workspace");
        },
        "Save copy",
      ),
    );
  }
  $("#Columns2").setAttribute("aria-expanded", "true");
  on("#Columns2", () => {
    const hidden = $(".desk").classList.toggle("focus");
    $("#Columns2").setAttribute("aria-expanded", String(!hidden));
  });
  on("#manageSources", () => $("#cite").click());
  on(
    "#findSource",
    (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      for (const entry of all(".sourceEntry"))
        entry.hidden = !entry.textContent.toLowerCase().includes(q);
    },
    "input",
  );
  on("#Maximize", () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : app.requestFullscreen(),
  );
  await beginLive();
  if (!read && user && file && !live && !rescueKey) offerRescue();
  window.addEventListener("online", () => {
    if (user && file && dirty && !busy && !live && !lostAccess && !read)
      save().catch(err => toast(err.message));
  });
  window.addEventListener("pagehide", saveRescue);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveRescue();
  });
  if (file) {
    setInterval(async () => {
      if (
        live ||
        lostAccess ||
        document.hidden ||
        busy ||
        dirty ||
        dialog.open ||
        editor.isFocused
      )
        return;
      try {
        const remote = await files("head", key());
        if (remote.revision > file.revision) {
          const latest = await files("get", key());
          if (dirty || busy || editor.isFocused) return;
          file = latest;
          $("#title").value = latest.title;
          load(latest.body);
          $("#saved").textContent = "Updated · v" + latest.revision;
        }
      } catch {
        $("#saved").textContent = "Check access or connection";
      }
    }, 15000);
  }
  if (page.sections) {
    const button = document.createElement("button");
    button.id = "templateGuide";
    button.textContent = "Writing guide";
    $(".toolbar").append(button);
    const build = document.createElement("button");
    build.id = "buildSection";
    build.textContent = "Build section";
    $(".toolbar").append(build);
    on(build, async () => (await import("./builders.js")).builder(editor));
    on(button, async () => (await import("./template-guide.js")).guide(editor));
  }
  on("#check", async () => {
    if (busy)
      return toast(
        "Saving your last change. Open the checker once it finishes.",
      );
    await save();
    if (dirty || busy)
      return toast("Save the latest change before opening the checker.");
    transfer(
      {
        ...snapshot(),
        title: title(),
        back: location.pathname + location.search + location.hash,
      },
      "/tools/assignment-requirement-checker/",
    );
  });
  on("#cite", async () => {
    const panel = await import("./refs.js");
    panel.panel(
      refs,
      (html, id, style, labels) => {
        layout.citationStyle = style;
        if (id) insertField(editor, "citation", labels.get(id), id);
        refreshFields(editor, labels);
        if (html?.startsWith("<h2>References</h2>")) {
          if ($(".tiptap [data-academic=bibliography]")) {
            changed();
            return;
          }
          html =
            '<h2>References</h2><p><span data-academic="bibliography">' +
            e(labels.get("bib")) +
            "</span></p>";
          let target = null;
          editor.state.doc.forEach((node, pos) => {
            if (
              node.type.name === "heading" &&
              node.textContent.trim() === "References"
            )
              target = pos + node.nodeSize;
          });
          if (target !== null)
            editor
              .chain()
              .focus()
              .insertContentAt(target, html.slice("<h2>References</h2>".length))
              .run();
          else editor.chain().focus("end").insertContent(html).run();
        } else if (html) editor.chain().focus().insertContent(html).run();
        changed();
      },
      layout.citationStyle,
    );
  });
  on("#addSlide", () => {
    snapshot();
    if (deck.length >= 120)
      return toast("A deck can contain up to 120 slides.");
    deck.push({
      id: crypto.randomUUID(),
      html: "<h2>New slide</h2><p></p>",
      notes: "",
    });
    go(deck.length - 1, false);
    changed();
  });
  on("#remove", () => {
    if (deck.length > 1) {
      deck.splice(active, 1);
      go(0, false);
      changed();
    }
  });
  for (let [id, step] of [
    ["up", -1],
    ["down", 1],
  ])
    on("#" + id, () => {
      let i = active + step;
      if (!deck[i]) return;
      snapshot();
      [deck[i], deck[active]] = [deck[active], deck[i]];
      go(i, false);
      changed();
    });
  on("#present", () => {
    // Keep the editor and speaker notes outside the audience surface.
    const viewer = document.createElement("dialog");
    viewer.className = "presentation";
    viewer.setAttribute("aria-label", "Presentation");
    viewer.innerHTML =
      '<div class="audience"><article class="screen" aria-label="Slide" tabindex="0"></article><div class="actions"><button data-prev>Previous</button><span role="status"></span><button data-next>Next</button><button data-end>End</button></div></div>';
    document.body.append(viewer);
    const surface = viewer.firstElementChild;
    const screen = viewer.querySelector("article");
    const show = (i) => {
      if (!deck[i]) return;
      if (i !== active) go(i);
      const rendered = $(".stage .tiptap").cloneNode(true);
      rendered.removeAttribute("aria-label");
      rendered.removeAttribute("role");
      rendered.removeAttribute("tabindex");
      rendered.removeAttribute("aria-multiline");
      rendered.removeAttribute("aria-readonly");
      rendered.setAttribute("contenteditable", "false");
      rendered
        .querySelectorAll("[id]")
        .forEach((el) => el.removeAttribute("id"));
      styleDeck(screen, deck[i]);
      screen.replaceChildren(rendered);
      screen.scrollTop = 0;
      viewer.querySelector("[role=status]").textContent =
        "Slide " + (i + 1) + " of " + deck.length;
      viewer.querySelector("[data-prev]").disabled = i === 0;
      viewer.querySelector("[data-next]").disabled = i === deck.length - 1;
    };
    const end = () => {
      if (document.fullscreenElement === surface)
        document.exitFullscreen().catch(() => {});
      viewer.close();
    };
    viewer.onclose = () => {
      viewer.remove();
      $("#present").focus();
    };
    viewer.querySelector("[data-prev]").onclick = () => show(active - 1);
    viewer.querySelector("[data-next]").onclick = () => show(active + 1);
    viewer.querySelector("[data-end]").onclick = end;
    viewer.onkeydown = (ev) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) {
        ev.preventDefault();
        show(
          ev.key === "Home"
            ? 0
            : ev.key === "End"
              ? deck.length - 1
              : active + (ev.key === "ArrowRight" ? 1 : -1),
        );
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        end();
      }
    };
    viewer.showModal();
    show(active);
    screen.focus();
    // The modal works on phones that do not support element fullscreen.
    if (surface.requestFullscreen) surface.requestFullscreen().catch(() => {});
  });
  on(
    document,
    (ev) => {
      if (!read && (ev.metaKey || ev.ctrlKey) && ev.key === "s") {
        ev.preventDefault();
        save(true).catch((x) => toast(x.message));
      }
    },
    "keydown",
  );
  window.addEventListener("beforeunload", (ev) => {
    if ((dirty || busy) && !read) {
      ev.preventDefault();
      ev.returnValue = true;
    }
  });
  if (page.mode === "format") format();
}
