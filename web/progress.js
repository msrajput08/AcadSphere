import { calendarText } from "./agenda.js";
import { latestWork, classInsights, learnerProgress } from "./insights.js";
import { api, e, on, csv, table, download } from "./ui.js";
function summary(t, c) {
  const latest = latestWork(t, c);
  const graded = latest.filter((s) => s.status === "graded");
  const max = t.rubric.reduce((a, x) => a + x.max, 0);
  const mean = (i) =>
    graded.length
      ? graded.reduce(
          (a, x) =>
            a + (i < 0 ? x.scores.reduce((a, v) => a + v, 0) : x.scores[i]),
          0,
        ) / graded.length
      : null;
  return { latest, graded, max, mean };
}
function gradebook(c, rows) {
  const panel = document.createElement("details");
  panel.className = "classGradebook";
  panel.innerHTML = '<summary>Gradebook and review queue</summary>' +
    '<div class="actions gap"><label>Find student<input type="search" data-find-student placeholder="Name or ID"></label>' +
    '<label>Show students with<select data-grade-status><option value="">Any status</option>' +
    '<option value="submitted">Awaiting review</option><option value="draft">Private draft</option>' +
    '<option value="revision">Revision requested</option><option value="overdue">Overdue</option>' +
    '<option value="graded">Graded work</option></select></label>' +
    '<button data-open-next>Review next</button><button data-export-grid>Export gradebook</button></div>' +
    '<p class="hint">Choose a cell to open the latest attempt. Totals include final marks only. A dash means no final marks yet.</p>' +
    '<small role="status" data-count></small><div class="scroll" tabindex="0" aria-label="Gradebook" data-grid></div>' +
    '<div class="actions"><button data-earlier>Previous</button><button data-later>Next</button></div>';
  const get = tag => panel.querySelector("[data-" + tag + "]");
  const byTask = rows.map(row => new Map(row.latest.map(s => [s.uid,s])));
  const titles = rows.map(({t,max}) => t.title + " / " + max + " · " + new Date(t.due).toLocaleDateString());
  const tally = rows => Number(rows.reduce((sum,n) => sum + n, 0).toFixed(3));
  const students = () => c.students.map(student => {
    let earned = 0, possible = 0;
    const cells = rows.map(({t,max},i) => {
      const s = byTask[i].get(student.id);
      let state = s?.status || (Date.parse(t.due) < Date.now() ? "overdue" : "missing");
      const labels = {overdue:"Overdue",missing:"Not submitted",submitted:"Review",revision:"Revision requested"};
      let label = labels[state];
      if (state === "graded") {
        const score = tally(s.scores);
        earned += score;
        possible += max;
        label = score + " / " + max;
      }
      if (s?.hasDraft) label += " · Draft";
      return {s,state,label};
    });
    return {student,cells, total:possible ? tally([earned]) + " / " + tally([possible]) : "—"};
  });
  let offset = 0, visible, next;
  const pageSize = 20;
  function render() {
    const q = get("find-student").value.toLocaleLowerCase().trim();
    const status = get("grade-status").value;
    const matches = cell => !status || (status === "draft" ? cell.s?.hasDraft : cell.state === status);
    visible = students().filter(({student, cells}) =>
      (student.first_name.toLocaleLowerCase().includes(q) || String(student.id).includes(q)) && cells.some(matches));
    next = null;
    let waiting = 0;
    for (const row of visible) for (const cell of row.cells) {
      if (cell.state === "submitted" && matches(cell)) {
        next ??= cell.s.id;
        waiting++;
      }
    }
    const slice = visible.slice(offset,offset+pageSize);
    get("open-next").disabled = !next;
    get("export-grid").disabled = !visible.length;
    get("earlier").disabled = !offset;
    get("later").disabled = offset + slice.length >= visible.length;
    get("count").textContent = visible.length
      ? (offset+1) + "–" + (offset + slice.length) + " of " + visible.length + " students · " + waiting + " awaiting review"
      : "No students match this filter.";
    get("grid").innerHTML = slice.length ? '<table><thead><tr><th scope="col">Student</th><th scope="col">Final points</th>' +
      titles.map(t => '<th scope="col">' + e(t) + '</th>').join("") + '</tr></thead><tbody>' +
      slice.map(({student,total,cells}) => '<tr><th scope="row">' + e(student.first_name) +
        '<br><small>ID ' + student.id + '</small></th><td>' + e(total) + '</td>' +
        cells.map(({s,label},i) => '<td>' + (s ?
          '<button data-attempt="' + e(s.id) + '" aria-label="' + e(student.first_name + " · " + titles[i] + " · " + label) + '">' + e(label) + '</button>'
          : e(label)) + '</td>').join("") + '</tr>').join("") + '</tbody></table>' : "";
  }
  const open = id => document.querySelector('[data-read="' + id + '"]')?.click();
  get("grid").onclick = ev => {
    const btn = ev.target.closest("[data-attempt]");
    if (btn) open(btn.dataset.attempt);
  };
  get("open-next").onclick = () => { if (next) open(next); };
  get("export-grid").onclick = () => csv("gradebook", [
    ["Student", "ID", "Final points", ...titles],
    ...visible.map(({student,total,cells}) => [student.first_name,student.id,total,...cells.map(cell => cell.label)]),
  ]);
  get("earlier").onclick = () => { offset = Math.max(0,offset-pageSize); render(); };
  get("later").onclick = () => { offset += pageSize; render(); };
  get("find-student").oninput = get("grade-status").onchange = () => { offset = 0; render(); };
  panel.ontoggle = () => { if (panel.open) render(); };
  panel.addEventListener("draftsaved", () => { if (panel.open) render(); });
  panel.dataset.roster = c.id;
  return panel;
}

export function progress(section, c) {
  if (!c.owner || !c.tasks.length) return;
  const tasks = c.tasks.filter((t) => t.published);
  if (!tasks.length) return;
  const roster = new Set(c.students.map((x) => x.id));
  const rows = tasks.map((t) => ({ t, ...summary(t, roster) }));
  const complete = rows.reduce((n, r) => n + r.latest.length, 0),
    graded = rows.reduce((n, r) => n + r.graded.length, 0);
  const stats = document.createElement("section");
  stats.className = "panel stack analytics";
  stats.innerHTML =
    '<div class="bar"><h3>Class progress</h3><button id="report' +
    c.id +
    '">Progress CSV</button></div><div class="stats"><div><small>Assignments</small><strong>' +
    tasks.length +
    "</strong></div><div><small>Submitted</small><strong>" +
    complete +
    " / " +
    tasks.length * c.students.length +
    "</strong></div><div><small>Graded</small><strong>" +
    graded +
    "</strong></div></div><small>Latest attempts by current students. Means include final marks only.</small>" +
    rows
      .map(
        ({ t, latest, graded, max, mean }) =>
          '<div class="item"><div class="bar"><strong>' +
          e(t.title) +
          "</strong><span>" +
          latest.length +
          " / " +
          c.students.length +
          '</span></div><progress aria-label="Submission count" max="' +
          Math.max(1, c.students.length) +
          '" value="' +
          latest.length +
          '"></progress>' +
          (graded.length
            ? "<details><summary>Mean " +
              mean(-1).toFixed(1) +
              " / " +
              max +
              " · " +
              graded.length +
              " graded</summary>" +
              table(
                ["Criterion", "Mean", "Maximum"],
                t.rubric.map((r, i) => [r.label, mean(i).toFixed(2), r.max]),
              ) +
              "</details>"
            : "") +
          "</div>",
      )
      .join("");
  const { periods, concepts } = classInsights(rows, roster.size);
  const byMonth = [
    "Due month (UTC)",
    "Tasks",
    "Received / expected",
    "Graded",
    "Mean mark",
  ];
  const byConcept = [
    "Concept",
    "Tasks",
    "Learners",
    "Points",
    "Possible",
    "Awarded",
  ];
  const view = document.createElement("details");
  view.className = "classTrends";
  const breakdown = (labels, records) =>
    records
      .map(
        ([name, ...values]) =>
          '<div class="trendRow"><strong>' +
          e(name) +
          "</strong><dl>" +
          values
            .map(
              (x, i) =>
                "<div><dt>" +
                e(labels[i + 1]) +
                "</dt><dd>" +
                e(x) +
                "</dd></div>",
            )
            .join("") +
          "</dl></div>",
      )
      .join("");
  view.innerHTML =
    "<summary>Class trends and concepts</summary><p>Grouped by due month for the current roster. Each latest final mark has equal weight. Tasks and participants may differ by month.</p>" +
    breakdown(byMonth, periods) +
    "<h4>Assessed concepts</h4>" +
    (concepts.length
      ? "<p>Points awarded out of possible points for teacher-tagged criteria on graded work. These figures describe submitted work only.</p>" +
        breakdown(byConcept, concepts)
      : "<p>Tag rubric criteria with a concept and grade a submission to see its points here.</p>") +
    '<button type="button">Download class trends</button>';
  view.querySelector("button").onclick = () =>
    csv("class-trends", [byMonth, ...periods, [], byConcept, ...concepts]);
  stats.append(view);
  if (c.students.length) {
    stats.prepend(gradebook(c,rows));
    const learner = document.createElement("details");
    learner.className = "learnerHistory";
    learner.innerHTML =
      "<summary>Individual progress</summary>" +
      '<label>Student<select data-learner><option value="">Choose a student</option>' +
      c.students
        .map(
          (m) =>
            '<option value="' +
            e(m.id) +
            '">' +
            e(m.first_name) +
            " · " +
            e(m.id) +
            "</option>",
        )
        .join("") +
      '</select></label><div data-learner-results aria-live="polite"></div>';
    const choice = learner.querySelector("select");
    const result = learner.querySelector("[data-learner-results]");
    choice.onchange = () => {
      const student = c.students.find((m) => String(m.id) === choice.value);
      result.replaceChildren();
      if (!student) return;
      const history = learnerProgress(rows, student.id);
      const headings = [
        "Task",
        "Due (UTC)",
        "Status",
        "Attempts",
        "Final mark",
        "Maximum",
        "Latest feedback",
      ];
      const values = history.map((row) => [
        row.title,
        row.due,
        row.status,
        row.attempts,
        row.mark ?? "",
        row.maximum,
        row.feedback,
      ]);
      const final = history.filter((r) => r.mark !== null);
      result.innerHTML =
        "<p>" +
        final.length +
        " of " +
        history.length +
        " graded · " +
        history.filter((r) => r.status === "revision").length +
        " awaiting revision. Only final marks are shown.</p>" +
        history
          .map(
            (row) =>
              '<div class="item"><b>' +
              e(row.title) +
              "</b><p>" +
              e(row.status) +
              " · " +
              row.attempts +
              " attempts" +
              (row.mark === null ? "" : " · " + row.mark + " / " + row.maximum) +
              "</p><small>Due " +
              e(new Date(row.due).toLocaleString()) +
              "</small>" +
              (row.feedback ? "<p>" + e(row.feedback) + "</p>" : "") +
              "</div>",
          )
          .join("") +
        '<button type="button">Download selected student CSV</button>';
      result.querySelector("button").onclick = () =>
        csv("student-progress", [
          ["Student", "ID", ...headings],
          ...values.map((row) => [student.first_name, student.id, ...row]),
        ]);
    };
    stats.append(learner);
  }
  section.querySelector(".tasks").append(stats);
  const records = c.students.flatMap((m) =>
    rows.map(({ t, latest, max }) => {
      const s = latest.find((x) => x.uid === m.id);
      return [
        m.first_name,
        m.id,
        t.title,
        s?.status || "Missing",
        s?.attempt || 0,
        s?.status === "graded" ? s.scores.reduce((a, b) => a + b, 0) : "",
        max,
      ];
    }),
  );
  on("#report" + c.id, () =>
    csv("class-progress", [
      ["Student", "ID", "Task", "Status", "Attempts", "Final mark", "Maximum"],
      ...records,
    ]),
  );
}
export function reminders(tasks) {
  download("deadlines.ics", calendarText(tasks), "text/calendar");
}
export function insight(root) {
  const box = document.createElement("section");
  box.className = "panel stack gap learning";
  box.innerHTML =
    '<div class="bar"><h3>Personal progress</h3><button id="myProgress" aria-controls="progressDetails" aria-expanded="false">View progress</button></div><div id="progressDetails" hidden></div>';
  root.append(box);
  const toggle = box.querySelector("#myProgress"),
    area = box.querySelector("#progressDetails");
  on(toggle, async () => {
    if (!area.hidden) {
      area.hidden = true;
      area.replaceChildren();
      toggle.textContent = "View progress";
      toggle.setAttribute("aria-expanded", "false");
      return;
    }
    toggle.disabled = true;
    toggle.textContent = "Loading…";
    let result;
    try {
      result = await api("classes", { action: "progress" });
    } finally {
      toggle.disabled = false;
      toggle.textContent = "View progress";
    }
    if (!box.isConnected) return;
    const { items, mean, submitted, graded, revision, truncated } = result;
    const labels = {
      open: "Open",
      overdue: "Overdue",
      revision: "Revision requested",
      submitted: "Awaiting review",
      graded: "Graded",
    };
    const pct = (x) => (x == null ? "—" : x + "%");
    area.hidden = false;
    toggle.textContent = "Hide progress";
    toggle.setAttribute("aria-expanded", "true");
    area.innerHTML =
      '<div class="stats">' +
      [
        ["Submitted", submitted + " / " + items.length],
        ["Revisions due", revision],
        ["Graded", graded],
        ["Mean final mark", pct(mean)],
      ]
        .map(
          ([label, value]) =>
            "<div><small>" +
            label +
            "</small><strong>" +
            value +
            "</strong></div>",
        )
        .join("") +
      "</div>" +
      "<p>" +
      (truncated
        ? "Showing the 100 assignments with the latest due dates. "
        : "") +
      "Each graded assignment counts equally. Only the latest attempt contributes. Draft marks are excluded.</p>" +
      '<div class="bar"><label>Show assignments<select id="studyFilter"><option value="all">All statuses</option>' +
      Object.entries(labels)
        .map(([k, v]) => '<option value="' + k + '">' + v + "</option>")
        .join("") +
      '</select></label><button id="studyExport">Download progress CSV</button></div><div id="studyRows"></div>';
    const filter = area.querySelector("select");
    const visible = () =>
      items.filter((t) => filter.value === "all" || t.status === filter.value);
    const lines = area.querySelector("#studyRows");
    function render() {
      const current = visible();
      area.querySelector("#studyExport").disabled = !current.length;
      lines.innerHTML =
        current
          .map((t) => {
            const timeline = t.attempts
              .map(
                (a) =>
                  "<li>Attempt " +
                  a.attempt +
                  " · " +
                  e(labels[a.status] || a.status) +
                  " · " +
                  e(new Date(a.created).toLocaleString()) +
                  "</li>",
              )
              .join("");
            return (
              '<details class="item"><summary>' +
              e(t.title) +
              " · " +
              e(labels[t.status] || t.status) +
              (t.score != null ? " · " + pct(t.score) : "") +
              "</summary><p>" +
              e(t.course) +
              " · Due " +
              e(new Date(t.due).toLocaleString()) +
              "</p>" +
              (t.first_late == null
                ? "<p>No attempt yet.</p>"
                : "<p>First submission " +
                  (t.first_late ? "after deadline" : "on time") +
                  "</p><ol>" +
                  timeline +
                  "</ol>") +
              (t.criteria.length
                ? '<progress aria-label="Final mark percentage" max="100" value="' +
                  t.score +
                  '"></progress>' +
                  table(
                    ["Criterion", "Mark", "Maximum"],
                    t.criteria.map((c) => [c.label, c.earned, c.possible]),
                  )
                : "") +
              "</details>"
            );
          })
          .join("") || "<p>No assignments match this filter.</p>";
    }
    filter.onchange = render;
    render();
    on("#studyExport", () =>
      csv("my-progress", [
        [
          "Class",
          "Assignment",
          "Deadline UTC",
          "Status",
          "Attempts",
          "First submission",
          "Final percentage",
        ],
        ...visible().map((t) => [
          t.course,
          t.title,
          new Date(t.due).toISOString(),
          labels[t.status],
          t.attempts.length,
          t.first_late == null ? "" : t.first_late ? "Late" : "On time",
          t.score ?? "",
        ]),
      ]),
    );
  });
}
