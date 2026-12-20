// Only count explicit findings, at most once per requirement per current submission.
export function collectFindings(counts, checks) {
  const unique = new Set();
  for (const { requirement, status } of checks) {
    if (status !== "issue" || unique.has(requirement)) continue;
    unique.add(requirement);
    const group =
      /^(Default |(?:Left|Right|Top|Bottom) margin |Section \d+ (?:left|right|top|bottom) margin|File format|Maximum .* pages|Heading order|Image descriptions)/u.test(
        requirement,
      )
        ? "Formatting"
        : /^(Heading: |Question \d+|Minimum |Word count|Bibliography heading)/u.test(
              requirement,
            )
          ? "Requirements"
          : "Other checks";
    const entry = counts.get(requirement) || { group, requirement, count: 0 };
    entry.count++;
    counts.set(requirement, entry);
  }
}

export function latestWork(task, students) {
  const latest = new Map();
  for (const s of task.submissions) {
    if (
      students.has(s.uid) &&
      (!latest.has(s.uid) || s.attempt > latest.get(s.uid).attempt)
    )
      latest.set(s.uid, s);
  }
  return [...latest.values()];
}

// The caller supplies one class at a time. Point weighting is explicit, never inferred from titles.
export function classInsights(rows, roster) {
  const concepts = new Map(),
    periods = new Map();
  for (const { t, latest, graded, max } of rows) {
    const month = new Date(t.due).toISOString().slice(0, 7);
    const group = periods.get(month) || {
      month,
      tasks: 0,
      expected: 0,
      received: 0,
      graded: 0,
      sum: 0,
    };
    group.tasks++;
    group.expected += roster;
    group.received += latest.length;
    periods.set(month, group);
    for (const attempt of graded) {
      const marks = attempt.scores;
      if (
        attempt.status !== "graded" ||
        !Array.isArray(marks) ||
        !(max > 0) ||
        marks.length !== t.rubric.length ||
        !marks.every(
          (v, i) => Number.isFinite(v) && v >= 0 && v <= t.rubric[i].max,
        )
      )
        continue;
      group.graded++;
      group.sum += (100 * marks.reduce((a, b) => a + b, 0)) / max;
      t.rubric.forEach((r, i) => {
        if (typeof r.concept !== "string" || !r.concept.trim()) return;
        const label = r.concept.trim().normalize("NFC").replace(/\s+/gu, " ");
        const key = label.toLocaleLowerCase("en");
        const c = concepts.get(key) || {
          label,
          earned: 0,
          possible: 0,
          students: new Set(),
          tasks: new Set(),
        };
        c.earned += marks[i];
        c.possible += r.max;
        c.students.add(attempt.uid);
        c.tasks.add(t.id);
        concepts.set(key, c);
      });
    }
  }
  return {
    periods: [...periods.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((g) => [
        g.month,
        g.tasks,
        g.received + " / " + g.expected,
        g.graded,
        g.graded ? (g.sum / g.graded).toFixed(1) + "%" : "—",
      ]),
    concepts: [...concepts.values()].map((c) => [
      c.label,
      c.tasks.size,
      c.students.size,
      Number(c.earned.toFixed(2)),
      Number(c.possible.toFixed(2)),
      ((100 * c.earned) / c.possible).toFixed(1) + "%",
    ]),
  };
}

// Current roster only; first submission determines whether work was late.
// Preserve latest status independently of later revisions.
export function submissionRoster(task, students, now = Date.now()) {
  const current = new Set(students.map((s) => s.id));
  const latest = new Map(), first = new Map();
  for (const item of task.submissions) {
    if (!current.has(item.uid)) continue;
    if (!latest.has(item.uid) || item.attempt > latest.get(item.uid).attempt)
      latest.set(item.uid, item);
    if (!first.has(item.uid) || item.attempt < first.get(item.uid).attempt)
      first.set(item.uid, item);
  }
  const due = Date.parse(task.due);
  return students.map((student) => {
    const last = latest.get(student.id), start = first.get(student.id);
    return {
      name: student.first_name,
      id: student.id,
      status: last?.status || (now > due ? "overdue" : "missing"),
      attempt: last?.attempt || 0,
      firstLate: start ? Date.parse(start.created) > due : null,
      updated: last?.created || "",
    };
  });
}

// The class page already restricted rows to published assignments and
// current enrollment. Keep the latest attempt even when it is still pending.
export function learnerProgress(rows, id, now = Date.now()) {
  return rows
    .map(({ t, latest, max }) => {
      const s = latest.find((item) => item.uid === id);
      return {
        title: t.title,
        due: new Date(t.due).toISOString(),
        attempts: s?.attempt || 0,
        status: s?.status || (Date.parse(t.due) < now ? "overdue" : "missing"),
        mark:
          s?.status === "graded" ? s.scores.reduce((sum, v) => sum + v, 0) : null,
        maximum: max,
        feedback: s?.feedback || "",
      };
    })
    .sort((a, b) => a.due.localeCompare(b.due));
}
