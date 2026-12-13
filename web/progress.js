import { e, on, csv, table, download } from "./ui.js";
function summary(t, c) {
  const active = t.submissions.filter((s) =>
    c.students.some((m) => m.id === s.uid),
  );
  const latest = active.filter(
    (s, i) => i === active.findIndex((x) => x.uid === s.uid),
  );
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
  const rows = tasks.map((t) => ({ t, ...summary(t, c) }));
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
