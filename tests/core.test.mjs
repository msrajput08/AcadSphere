import {
  projectile,
  ohmsLaw,
  verifyDraft,
  buildReport,
  scoreRubric,
} from "../public/core.mjs";
function runChecks() {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const assert = (condition, name) => {
    if (!condition) throw Error(name);
    return name;
  };
  const rejects = (fn) => {
    try {
      fn();
      return false;
    } catch {
      return true;
    }
  };
  const p = projectile(10, 45, 10, 3);
  const report = buildReport("Motion", [
    { heading: "Results", body: "Simulated range: 10 m." },
  ]);
  return [
    assert(near(p.range, 10), "projectile analytical range"),
    assert(near(p.height, 2.5), "projectile analytical apex"),
    assert(near(p.points[2].y, 0), "projectile lands"),
    assert(
      rejects(() => projectile(10, 90)),
      "invalid angle rejected",
    ),
    assert(ohmsLaw(12, 6).current === 2, "Ohm current"),
    assert(ohmsLaw(12, 6).power === 24, "Ohm power"),
    assert(
      rejects(() => ohmsLaw(12, 0)),
      "zero resistance rejected",
    ),
    assert(
      verifyDraft(report, ["Results"]).checks[1].status === "pass",
      "generated report heading recognized",
    ),
    assert(
      verifyDraft("Results in prose", ["Results"]).checks[1].status === "issue",
      "prose not mistaken for heading",
    ),
    assert(
      verifyDraft("one two", [], 3, 5).checks[0].status === "issue",
      "word count range",
    ),
    assert(
      verifyDraft("", []).checks.at(-1).status === "manual",
      "academic judgment remains manual",
    ),
    assert(
      scoreRubric([
        { label: "A", max: 10, score: 5 },
        { label: "B", max: 30, score: 30 },
      ]).percent === 87.5,
      "rubric weighted by maximum marks",
    ),
    assert(
      rejects(() => scoreRubric([{ label: "A", max: 10, score: 11 }])),
      "invalid score rejected",
    ),
  ];
}
for (const name of runChecks()) console.log("PASS " + name);
import assert from "node:assert/strict";
import { proposals } from "../web/brief.js";
{
  const data = proposals(
    "Submit as PDF. Between 1,200 and 1,500 words. Include 2 figures and 1 table. Maximum 6 pages. Margins: 2.5 cm. Required sections: Results, Discussion and References. Answer 3 questions.",
  );
  const x = Object.fromEntries(data.map((o) => [o.key, o.value]));
  assert.deepEqual(x, {
    format: "pdf",
    min: 1200,
    max: 1500,
    figures: 2,
    tables: 1,
    pages: 6,
    margin: 25,
    headings: "Results\nDiscussion\nReferences",
    questions: 3,
  });
  assert.deepEqual(
    proposals(
      "Optional 2 tables. Submit as DOCX or PDF. Choose any 2 questions. Example: 10-20 words.",
    ),
    [],
  );
  assert.equal(proposals("No more than 500 words.")[0].value, 500);
  console.log("PASS conservative brief extraction and ambiguous wording");
}

{
  const format = proposals(
    "Body font: Times New Roman 12 pt. Use double-spacing. Left margin: 1 inch.",
  );
  assert.deepEqual(Object.fromEntries(format.map((x) => [x.key, x.value])), {
    font: "Times New Roman",
    size: 12,
    spacing: 2,
    margin: 25.4,
  });
  assert.deepEqual(
    proposals(
      "Headings: Arial 16 pt. Worth 12 points. Use 11 pt or 12 pt.",
    ).filter((x) => ["font", "size", "spacing"].includes(x.key)),
    [],
  );
  console.log(
    "PASS typography and margin suggestions, ambiguous sizes withheld",
  );
}
assert.deepEqual(
  proposals("Write 1,200 words (±10%).").map((x) => x.value),
  [1080, 1320],
);
assert.deepEqual(proposals("At least 500 words. At most 250 words."), []);
assert.deepEqual(proposals("Maximum 100 words. Maximum 300 words."), []);

{
  const entries = proposals(
    "The report must not exceed 1,500 words. Abstract: maximum 250 words. " +
      "Each answer must be at least 100 words. The document must not be less than 800 words. " +
      "Never include 2 figures. The report must not exceed 8 pages.",
  );
  assert.deepEqual(
    Object.fromEntries(entries.map(({ key, value }) => [key, value])),
    {
      max: 1500,
      min: 800,
      pages: 8,
    },
  );
  assert.deepEqual(
    proposals("Do not use Arial. Avoid 2 tables. Without 3 figures."),
    [],
  );
  assert.deepEqual(
    proposals("Write 2 pages per chapter. Abstract: 150–200 words."),
    [],
  );
  assert.equal(proposals("Not to exceed 500 words.")[0].value, 500);
  console.log(
    "PASS explicit negative bounds and section-scoped requirement filtering",
  );
}

import { mergeMetadata } from "../web/merge.js";
{
  const start = {
    title: "Lab",
    layout: { size: 11, header: "" },
    refs: [{ id: "old", title: "Origin" }],
  };
  const a = {
    ...start,
    layout: { ...start.layout, size: 12 },
    refs: [...start.refs, { id: "a" }],
  };
  const b = {
    ...start,
    layout: { ...start.layout, header: "Results" },
    refs: [...start.refs, { id: "b" }],
  };
  const merged = mergeMetadata(start, a, b);
  assert.deepEqual(merged.layout, { size: 12, header: "Results" });
  assert.deepEqual(
    merged.refs.map((x) => x.id),
    ["old", "b", "a"],
  );
  assert.throws(
    () => mergeMetadata(start, a, { ...b, layout: { size: 15 } }),
    /layout.size/,
  );
  assert.throws(
    () =>
      mergeMetadata(
        start,
        { ...a, refs: [] },
        { ...b, refs: [{ id: "old", title: "new" }] },
      ),
    /reference/,
  );
  console.log(
    "PASS metadata convergence, reference union, competing deletion and collision stops",
  );
}
import { bands, achievement } from "../web/bands.js";
{
  const rubric = {
    bands: bands("0–3 Developing · 4–7 Sound · 8–10 Strong", 10),
  };
  assert.equal(achievement(rubric, 3), "Developing");
  assert.equal(achievement(rubric, 4), "Sound");
  assert.equal(achievement(rubric, 10), "Strong");
  assert.equal(achievement(rubric, 8.1), "");
  for (const text of [
    "0-5 X · 5-10 Y",
    "0 A; 3-10 B",
    "0-8 A;9 B",
    "10-0 A",
    "incomplete",
  ])
    assert.throws(() => bands(text, 10));
  console.log("PASS whole-mark ranges, gaps, overlaps and endpoints");
}

import { classInsights, latestWork, collectFindings } from "../web/insights.js";
{
  const repeated = { requirement: "Heading: Results", status: "issue" };
  const findings = new Map();
  collectFindings(findings, [
    repeated,
    repeated,
    { status: "manual", requirement: "Numeric references" },
    { status: "pass", requirement: "Image descriptions" },
  ]);
  collectFindings(findings, [
    repeated,
    { status: "issue", requirement: "Default body font · Arial" },
  ]);
  assert.equal(findings.size, 2);
  assert.equal(findings.get(repeated.requirement).count, 2);
  assert.equal(findings.get("Default body font · Arial").group, "Formatting");
  const final = { uid: 1, status: "graded", attempt: 2, scores: [4, 0] };
  const t = {
    id: "a",
    rubric: [
      { concept: "Energy", max: 5 },
      { concept: " energy ", max: 1 },
    ],
    due: "2026-10-31T23:30:00Z",
    submissions: [
      final,
      { ...final, uid: 2 },
      { ...final, attempt: 1, scores: [5, 1] },
    ],
  };
  const latest = latestWork(t, new Set([1]));
  assert.deepEqual(latest, [final]);
  const row = { t, latest, graded: latest, max: 6 };
  const open = {
    ...row,
    t: { ...t, id: "b", due: "2026-11-01T00:30:00Z" },
    graded: [],
  };
  const second = {
    ...row,
    t: { ...t, id: "c", rubric: [{ max: 4, concept: "ENERGY" }] },
    graded: [{ ...final, scores: [4] }],
    max: 4,
  };
  const result = classInsights([open, row, second], 2);
  assert.deepEqual(result.periods, [
    ["2026-10", 2, "2 / 4", 2, "83.3%"],
    ["2026-11", 1, "1 / 2", 0, "—"],
  ]);
  assert.deepEqual(result.concepts, [["Energy", 2, 1, 8, 10, "80.0%"]]);
  assert.deepEqual(
    classInsights(
      [
        {
          ...row,
          graded: [
            { ...final, scores: [42, 0] },
            { ...final, status: "revision" },
          ],
        },
      ],
      2,
    ).concepts,
    [],
  );
  assert.deepEqual(
    classInsights(
      [{ ...row, t: { ...t, rubric: [{ max: 5 }, { max: 1 }] } }],
      2,
    ).concepts,
    [],
  );
  console.log(
    "PASS duplicate flags, manual exclusions, latest attempts, due-month cohorts and teacher-defined concepts",
  );
}

import { citationChecks, rubricEvidence } from "../web/evidence.js";
{
  const work =
    "🧪 Methods\nUse [1, 3–4] and [1].\n## References\n[1] Study A\n[2] Study B\n[3] Study C\n## Appendices\n[4] Data";
  const output = citationChecks(work);
  const mismatch = output.find((x) => x.requirement === "Numeric references");
  assert.equal(mismatch.status, "issue");
  assert.match(mismatch.evidence, /\[4\]/);
  assert.equal(
    work.slice(mismatch.position.start, mismatch.position.end),
    "[1, 3–4]",
  );
  assert.equal(mismatch.position.line, 2);
  const uncited = output.find(
    (x) => x.requirement === "Reference without a numeric citation",
  );
  assert.equal(uncited.status, "manual");
  assert.equal(uncited.position.line, 5);
  assert.equal(
    citationChecks("[1;2]\nBibliography\n1. A\n2. B").find(
      (x) => x.requirement === "Numeric references",
    ).status,
    "pass",
  );
  assert.equal(
    citationChecks("Used [7]\n# References\n[7] A\n[7] B").find(
      (x) => x.requirement === "Repeated bibliography number",
    ).status,
    "issue",
  );
  assert(
    !citationChecks("An interval [2, 4] is closed.").some(
      (x) => x.status === "issue",
    ),
  );
  assert.deepEqual(
    citationChecks("Archive [2022]. See [1](https://example.com)"),
    [],
  );
  for (const x of ["[1-8888888888]", "[3-1]", "[1,0]"]) {
    const results = citationChecks(x + "\n## Bibliography\n[1] Work");
    assert(results.some((r) => r.requirement === "Unclear reference labels"));
    assert(
      !results.some(
        (r) => r.requirement === "Numeric references" && r.status === "pass",
      ),
    );
  }
  assert(
    citationChecks("[1] ".repeat(3000)).some(
      (r) => r.requirement === "Reference review limit",
    ),
  );
  const criteria = [
    { label: "Evidence", concept: "C++" },
    { label: "Absolute error" },
    { label: "accuracy" },
    { label: "energy" },
  ];
  const doc =
    "# Absolute error\nWe used C++ for the analysis.\nInaccuracy is possible.\n# References\nEnergy and error";
  const findings = rubricEvidence(doc, criteria);
  assert.equal(findings.length, 4);
  assert(findings.every((item) => item.status === "manual"));
  assert.equal(
    doc.slice(findings[0].position.start, findings[0].position.end),
    "C++",
  );
  assert(findings.slice(1).every((item) => !item.position));
  console.log(
    "PASS numbered lists, grouped citations, duplicate identifiers, ambiguity, bounded ranges and manual criterion evidence",
  );
}
{
  const sides = proposals(
    "Left margin 2 cm, right margin 1 inch. Top margin: 22 mm. 1.1 cm bottom margin.",
  );
  assert.deepEqual(Object.fromEntries(sides.map((x) => [x.key, x.value])), {
    margin: 20,
    rightMargin: 25.4,
    topMargin: 22,
    bottomMargin: 11,
  });
  assert.equal(proposals("All margins 2.5 cm.")[0].allSides, true);
  assert(!proposals("Left margin 20 mm.")[0].allSides);
  for (const text of [
    "Left and right margins 1 inch.",
    "Margins: 2 cm. Top margin: 3 cm.",
    "Either 25 mm or 20 mm left margin.",
    "Gutter margin 5 mm.",
  ])
    assert.deepEqual(proposals(text), []);
  console.log(
    "PASS all-side and individual margin evidence, conflicting values withheld",
  );
}

import { compareBriefs } from "../web/brief.js";
{
  const a = {
    name: "rubric.pdf",
    text: "At least 1,200 words. Submit as PDF. All margins: 25 mm. Include 2 figures.",
  };
  const b = {
    name: "school.txt",
    text: "At most 850 words. Submit as DOCX. Right margin: 2 cm. Include 2 figures.",
  };
  const result = compareBriefs([a, b]);
  assert.deepEqual(
    result.list.map((x) => x.key),
    ["figures"],
  );
  assert.match(result.list[0].source, /rubric\.pdf.*school\.txt/);
  assert.deepEqual(result.conflicts.sort(), [
    "format",
    "margin",
    "max",
    "min",
    "rightMargin",
  ]);
  assert.deepEqual(
    compareBriefs([
      { text: "At most 50 words. At most 70 words." },
      { text: "At most 50 words." },
    ]).list,
    [],
  );
  assert.throws(() => compareBriefs(Array(6).fill(a)));
  assert.equal(compareBriefs([a, { text: "x".repeat(50001) }]).limited, true);
  assert.deepEqual(compareBriefs([a, { text: "row\n".repeat(601) }]).list, []);
  console.log(
    "PASS combined brief provenance, overlapping guidance, size and conflict boundaries",
  );
}

import { questionEvidence } from "../web/evidence.js";
{
  const draft =
    "🧪 Report\nGarcía (2022a) found a difference (O’Neil et al., 2021; Ren & Xu, 2020, p. 42).\nReferences\nGarcía, P. (2022a). Title.\nO'Neil, J. (2021). Method.\nO'Neil, B. (2021). Data.\nRen, L. (2019). Work.\nAppendix\nRen, L. (2020). Not a source.";
  const report = citationChecks(draft),
    hit = (key) => report.find((r) => r.requirement === key);
  assert.equal(hit("Author–date key").status, "pass");
  const dupe = hit("Ambiguous author–date reference");
  assert.equal(dupe.status, "manual");
  assert.equal(dupe.position.line, 5);
  const pos = hit("Author–date reference").position;
  assert.equal(draft.slice(pos.start, pos.end), "Ren & Xu, 2020, p. 42");
  assert.equal(hit("Reference without an author–date match").position.line, 7);
  assert(
    !citationChecks("The interval (2019–2022) contains 2020.").some((r) =>
      r.requirement.includes("Author"),
    ),
  );
  assert(
    citationChecks("(Chen, 2022)\nReferences\nChen, X. (2022b). Text.").some(
      (r) => r.status === "manual" && r.requirement === "Author–date reference",
    ),
  );
  assert(
    citationChecks("(a) ".repeat(5100) + "(Smith, 2020)").every(
      (r) => r.status !== "issue",
    ),
  );
  const list = questionEvidence(
    "🧪 Results\nQuestion 1: Done.\nQ2. What is the mean?\nQ3) Trial\nQ3. Duplicate\n4. Item\nA5. TBD\nReferences\n6. Sharma",
    6,
  );
  assert.deepEqual(
    list.map((x) => x.status),
    ["pass", "manual", "manual", "manual", "manual", "issue"],
  );
  assert.equal(list[0].position.line, 2);
  assert.match(list[2].evidence, /Repeated/);
  assert.equal(questionEvidence("Q1: A", 101).length, 0);
  assert.equal(
    questionEvidence("1. list\nAnswer 1: New paragraph", 1)[0].position.line,
    2,
  );
  const paper =
    "Answer all questions.\nQ1. Analyse the results.\nQ2. Explain.\nRequired sections:\n- Methods\n- Results\nRubric:\nCalibration: 30%\nData interpretation: 70%";
  assert.deepEqual(
    Object.fromEntries(proposals(paper).map((x) => [x.key, x.value])),
    {
      questions: 2,
      headings: "Methods\nResults",
      reviewCriteria: "Calibration\nData interpretation",
    },
  );
  for (const source of [
    "Answer all questions.\nQ1: Write.\nQ3: Explain.",
    "Answer all questions.\nQ1: Write.\nQ2: Explain.\nChoose any one.",
    "Required headings:\n- Theory\n- Optional method",
    "Marking rubric:\nEvidence: 60%\nReasoning: 55%",
    "Rubric:\nEvidence 8 marks\nEvidence 2 marks",
    "Rubric:\nCriterion 0 marks\nContent 10 marks",
  ])
    assert.deepEqual(proposals(source), [], source);
  assert.deepEqual(
    proposals("Criteria | Marks\nModel choice 5\nResidual error 4\nTotal 9")[0]
      .value,
    "Model choice\nResidual error",
  );
  console.log(
    "PASS structured question papers, opt-in rubric evidence, author-year keys, ambiguity and missing response guards",
  );
}

import { identifySlides, mergeDeck } from "../web/deck.js";
{
  const a = { id: "a", html: "Title", notes: "Intro" };
  const b = { id: "b", html: "Figure", notes: "Units" };
  const c = { id: "c", html: "Results", notes: "" };
  const deck = (...slides) => ({ title: "Seminar", slides });
  const base = deck(a, b);
  assert.equal(identifySlides([{ html: "Title" }])[0].id, "legacy-0");
  assert.throws(() => identifySlides([a, a]));
  assert.throws(() => identifySlides([{ html: "Notes", notes: 2 }]));
  assert.deepEqual(
    mergeDeck(
      base,
      deck({ ...a, notes: "New" }, b),
      deck(b, { ...a, html: "Overview" }),
    ).slides,
    [b, { ...a, html: "Overview", notes: "New" }],
  );
  assert.deepEqual(
    mergeDeck(base, deck(a, b, c), deck(a, b, { ...c, id: "d" })).slides.map(
      (s) => s.id,
    ),
    ["a", "b", "d", "c"],
  );
  assert.throws(() =>
    mergeDeck(base, deck(a), deck(a, { ...b, notes: "Edited" })),
  );
  assert.throws(() => mergeDeck(base, deck(a), deck(b)));
  assert.throws(() => mergeDeck(deck(a, b, c), deck(b, a, c), deck(a, c, b)));
  assert.throws(() =>
    mergeDeck(base, deck(a, { ...b, html: "X" }), deck(a, { ...b, html: "Y" })),
  );
  console.log(
    "PASS slide identity, concurrent appends, notes, reorders, conflicting changes and deletion",
  );
}

import {
  localTime,
  instant,
  events,
  alertFor,
  includesPath,
  calendarText,
} from "../web/agenda.js";
{
  const due = "2027-01-09T14:30:00.000Z",
    now = Date.parse(due) - 21600000;
  const task = { id: "1", title: "Math", due };
  const project = {
    id: "2",
    project: true,
    path: "Motion / Samples",
    lead: 6,
    due,
  };
  assert.equal(instant(localTime(due)), due);
  assert.throws(() => instant("2027-02-29T21:30"));
  assert.ok(includesPath("Lab / Results", "Lab"));
  assert.ok(!includesPath("Laboratory", "Lab"));
  assert.equal(alertFor(project, now), "Due soon");
  assert.equal(alertFor(project, now - 1), "");
  assert.equal(
    alertFor({ ...task, status: "revision" }, now),
    "Revision requested",
  );
  assert.equal(
    alertFor({ ...task, status: "graded" }, now),
    "Feedback available",
  );
  assert.equal(alertFor({ ...task, status: "submitted" }, now), "");
  assert.equal(alertFor({ ...task, owner: true }, now + 21600001), "");
  assert.equal(alertFor({ ...project, complete: true }, now), "");
  const list = events([task], [project, { id: "no-date", project: true }]);
  assert.equal(list.length, 2);
  const cal = calendarText(
    [...list, { ...task, title: "गणित".repeat(40) + ",x;\r\nBEGIN:VALARM" }],
    now,
  );
  assert.equal(cal.split("\r\nBEGIN:VALARM").length, 4);
  assert.ok(
    cal.includes("TRIGGER:-PT6H") && cal.includes("DTSTART:20270109T143000Z"),
  );
  assert.ok(cal.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(
    cal
      .replaceAll("\r\n ", "")
      .includes("गणित".repeat(40) + "\\,x\\; BEGIN:VALARM"),
  );
  console.log(
    "PASS path boundaries, project and class reminders, Unicode calendar folding and line injection prevention",
  );
}

import { sameRecord } from "../web/merge.js";
{
  assert.ok(
    sameRecord(
      { title: "A", refs: [{ id: 1, name: "B" }] },
      { refs: [{ name: "B", id: 1 }], title: "A" },
    ),
  );
  assert.ok(!sameRecord(["a", "b"], ["b", "a"]));
  assert.ok(!sameRecord({ a: 1 }, { b: 1 }));
  const deck = (html, notes) => ({ slides: [{ html, notes, id: "week1" }] });
  const rows = (title, body) => "<h2>" + title + "</h2><p>" + body + "</p>";
  const old = deck(rows("Week 1", "Period"), "Compare\nDiscuss"),
    a = deck(rows("Week 2", "Period"), "Measure\nDiscuss"),
    b = deck(rows("Week 1", "Time &amp; position"), "Compare\nConclude");
  const snapshot = structuredClone([old, a, b]);
  for (const [left, right] of [
    [a, b],
    [b, a],
  ]) {
    assert.deepEqual(
      mergeDeck(old, left, right),
      deck(rows("Week 2", "Time &amp; position"), "Measure\nConclude"),
    );
  }
  assert.deepEqual([old, a, b], snapshot);
  for (const value of [
    rows("Week 3", "Period"),
    "<h1>Week 1</h1><p>Force</p>",
    "<h2>Week 1</h2><p><b>Force</b></p>",
    rows("Week 1", "Period") + "<p>New</p>",
  ]) {
    assert.throws(() => mergeDeck(old, a, deck(value, "Compare\nDiscuss")));
  }
  assert.throws(() =>
    mergeDeck(old, a, deck(old.slides[0].html, "Test\nDiscuss")),
  );
  assert.throws(() =>
    mergeDeck(deck("A", "A\nA"), deck("A", "A\nB"), deck("A", "B\nA")),
  );
  console.log(
    "PASS same-slide paragraph and line merges, reordered JSON keys, structural and overlapping edits",
  );
}

import { sectionRules, sectionChecks } from "../web/section-review.js";
{
  const rules = sectionRules("Abstract | 2 | 3\nMethods | 3 | 3\nMissing | 0 | 10");
  const draft = "# Abstract\r\nTwo words.\r\n# Methods\n試験 data\n## Detail\nthird\n# Results\nignored\n";
  const checks = sectionChecks(draft, rules);
  assert.deepEqual(checks.map((x) => x.status), ["pass", "pass", "manual"]);
  assert.equal(draft.slice(checks[0].position.start, checks[0].position.end), "# Abstract");
  assert.equal(sectionChecks("# Abstract\nOne", rules)[0].status, "issue");
  assert.equal(sectionChecks("# Abstract\n# ABSTRACT\nTwo words", rules)[0].status, "manual");
  assert.equal(sectionChecks("```\n# Abstract\nTwo words\n```", rules)[0].status, "manual");
  assert.throws(() => sectionRules("A | 20 | 1"));
  assert.throws(() => sectionRules("A | 0 | 1\na | 0 | 2"));
  assert.throws(() => sectionRules("A | 0 | 1 | extra"));
  console.log("PASS section word limits, Unicode, CRLF, nested headings, ambiguous and invalid rules");
}

{
  const result = compareBriefs([
    { name: "Brief", text: "Methods: 100–200 words. Abstract: maximum 250 words. Introduction: optional 200 words." },
    { name: "Rubric", text: 'Abstract: at least 100 words. Section "Data quality": 50 to 100 words.' },
  ]);
  assert.deepEqual(result.list, []);
  assert.deepEqual(result.sectionList.map(({heading,min,max}) => [heading,min,max]), [
    ["Methods",100,200],["Abstract",100,250],["Data quality",50,100],
  ]);
  assert.ok(result.sectionList[1].source.includes("Brief") && result.sectionList[1].source.includes("Rubric"));
  const conflict = compareBriefs([{ text: "Abstract: maximum 200 words\nAbstract: maximum 300 words" }]);
  assert.deepEqual(conflict.sectionList, []);
  assert.deepEqual(conflict.sectionConflicts, ["Abstract"]);
  console.log("PASS opt-in section brief limits, provenance, scope and conflicts");
}

import { submissionRoster } from "../web/insights.js";
{
  const due = "2027-01-01T12:00:00Z", students = [
    {id:1,first_name:"A"},{id:2,first_name:"B"},{id:3,first_name:"C"},
  ];
  const task = { due, submissions: [
    {uid:1,attempt:2,created:"2027-01-02T12:00:00Z",status:"revision"},
    {uid:1,attempt:1,created:"2027-01-01T11:00:00Z",status:"submitted"},
    {uid:2,attempt:1,created:"2027-01-02T12:00:00Z",status:"graded"},
    {uid:4,attempt:1,created:"2027-01-01T11:00:00Z",status:"graded"},
  ]};
  const actual = submissionRoster(task, students, Date.parse(due) + 1);
  assert.deepEqual(actual.map(x => [x.id,x.status,x.attempt,x.firstLate]), [
    [1,"revision",2,false],[2,"graded",1,true],[3,"overdue",0,null],
  ]);
  assert.equal(submissionRoster(task, students, Date.parse(due))[2].status, "missing");
  console.log("PASS submission tracking uses current roster, latest state and first-attempt deadlines");
}

import { canonicalDoi, stageReferences, duplicateHints } from "../web/reference-identity.js";
{
  assert.equal(canonicalDoi(" HTTPS://DOI.ORG/10.1234/ABC%2F7?tracking=1 "), "10.1234/abc/7");
  assert.equal(canonicalDoi("doi: 10.1234/ABC/7"), "10.1234/abc/7");
  assert.equal(canonicalDoi("http://dx.doi.org/10.1234/abc"), "10.1234/abc");
  assert.equal(canonicalDoi("10.1234/with whitespace"), "");
  assert.equal(canonicalDoi("https://doi.org/10.1234/%ZZ"), "");
  const base={ title:"Study of motion", issued:{"date-parts":[[2020]]}, author:[{family:"Rao"}] };
  const refs=[{...base,id:"old",DOI:"https://doi.org/10.1234/A"}];
  let id=0;
  const incoming=[
    {...base,DOI:"doi: 10.1234/a"},
    {...base,DOI:"10.1234/B",author:[{family:"Shah"}]},
    {...base,DOI:"",author:[{family:"Das"}]},
    {...base,DOI:"10.1234/b"},
  ];
  const result=stageReferences(refs,incoming,()=>String(++id));
  assert.equal(result.skipped,2);
  assert.equal(refs.length,1);
  assert.deepEqual(result.added.map(r=>r.DOI),["10.1234/b",""]);
  assert.equal(result.added[0].author[0].family,"Shah");
  assert.equal(duplicateHints([...refs,...result.added]).size,3);
  assert.ok(duplicateHints([...refs,{...base,DOI:"10.1234/a"}]).get(0)[0].includes("Same DOI"));
  assert.throws(()=>stageReferences(refs,[base,{title:" "}],()=>{throw Error("Should not generate ID");}),/needs a title/);
  assert.equal(duplicateHints([{...base,DOI:"invalid"}]).get(0)[0],"Check DOI syntax");
  console.log("PASS DOI normalization, duplicate skipping, ambiguous titles retained and atomic validation");
}
import { parseWeightedRubric } from "../web/weighted-rubric.js";
{
  const absolute = parseWeightedRubric("Rubric:\nCriterion | Maximum marks\nEvidence | 2.5\nReasoning | 3.25\nTotal | 5.75");
  assert.deepEqual(absolute.criteria, [{label:"Evidence",max:2.5},{label:"Reasoning",max:3.25}]);
  assert.equal(absolute.total,5.75);
  assert.equal(absolute.unit,"marks");
  const weighted = parseWeightedRubric("Marking rubric:\nModel choice: 33.33%\nResidual error: 66.67%");
  assert.equal(weighted.total,100);
  assert.equal(weighted.unit,"percent");
  assert.equal(parseWeightedRubric("Rubric out of 12\nEvidence 5 marks\nReasoning 7 marks").total,12);
  for (const input of [
    "Rubric:\nEvidence 5\nReasoning 7",
    "Rubric:\nEvidence 60%\nReasoning 50%",
    "Criteria | Marks\nEvidence | 5\nReasoning | 4\nTotal | 10",
    "Criteria | Marks\nEvidence | 5\n evidence | 4",
    "Criteria | Marks\nEvidence | 5\nReasoning | 4%",
    "Criteria | Marks\nEvidence | 5\nChoose one | 4",
    "Criteria | Marks\nEvidence | 5\nCorrection | -4",
    "Criteria | Marks\nEvidence | 5\nReasoning | 4\n\nExtra | 2",
    "Criteria | Marks\nEvidence | clear | 5\nReasoning | 4",
    "Rubric:\nEvidence 4 marks\nReasoning 6 marks\nRubric:\nEvidence 5 marks\nReasoning 5 marks",
    "Criteria | Marks\n"+Array.from({length:61},(_,i)=>"Criterion "+i+" | 1").join("\n"),
    "x".repeat(50001),
  ]) assert.throws(() => parseWeightedRubric(input), undefined, input);
  console.log("PASS weighted rubric totals, explicit units, review limits and ambiguous-source rejection");
}

import { deadlineCheck, parseDeadline } from "../web/deadline.js";
import { writingChecks } from "../web/writing.js";
import { lineLocator as writingPosition } from "../web/evidence.js";
{
  const instant = "2028-02-29T18:00:00.000Z";
  for (const value of ["29 February 2028 at 11:30 pm +05:30", "Feb 29, 2028 6:00 PM UTC", "2028-02-29T13:00-0500", "2028-03-01 00:00 UTC+0600", instant]) {
    assert.equal(parseDeadline(value),instant);
  }
  for (const value of ["2027-02-29T14:00Z","2027-13-01 00:00 UTC","2027-06-31 17:00Z",
    "12/03/2027 12:00Z","2027-05-01T09:00","Jun 2 2027 00:05 PM UTC",
    "2027-01-01 24:00Z","2027-01-01 13:70Z","2027-01-01 10:30 IST",
    "2027-01-01 08:30+14:01","2027-01-01 08:30-00:00","2027-01-01 08:30+02:66"]) {
    assert.equal(parseDeadline(value),null);
  }
  const first = {name:"Brief",text:"Submission deadline: Feb 29, 2028 6:00 PM UTC."};
  const duplicate = {name:"Rubric",text:"Submit by 2028-02-29 23:30 +0530"};
  const mixed = compareBriefs([first,duplicate,{text:"Methods: maximum 200 words."}]);
  assert.equal(mixed.list.length,1);
  assert.equal(mixed.list[0].value,instant);
  assert.match(mixed.list[0].source,/Brief.*Rubric/);
  assert.equal(mixed.sectionList[0].max,200);
  const conflict=compareBriefs([first,{text:"Due date: 2028-02-28 23:30 +0530"}]);
  assert.deepEqual(conflict.conflicts,["deadline"]);
  assert.equal(conflict.list.length,0);
  for (const other of [{...duplicate, notice:"OCR"}, {text:"Due on 4/5/2027"},{text:"Deadline: Friday"}]) {
    const result=compareBriefs([first,other]);
    assert.equal(result.deadlineUnclear,true);
    assert.equal(result.list.length,0);
  }
  for (const text of ["Example: due 2028-02-29 12:00Z", "Optional deadline: 2028-02-29 12:00Z", "Not due 2028-02-29 12:00Z"])
    assert.equal(proposals(text).length,0);
  assert.equal(deadlineCheck(instant,Date.parse(instant)).status,"issue");
  assert.match(deadlineCheck(instant,Date.parse(instant)-1).evidence,/within 24/);
  assert.match(deadlineCheck(instant,Date.parse(instant)-86400001).evidence,/Time remains/);
  assert.equal(deadlineCheck("tomorrow").due,undefined);
  console.log("PASS exact zoned deadlines, leap days, provenance, time boundaries and withheld ambiguous dates");
}
{
  const draft = "नमस्ते 🌍\r\nThese results shows a increase.\nWe recieved the the report.\n`teh` https://example.test/teh\n~~~js\nteh\n~~~\nTEH abc@teh.edu";
  const checks = writingChecks(draft,writingPosition(draft));
  assert.deepEqual(checks.map(x=>draft.slice(x.position.start,x.position.end)),
    ["results shows","a increase","recieved","the the"]);
  assert.ok(checks.every(x=>x.status==="manual"));
  assert.equal(checks[0].position.line,2);
  assert.equal(checks[2].position.line,3);
  assert.match(checks[2].evidence,/received/);
  const many="we teh ".repeat(4000);
  assert.equal(writingChecks(many,writingPosition(many)).length,81);
  console.log("PASS English writing prompts, code and URL exclusions, multilingual offsets and bounded review");
}

import { graphData, inspectColumns, series } from "../web/graph-data.js";
{
  const rows = [["ID", "a", "b"], ["one", "-2.4", ".5"], ["two", "1e2", "5"]];
  assert.deepEqual(inspectColumns(rows), {width:3, x:1, y:2, header:true});
  assert.deepEqual(series(rows,2,1,true), [[0.5,-2.4], [5,100]]);
  assert.equal(inspectColumns([["1e-5","1e3"],["5","3"]]).header, false);
  assert.throws(() => series(rows,1,1,true), /different/);
  assert.throws(() => series([["x","y"], ["1","2"],["3"]],0,1,true), /Row 3, column 2/);
  for (const text of ["1,2\n3,0x11","1,2\n,7","1,2\n3,","1,2\n3,1e14","1,2\n4,=2","2,3,4\n4,3,2","1,2\n".repeat(1001)])
    assert.throws(()=>graphData(text, "Time", "Value"));
  assert.equal(graphData("1,2\r\n".repeat(1000), "x", "y").rows.length,1000);
  assert.throws(()=>graphData("1,2\n2,4"," ","a"));
  console.log("PASS worksheet column mapping, finite decimal values, missing rows and graph limits");
}

import { reviseReference, matchesReference } from "../web/reference-identity.js";
{
  const originals = [
    { id:"alpha", title:"Optics", author:[{family:"Lee", given:"M"}, {literal:"Research Group"}],
      issued:{"date-parts":[[2020,12,15]]}, volume:"2", DOI:"10.1234/sample" },
    { id:"beta", title:"Tests", DOI:"10.1234/other" }
  ];
  const fields = {title:"Revised", family:"Li", given:"M", year:"2021", journal:"Series", doi:"https://doi.org/10.1234/SAMPLE"};
  const next = reviseReference(originals,0,fields);
  assert.equal(next.id,"alpha");
  assert.equal(next.DOI,"10.1234/sample");
  assert.equal(next.volume,"2");
  assert.equal(next.author[1].literal,"Research Group");
  assert.deepEqual(next.issued["date-parts"],[[2021,12,15]]);
  assert.equal(originals[0].author[0].family,"Lee");
  assert(matchesReference(next,"GROUP revised 2021"));
  assert(!matchesReference(next,"2020"));
  for(const doi of ["wrong","doi:10.1234/OTHER"]) assert.throws(()=>reviseReference(originals,0,{...fields,doi}));
  console.log("PASS reference changes preserve stable IDs, coauthors and dates and reject DOI collisions");
}

import { revisionStep } from "../web/review-actions.js";
{
  const heading = {requirement:"Heading: Results", status:"issue"};
  assert.equal(revisionStep(heading).severity,"High");
  assert.equal(revisionStep({...heading,status:"manual"}).severity,"Review");
  assert.deepEqual(revisionStep({...heading,status:"pass"}),{severity:"None",action:""});
  assert.match(revisionStep({requirement:"Line spacing",status:"issue"}).action,/Layout/);
  assert.match(revisionStep({requirement:"Linked citation",status:"issue"}).action,/publication/);
  console.log("PASS revision priorities, corrective guidance and manual uncertainty");
}

import { learnerProgress } from "../web/insights.js";
{
  const rows = [
    {
      t: { title: "Second", due: "2027-01-03T01:00:00Z" },
      max: 10,
      latest: [
        {
          uid: 2,
          status: "revision",
          scores: [8],
          attempt: 2,
          feedback: "Recheck",
        },
        { uid: 3, status: "graded", scores: [9], feedback: "Other student" },
      ],
    },
    {
      t: { title: "First", due: "2027-01-01T01:00:00Z" },
      max: 5,
      latest: [{ uid: 2, status: "graded", scores: [0], attempt: 1 }],
    },
  ];
  const now = Date.parse("2027-01-02T00:00:00Z");
  const history = learnerProgress(rows, 2, now);
  assert.deepEqual(
    history.map((r) => [r.title, r.mark, r.attempts]),
    [
      ["First", 0, 1],
      ["Second", null, 2],
    ],
  );
  assert.equal(history[1].feedback, "Recheck");
  assert(!JSON.stringify(history).includes("Other student"));
  assert.deepEqual(
    learnerProgress(rows, 5, now).map((r) => r.status),
    ["overdue", "missing"],
  );
  console.log(
    "PASS teacher progress separates final zero from pending marks and isolates learner feedback",
  );
}

import { fileChecks, pageBounds } from "../web/file-review.js";
{
  const suggested = input => Object.fromEntries(proposals(input).map(x=>[x.key,x.value]));
  for (const text of ["Between 3 and 6 pages.", "Report length 3–6 pages.", "At least 3 pages and at most 6 pages."]) {
    assert.deepEqual(suggested(text), {minPages:3, pages:6});
  }
  assert.deepEqual(suggested("Exactly 3 pages."),{minPages:3,pages:3});
  for (const text of ["At least 3 pages per section.", "Minimum 3 pages or a poster.", "Exactly 2 pages excluding the cover.", "At most 2.5 pages.", "3–2 pages.", "About 4 to 6 pages."])
    assert.deepEqual(suggested(text), {});
  for (const text of ["Maximum 2 pages.", "At least 4 pages."]) {
    const comparison = compareBriefs([{text:"Exactly 3 pages."},{text}]);
    assert.deepEqual(comparison.list,[]);
    assert.deepEqual(new Set(comparison.conflicts),new Set(["minPages","pages"]));
  }
  for(const key of [0,-1,"1.1",true,[1],1000]) assert.throws(()=>pageBounds({pages:key}));
  assert.throws(()=>pageBounds({pages:"3",minPages:4}));
  for(const pages of [1,2,3,4,5]) {
    const checks=fileChecks({format:"pdf",minPages:2,pages:"4"},{format:"pdf",pages});
    assert.equal(checks[0].status,"pass");
    assert.equal(checks[1].status,pages>=2 && pages<=4?"pass":"issue");
  }
  for(const source of [null, {format:"docx",pages:3},{format:"pdf",pages:"3"},{format:"pdf",pages:101}])
    assert.equal(fileChecks({pages:"5"},source)[0].status,"manual");
  assert.equal(fileChecks({format:"txt"},{format:"md"})[0].status,"issue");
  assert.equal(fileChecks({format:"txt"})[0].status,"manual");
  console.log("PASS physical file evidence, PDF limits, conflicting page rules and draft fallback");
}

import { questionGroups } from "../web/question-paper.js";
import { paperEvidence } from "../web/evidence.js";
{
  const paper =
    "Answer all questions.\nQ1(a). Define speed.\nQ1(b). Calculate acceleration.\nAnswer any two of the following questions.\nQ2. Draw.\nQ3. Compute.\nQ4. Explain.";
  const plan = "All: Q1(a), Q1(b)\nAny 2: Q2, Q3, Q4";
  assert.equal(proposals(paper)[0].value, plan);
  assert.equal(
    proposals("Answer any 1 question.\nQ1. First.\nQ2. Second.")[0].value,
    "Any 1: Q1, Q2",
  );
  assert.equal(
    proposals("Answer any 2 questions.\nQ1. First.\nQ2. Second.\nQ3. Third.")[0]
      .value,
    "Any 2: Q1, Q2, Q3",
  );
  assert.equal(proposals(paper.replace("Q1(a)", "Q1. (a)"))[0].value,plan);
  assert.equal(questionEvidence("Q1. Explain acceleration.",1)[0].status, "manual");
  assert.equal(questionEvidence("Q1(a) Only one part.",1)[0].status,"manual");
  const rules = questionGroups(plan, 0);
  const review = (text) => paperEvidence(text, rules);
  const text =
    "📕 Motion\nA1(a): Distance per unit time.\nAnswer 1(b) 5 m/s²\nQ2. Graph attached.\nA4: At rest.\nReferences\nQ3. Ignored.";
  assert.deepEqual(
    review(text).map((x) => x.status),
    Array(5).fill("pass"),
  );
  const position = review(text)[1].position;
  assert.equal(text.slice(position.start, position.end), "Answer 1(b) 5 m/s²");
  assert.equal(position.line, 3);
  assert.deepEqual(
    review("A1(a) 30\nQ2. Describe motion.\nQ4. TBD").map((x) => x.status),
    ["pass", "issue", "manual", "manual", "manual"],
  );
  assert.equal(review("A3. X\nA3. Y")[2].status, "issue");
  assert.equal(review("A3. X\nA2. Y\nA4. Z")[2].status, "manual");
  assert.equal(review("Q1(a) What is speed?")[0].status, "manual");
  assert.equal(review("Q1. whole")[0].status, "issue");
  assert.equal(review("A1(a) Okay\nA1(a) Twice")[0].status, "manual");
  assert.equal(
    review("A1(a) 3\nA1(b) 7\nA3. X\nA4. Y").some(
      (x) => x.requirement === "Question 2",
    ),
    false,
  );
  for (const bad of [
    "All: Q1, Q1(a)",
    "All: Q2(a)\nAll: Q2",
    "All: Q1, Q1",
    "Any 3: Q1, Q2",
    "All: Q101",
    "All: Q1()\n",
    "Any 0: Q1",
    "All: Q1(a), Q1(A)",
    "All: Q1(a), Q1(b)".repeat(180),
  ])
    assert.throws(() => questionGroups(bad, 0));
  assert.throws(() => questionGroups(plan, 4));
  for (const source of [
    paper.replace("Q4.", "Q5."),
    paper.replace("Q1(b)", "Q1(c)"),
    paper.replace("any two", "any five"),
    paper + "\nEither group is optional.",
    paper.replace("Q3.", "Q2."),
    paper.replace("Q3.", "Q3(a)."),
  ])
    assert.equal(
      proposals(source).some((x) => x.key === "questionPlan"),
      false,
    );
  assert.deepEqual(
    compareBriefs([
      { text: paper },
      { text: paper.replace("any two", "any one") },
    ]).conflicts,
    ["questionPlan"],
  );
  const mixed = compareBriefs([
    { text: paper },
    { text: "Answer 3 questions." },
  ]);
  assert.equal(mixed.list.length, 0);
  assert.deepEqual(mixed.conflicts.sort(), ["questionPlan", "questions"]);
  console.log(
    "PASS required subparts, elective questions, copied prompts, ambiguity and exact answer jumps",
  );
}

import { folioNumber, folioLabel } from "../web/folios.js";
{
  assert.equal(folioNumber(8, true, { pageStart: 0 }), 0);
  assert.equal(folioNumber(8, false, { pageStart: 1 }), 9);
  assert.equal(folioNumber(8, true, { pageStart: -5 }), 9);
  assert.equal(folioLabel(1994, "upperRoman"), "MCMXCIV");
  assert.equal(folioLabel(49, "lowerRoman"), "xlix");
  assert.equal(folioLabel(4000, "lowerRoman"), "4000");
  const plan = "Any 1: Q1(a)+Q1(b), Q2(a)+Q2(b)";
  const input = "Answer any one question, including all parts.\nQ1(a) Speed.\nQ1(b) Time.\nQ2(a) Mass.\nQ2(b) Length.";
  assert.equal(proposals(input)[0].value, plan);
  const review = (text) => paperEvidence(text, questionGroups(plan, 0));
  assert.deepEqual(review("A1(a) 3\nA2(b) 5").map((r) => r.status), ["issue", "pass","issue","issue","pass"]);
  const answer = "A2(a) 3\nA2(b) 5";
  assert.deepEqual(review(answer).map((r) => r.status), ["pass","pass","pass"]);
  assert.equal(review(answer + "\nA2(a) 5")[0].status, "manual");
  assert.equal(review(answer + "\nA1(a) 5").at(2).status, "manual");
  for (const invalid of ["Any 2: Q1(a)+Q1(b)", "All: Q1(a)+Q2(b)", "Any 1: Q1(a)+, Q2"])
    assert.throws(() => questionGroups(invalid, 0));
  console.log("PASS section counters and grouped multipart choices");
}
