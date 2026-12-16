// Interpret times in the viewer's zone. Storage and calendar export use UTC.
export function localTime(value) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function instant(local) {
  if (!local) return null;
  const d = new Date(local);
  if (!Number.isFinite(+d) || localTime(d) !== local)
    throw Error("Choose a local time that exists in your time zone.");
  return d.toISOString();
}
export function includesPath(path, parent) {
  return path === parent || path.startsWith(parent + " / ");
}
export function events(due, folders) {
  return [
    ...due,
    ...folders
      .filter((f) => f.project && f.due)
      .map((f) => ({
        ...f,
        id: "project-" + f.id,
        title: f.path,
        status: f.complete ? "complete" : "project",
      })),
  ].sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
}
export function alertFor(t, now = Date.now()) {
  if (t.complete || t.status === "submitted") return "";
  if (t.status === "revision") return "Revision requested";
  if (t.status === "graded") return "Feedback available";
  const remaining = (Date.parse(t.due) - now) / 3600000;
  if (remaining < 0) return t.owner ? "" : "Past due";
  return remaining <= (t.lead || 24) ? "Due soon" : "";
}
// RFC 5545 lines fold at 75 octets without splitting UTF-8 code points.
function fold(line) {
  let part = "",
    result = "",
    width = 0;
  const encoder = new TextEncoder();
  for (const char of line) {
    const n = encoder.encode(char).length;
    if (width + n > 75) {
      result += part + "\r\n";
      part = " ";
      width = 1;
    }
    part += char;
    width += n;
  }
  return result + part;
}
export function calendarText(tasks, now = Date.now()) {
  const date = (x) =>
    new Date(x)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const text = (s) =>
    s
      .replaceAll("\\", "\\\\")
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replaceAll(",", "\\,")
      .replaceAll(";", "\\;");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//StudyQuire//Deadlines//EN",
  ];
  for (const t of tasks) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + text(String(t.id)) + "@studyquire",
      "DTSTAMP:" + date(now),
      "DTSTART:" + date(t.due),
      "SUMMARY:Due - " + text(t.title),
    );
    if (!t.complete)
      lines.push(
        "BEGIN:VALARM",
        "TRIGGER:-PT" + (t.lead || 24) + "H",
        "ACTION:DISPLAY",
        "DESCRIPTION:Deadline approaching",
        "END:VALARM",
      );
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR", "");
  return lines.map(fold).join("\r\n");
}
