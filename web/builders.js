import { closeHistory } from "@tiptap/pm/history";
import {
  page,
  e,
  modal,
  form,
  field,
  select,
  submit,
  dialog,
  $,
  on,
  toast,
} from "./ui.js";
const schemas = {
  assignment: ["Question 1", "Question|Answer|Evidence"],
  "practical-journal": [
    "Observation table",
    "Trial|Measurement|Unit|Uncertainty",
  ],
  "lab-report": ["Results", "Independent variable|Response|Units|Uncertainty"],
  "mini-project": ["Test cases", "Test case|Input|Expected|Observed"],
  "engineering-project-report": [
    "Validation",
    "Requirement|Acceptance threshold|Result|Status",
  ],
  "internship-report": [
    "Weekly log",
    "Week|Activity|Contribution|Supervisor feedback",
  ],
  "research-paper": ["Methods", "Variable|Definition|Data source|Measurement"],
  dissertation: [
    "Research questions",
    "Research question|Evidence needed|Method|Limitations",
  ],
  thesis: ["Contribution", "Claim|Previous work|New evidence|Scope"],
  "seminar-report": ["Questions", "Question|Response|Follow-up"],
  "case-study": [
    "Evidence",
    "De-identified observation|Interpretation|Uncertainty",
  ],
  "literature-review": ["Themes", "Source|Study design|Finding|Limitation"],
  "research-proposal": ["Budget", "Item|Units|Unit cost"],
  "lecture-notes": ["Important terms", "Term|Definition|Worked example"],
  "question-paper": ["Section A • Short answers", "Question|Marks"],
  worksheet: ["Practice", "Prompt|Space for response|Self-check"],
  "lab-manual": ["Equipment", "Equipment|Quantity|Preparation"],
  "lesson-plan": ["Guided practice", "Activity|Minutes"],
  "progress-report": ["Assessment evidence", "Assessment|Score|Maximum"],
};
export function builder(ed) {
  const key = page.path.split("/")[2],
    [section, cols] = schemas[key],
    columns = cols.split("|");
  const quantitative =
    {
      "question-paper": [1],
      "research-proposal": [1, 2],
      "progress-report": [1, 2],
      "lesson-plan": [1],
    }[key] || [];
  modal(
    "Build " + section,
    form(
      "buildRows",
      "<p>" +
        e(page.example) +
        "</p>" +
        select("destination", "Insert after heading", page.sections, section) +
        '<div class="stack" id="entries"></div><button id="another" type="button">Add entry</button><output aria-live="polite" id="totals"></output>',
      "Insert editable table",
    ),
  );
  const entries = $("#entries");
  function add() {
    const row = document.createElement("fieldset");
    row.className = "stack item";
    row.innerHTML =
      columns
        .map((c, i) =>
          field(
            "data" + i,
            c,
            "",
            quantitative.includes(i) ? "number" : "text",
            quantitative.includes(i)
              ? 'required min="0" max="10000000" step=".01"'
              : 'maxlength="500"' + (i ? "" : " required"),
          ),
        )
        .join("") + '<button type="button">Remove entry</button>';
    entries.append(row);
    row.querySelector("button").onclick = () => {
      if (entries.children.length > 1) {
        row.remove();
        compute();
      } else toast("Keep at least one entry.");
    };
    row.querySelector("input").focus();
  }
  function values() {
    return [...entries.children].map((row) =>
      [...row.querySelectorAll("input")].map((x) => x.value),
    );
  }
  function compute() {
    if (!quantitative.length) return "";
    let total = 0,
      max = 0;
    for (const [, n, t] of values()) {
      total += key === "research-proposal" ? Number(n) * Number(t) : Number(n);
      max += Number(t || 0);
    }
    let label = {
      "lesson-plan": "Total minutes",
      "question-paper": "Total marks",
      "research-proposal": "Total estimated cost",
      "progress-report": "Score",
    }[key];
    return ($("#totals").textContent =
      label +
      " · " +
      Number(total.toFixed(2)) +
      (key === "progress-report"
        ? " / " +
          Number(max.toFixed(2)) +
          (max ? " (" + ((100 * total) / max).toFixed(1) + "%)" : "")
        : ""));
  }
  add();
  entries.oninput = compute;
  on("#another", () => {
    if (entries.children.length < 50) add();
    else toast("Each table supports 50 entries.");
  });
  submit("#buildRows", (d) => {
    let rows = values();
    if (
      key === "progress-report" &&
      rows.some(([, a, b]) => +b <= 0 || +a > +b)
    )
      throw Error("Enter a positive maximum and a score within range.");
    let html =
      "<table>" +
      [columns, ...rows]
        .map(
          (r, i) =>
            "<tr>" +
            r
              .map((v) =>
                i
                  ? "<td><p>" + e(v) + "</p></td>"
                  : "<th><p>" + e(v) + "</p></th>",
              )
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table><p>" +
      e(compute()) +
      "</p>";
    let pos;
    ed.state.doc.forEach((n, p) => {
      if (n.type.name === "heading" && n.textContent === d.destination)
        pos = p + n.nodeSize;
    });
    if (pos == null)
      throw Error("This heading was changed. Select an existing heading.");
    ed.chain().focus().insertContentAt(pos, html).run();
    dialog.close();
  });
}
export function corrections(ed) {
  const doc = ed.state.doc,
    changes = [],
    runs = [],
    paragraphs = [];
  const counts = { Figure: 0, Table: 0 };
  const section =
    /^(?:(\d+(?:\.\d+)*)[.)]?\s+)?(?:abstract|introduction|background|literature review|aims?|objectives?|materials(?: and methods)?|methods?|methodology|results(?: and discussion)?|discussion|analysis|observations?|limitations|conclusions?|recommendations|references|bibliography|appendix(?: [a-z])?|acknowledg(?:e)?ments)\s*:?$/i;
  doc.forEach((node, pos) => {
    if (!["paragraph", "heading"].includes(node.type.name)) return;
    const text = node.textContent.trim();
    // Offsets inside atomic fields differ from string offsets. Leave these intact.
    let plain = true;
    node.forEach((child) => {
      if (!child.isText) plain = false;
    });
    if (!plain) return;
    const match = section.exec(text);
    if (match) {
      const depth = Math.min(6, 1 + (match[1]?.split(".").length || 1));
      if (
        node.type.name === "paragraph" ||
        (node.attrs.level !== depth && node.attrs.level !== 1)
      )
        changes.push({
          pos,
          text,
          label: "Use heading " + depth + " · " + text,
          apply: (tr) =>
            tr.setNodeMarkup(pos, ed.schema.nodes.heading, {
              ...node.attrs,
              level: depth,
            }),
        });
      return;
    }
    if (node.type.name !== "paragraph") return;
    const cap = node.textContent.match(
      /^(Figure|Table)\s+(\d+)(?=[.:](?:\s|$)|$)/i,
    );
    if (cap) {
      const kind = cap[1][0].toUpperCase() + cap[1].slice(1).toLowerCase();
      const next = ++counts[kind];
      if (String(next) !== cap[2]) {
        const start = pos + 1 + cap[0].length - cap[2].length;
        changes.push({
          pos,
          text,
          label: cap[0] + " → " + kind + " " + next,
          apply: (tr) =>
            tr.replaceWith(
              start,
              start + cap[2].length,
              ed.schema.text(String(next), doc.nodeAt(start).marks),
            ),
        });
      }
    } else if (text) paragraphs.push({ pos, node, text });
  });
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = ed.schema.marks.textStyle.isInSet(node.marks);
    if (mark && (mark.attrs.fontFamily || mark.attrs.fontSize))
      runs.push({ node, pos, mark });
  });
  modal(
    "Review formatting",
    form(
      "correct",
      "<p>Choose changes to the working copy. Use Undo to restore the previous formatting. Check manual cross-references after renumbering.</p>" +
        changes
          .map(
            (item, i) =>
              '<label><input type="checkbox" name="c' +
              i +
              '"> ' +
              e(item.label) +
              "</label>",
          )
          .join("") +
        select("alignment", "Body paragraph alignment", [
          "Keep current",
          "left",
          "justify",
          "center",
          "right",
        ]) +
        '<label><input type="checkbox" name="reset"> Use document font and size for ' +
        runs.length +
        " locally styled text runs</label>" +
        '<div class="panel" role="status" id="correctionPreview"></div>',
      "Apply selected changes",
    ),
  );
  const formNode = $("#correct");
  function preview() {
    const options = new FormData(formNode);
    const summary = changes
      .filter((_, i) => options.has("c" + i))
      .map((c) => c.label);
    const alignment = options.get("alignment");
    if (alignment !== "Keep current")
      for (const { node, text } of paragraphs) {
        const prior = node.attrs.textAlign || "left";
        if (prior !== alignment)
          summary.push(prior + " → " + alignment + " · " + text.slice(0, 64));
      }
    if (options.has("reset"))
      for (const { mark, node } of runs)
        summary.push(
          [mark.attrs.fontFamily, mark.attrs.fontSize]
            .filter(Boolean)
            .join(" ") +
            " → document default · " +
            node.text.slice(0, 48),
        );
    $("#correctionPreview").innerHTML = summary.length
      ? "<strong>" +
        summary.length +
        " changes</strong><ol>" +
        summary
          .slice(0, 15)
          .map((item) => "<li>" + e(item) + "</li>")
          .join("") +
        "</ol>" +
        (summary.length > 15 ? "Showing the first 15 changes." : "")
      : "Select a correction to preview its effect. Headings, captions, tables and fields keep their own alignment.";
    formNode.querySelector(".primary").disabled = !summary.length;
  }
  formNode.onchange = preview;
  preview();
  submit(formNode, (d) => {
    if (!ed.isEditable || ed.state.doc !== doc)
      throw Error(
        "The document changed. Reopen Format to review the latest text.",
      );
    const tr = closeHistory(ed.state.tr);
    if (d.reset)
      for (const { node, pos, mark } of runs) {
        const attrs = { ...mark.attrs, fontFamily: null, fontSize: null };
        tr.removeMark(pos, pos + node.nodeSize, mark);
        if (Object.values(attrs).some((value) => value != null))
          tr.addMark(pos, pos + node.nodeSize, mark.type.create(attrs));
      }
    if (d.alignment !== "Keep current")
      for (const { pos, node } of paragraphs)
        if ((node.attrs.textAlign || "left") !== d.alignment)
          tr.setNodeMarkup(pos, null, {
            ...node.attrs,
            textAlign: d.alignment,
          });
    changes
      .filter((_, i) => d["c" + i])
      .reverse()
      .forEach((item) => item.apply(tr));
    ed.view.dispatch(tr);
    dialog.close();
  });
}
