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
  const changes = [];
  let counts = { Figure: 0, Table: 0 };
  ed.state.doc.forEach((n, pos) => {
    if (n.type.name !== "paragraph") return;
    const cap = n.textContent.match(/^(Figure|Table) (\d+)\b/);
    if (cap) {
      const next = ++counts[cap[1]];
      if (next !== +cap[2])
        changes.push({
          pos,
          label: cap[0] + " → " + cap[1] + " " + next,
          apply: (tr) =>
            tr.insertText(
              String(next),
              pos + 1 + cap[1].length + 1,
              pos + 1 + cap[0].length,
            ),
        });
    }
    if (
      /^(abstract|introduction|methods?|results|discussion|conclusion|references|appendix|acknowledgements)$/i.test(
        n.textContent.trim(),
      )
    )
      changes.push({
        pos,
        label: "Use heading 2 · " + n.textContent,
        apply: (tr) =>
          tr.setNodeMarkup(pos, ed.schema.nodes.heading, {
            ...n.attrs,
            level: 2,
          }),
      });
  });
  modal(
    "Review formatting",
    form(
      "correct",
      "<p>Select suggested changes. Undo restores the previous formatting.</p>" +
        changes
          .map(
            (c, i) =>
              '<label><input type="checkbox" name="c' +
              i +
              '"> ' +
              e(c.label) +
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
        '<label><input type="checkbox" name="reset"> Remove local font and size overrides</label>',
      "Apply selected changes",
    ),
  );
  submit("#correct", (d) => {
    const tr = ed.state.tr;
    if (d.reset)
      tr.removeMark(0, ed.state.doc.content.size, ed.schema.marks.textStyle);
    if (d.alignment !== "Keep current")
      ed.state.doc.forEach((n, p) => {
        if (n.type.name === "paragraph")
          tr.setNodeMarkup(p, null, { ...n.attrs, textAlign: d.alignment });
      });
    changes
      .map((c, i) => (d["c" + i] ? c : null))
      .filter(Boolean)
      .reverse()
      .forEach((x) => x.apply(tr));
    ed.view.dispatch(tr);
    dialog.close();
  });
}
