// Only explicit, unambiguous instants. Never apply the reader's local zone to a brief.
const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const request =
  /^(?:#{1,6}\s*|[-*•]\s*)?(?:(?:final |assignment |submission )?(?:due(?: date)?|deadline)|(?:please )?(?:submit|upload)(?: your (?:report|work|assignment))? by)\b\s*(?:is\s+)?[:–—-]?\s*(.+)$/i;

export function parseDeadline(input) {
  const s = String(input ?? "").trim();
  if (!s || s.length > 128) return null;
  const parts =
    /^(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2}) ([A-Za-z]+) (\d{4})|([A-Za-z]+) (\d{1,2}),? (\d{4}))(?:T|,? (?:at )?)(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,6}))?)?\s*(am|pm)?\s*(Z|UTC|GMT|(?:UTC|GMT)?[+-]\d\d:?\d\d)$/i.exec(
      s,
    );
  if (!parts) return null;
  const year = Number(parts[1] || parts[6] || parts[9]);
  const name = (parts[5] || parts[7] || "").toLowerCase();
  const month = parts[2]
    ? Number(parts[2])
    : 1 + months.findIndex((m) => m === name || m.slice(0, 3) === name);
  const day = Number(parts[3] || parts[4] || parts[8]);
  let hour = Number(parts[10]);
  const minute = Number(parts[11]),
    second = Number(parts[12] || 0);
  const ms = Number((parts[13] || "").padEnd(3, "0").slice(0, 3));
  if (parts[14]) {
    if (!hour || hour > 12) return null;
    hour = (hour % 12) + (parts[14].toLowerCase() === "pm" ? 12 : 0);
  }
  if (
    year < 1900 ||
    year > 9998 ||
    month < 1 ||
    month > 12 ||
    !day ||
    day > new Date(Date.UTC(year, month, 0)).getUTCDate() ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null;
  const zone = /([+-])(\d\d):?(\d\d)$/.exec(parts[15]);
  let offset = 0;
  if (zone) {
    const magnitude = 60 * Number(zone[2]) + Number(zone[3]);
    if (+zone[3] > 59 || magnitude > 840 || (zone[1] === "-" && !magnitude))
      return null;
    offset = magnitude * (zone[1] === "-" ? -1 : 1);
  }
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute, second, ms) - offset * 60000,
  ).toISOString();
}

export function deadlineProposals(documents) {
  const dates = new Map();
  let unclear = false;
  for (const { text, name, notice } of documents) {
    for (const raw of text.split(/[\n;]+|(?<=\.)\s+/)) {
      const line = raw.trim().replace(/\s+/g, " ");
      const match = request.exec(line);
      if (!match) continue;
      const value = parseDeadline(match[1].replace(/\.$/, ""));
      if (!value || notice) {
        unclear = true;
        continue;
      }
      const labels = dates.get(value) || [];
      if (labels.length < 5) labels.push(name ? name + " · " + line : line);
      dates.set(value, labels);
    }
  }
  if (unclear || dates.size > 1) return { conflict: dates.size > 1, unclear };
  for (const [value, labels] of dates)
    return { proposal: { key: "deadline", value, source: labels.join(" / ") } };
  return {};
}

export function deadlineCheck(value, now = Date.now()) {
  const due = parseDeadline(value);
  if (!due)
    return {
      requirement: "Submission deadline",
      status: "manual",
      evidence:
        "Confirm the date, time and UTC offset. Use a time such as 2027-03-05 17:00 +05:30.",
    };
  const remaining = Date.parse(due) - now;
  const stamp = (time) =>
    new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "shortOffset",
    }).format(new Date(time));
  const note =
    remaining <= 0
      ? "Deadline reached. Check the course policy or an approved extension."
      : remaining <= 86400000
        ? "Due within 24 hours. Allow time to upload and confirm receipt."
        : "Time remains. Confirm receipt after uploading.";
  return {
    requirement: "Submission deadline",
    status: remaining <= 0 ? "issue" : "manual",
    evidence:
      note +
      " Due " +
      stamp(due) +
      " · checked " +
      stamp(now) +
      " on this device.",
    due,
  };
}
