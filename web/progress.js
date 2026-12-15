import { latestWork, classInsights } from "./insights.js";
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
  const date = (x) =>
    new Date(x)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const text = (s) =>
    s
      .replaceAll("\\", "\\\\")
      .replace(/[\r\n]+/g, " ")
      .replaceAll(",", "\\,")
      .replaceAll(";", "\\;");
  let lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//StudyQuire//Deadlines//EN",
  ];
  for (let t of tasks)
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + t.id + "@studyquire",
      "DTSTAMP:" + date(Date.now()),
      "DTSTART:" + date(t.due),
      "SUMMARY:Due - " + text(t.title),
      "BEGIN:VALARM",
      "TRIGGER:-PT24H",
      "ACTION:DISPLAY",
      "DESCRIPTION:Assignment due tomorrow",
      "END:VALARM",
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR", "");
  download("deadlines.ics", lines.join("\r\n"), "text/calendar");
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
