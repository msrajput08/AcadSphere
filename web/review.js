import { accessChecks } from "./document-access.js";
import { questionGroups } from "./question-paper.js";
import { fileChecks, pageBounds } from "./file-review.js";
import { revisionStep } from "./review-actions.js";
import { objectEvidence } from "./object-review.js";
import { canonicalDoi, duplicateHints } from "./reference-identity.js";
import { writingChecks } from "./writing.js";
import { noteBody } from "./fields.js";
import { calendarText, instant, localTime } from "./agenda.js";
import { deadlineCheck } from "./deadline.js";
import {
  questionEvidence,
  paperEvidence,
  citationChecks,
  rubricEvidence,
  lineLocator,
} from "./evidence.js";
import { collectFindings, submissionRoster } from "./insights.js";
import { sectionRules, sectionChecks } from "./section-review.js";
import { bands, achievement } from "./bands.js";
import { compareBriefs } from "./brief.js";
import { reviewRubricSource } from "./weighted-rubric.js";
import { progress } from "./progress.js";
import {
  $,
  all,
  user,
  plans,
  app,
  page,
  take,
  transfer,
  files,
  openFile,
  api,
  form,
  field,
  select,
  submit,
  modal,
  dialog,
  login,
  on,
  toast,
  table,
  csv,
  download,
  e,
  catalog,
  query,
  convert,
  scanField,
  scanLabel,
  icon,
  icons,
} from "./ui.js";
import { verifyDraft, scoreRubric } from "../public/core.mjs";
import purify from "dompurify";
const clean = (html) =>
  purify.sanitize(html || "", {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "input", "button", "form"],
    FORBID_ATTR: ["id", "style", "name"],
  });
const classes = (action, d) => api("classes", { action, ...d });
const rules = (r = {}) =>
  field(
    "headings",
    "Required headings, one per line",
    r.headings || "",
    "area",
  ) +
  '<div class="split">' +
  field("min", "Minimum words", r.min ?? 0, "number", 'min="0" required') +
  field("max", "Maximum words", r.max ?? 100000, "number", 'min="0" required') +
  field("figures", "Minimum images", r.figures ?? 0, "number", 'min="0"') +
  field("tables", "Minimum tables", r.tables ?? 0, "number", 'min="0"') +
  field(
    "questions",
    "Questions (Q1…Qn)",
    r.questions ?? 0,
    "number",
    'min="0" max="100"',
  ) +
  field("minPages", "Minimum PDF pages", r.minPages || "", "number", 'min="1" max="999"') +
  field("pages", "Maximum PDF pages", r.pages || "", "number", 'min="1" max="999"') +
  field(
    "margin",
    "Left margin (mm)",
    r.margin ?? "",
    "number",
    'min="0" step="0.01"',
  ) +
  ["right", "top", "bottom"]
    .map((side) =>
      field(
        side + "Margin",
        side[0].toUpperCase() + side.slice(1) + " margin (mm)",
        r[side + "Margin"] ?? "",
        "number",
        'min="0" step="0.01"',
      ),
    )
    .join("") +
  field("font", "Default body font", r.font || "", "text", 'maxlength="60"') +
  field(
    "size",
    "Default size (pt)",
    r.size || "",
    "number",
    'min="1" max="120" step="0.5"',
  ) +
  field(
    "spacing",
    "Default line spacing",
    r.spacing || "",
    "number",
    'min="0.5" max="5" step="0.01"',
  ) +
  select(
    "format",
    "Required file",
    ["Any", "docx", "pdf", "md", "txt"],
    r.format,
  ) +
  "</div>" +
  '<small>Set both limits to the same number for an exact length. Page checks count every page of an imported PDF, including the cover and references.</small>' +
  '<details id="paperRules"' + (r.questionPlan ? " open" : "") + '><summary>Question choices and subparts</summary>' +
  '<p class="hint">Set Questions to 0 to use a plan. List required answers and choices on separate lines. Label each response in your work, for example A1(a). Use + to group parts into one choice. For example, Any 1: Q2(a)+Q2(b), Q3 means both parts of Q2 or all of Q3. Only labels and text are checked.</p>' +
  field("questionPlan", "Question plan", r.questionPlan || "", "area",
    'maxlength="2500" placeholder="All: Q1(a), Q1(b)&#10;Any 2: Q2, Q3, Q4"') +
  "</details>" +
  '<details id="diagramRules"><summary>Figures and captions</summary><small>Check labels in embedded image descriptions and neighboring captions. Review visual accuracy yourself.</small>' +
  field("diagramLabels", "Required diagram labels, one per line", r.diagramLabels || "", "area", 'maxlength="3629"') +
  '<label><input type="checkbox" name="numberCaptions" '+(r.numberCaptions?"checked":"")+'> Require sequential captions such as Figure 1. Distance or Table 1. Results</label></details>' +
  '<details><summary>Section word limits</summary><p class="hint">One line per exact marked heading: Heading | minimum | maximum. Example: Abstract | 100 | 250. Counts section text including nested sections, excluding marked headings and fenced code.</p>' +
  field("sectionLimits", "Section word limits", r.sectionLimits || "", "area", 'maxlength="6000" placeholder="Abstract | 100 | 250"') +
  "</details>";
function scanNotice(body) {
  return (
    scanLabel(body) +
    " OCR · " +
    body.ocr
      .map(
        ({ page, confidence, recognized }) =>
          "page " +
          page +
          " (" +
          (recognized
            ? "engine score " + confidence + "/100"
            : "no text recovered") +
          ")",
      )
      .join(", ") +
    ". Verify all text, equations and page structure against the original."
  );
}
function textOf(html, mask = false) {
  const doc = new DOMParser().parseFromString(clean(html), "text/html");
  // Preserve offsets when removing note markers or code from citation matching.
  if (mask)
    for (const n of doc.querySelectorAll(
      "[data-academic=endnote],[data-academic=footnote],code,pre",
    ))
      n.textContent = n.textContent.replace(/[^\r\n]/g, " ");
  for (const br of doc.querySelectorAll("br")) br.replaceWith("\n");
  for (const cell of doc.querySelectorAll("th,td")) cell.append(" ");
  for (const row of doc.querySelectorAll("tr")) row.append("\n");
  return [...doc.body.children]
    .map(
      (a) =>
        (/^H[1-6]$/.test(a.tagName) ? "#".repeat(+a.tagName[1]) + " " : "") +
        a.textContent,
    )
    .join("\n");
}
function assess(body, r, explicit, rubric = [], original) {
  if (+r.min > +r.max)
    throw Error("Minimum words cannot exceed maximum words.");
  const doc = new DOMParser().parseFromString(clean(body.html), "text/html");
  const text = explicit ?? textOf(body.html);
  const { words, checks } = verifyDraft(
    text,
    (r.headings || "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
    Number(r.min || 0),
    Number(r.max ?? 100000),
  );
  const add = (requirement, pass, evidence, fix) =>
    checks.push({
      requirement,
      status: pass == null ? "manual" : pass ? "pass" : "issue",
      evidence: evidence + (pass ? "" : " · " + fix),
    });
  for (let x of checks)
    if (x.status === "issue")
      x.evidence += x.requirement.startsWith("Heading")
        ? " · Add a marked heading using # or the editor."
        : " · Revise the length or check counting rules.";
  const normalize = (value) =>
    value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
  let sections = new Map(),
    active = null,
    offset = 0,
    line = 0;
  for (const part of text.split("\n")) {
    line++;
    const heading = part.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      active = {
        start: offset,
        end: offset + part.length,
        line,
        filled: false,
      };
      const key = normalize(heading[1]);
      if (!sections.has(key)) sections.set(key, active);
    } else if (active && part.trim()) active.filled = true;
    offset += part.length + 1;
  }
  for (const item of checks) {
    if (!item.requirement.startsWith("Heading: ")) continue;
    const title = item.requirement.slice(9),
      position = sections.get(normalize(title));
    if (!position) continue;
    item.position = position;
    item.evidence = "Matching heading on line " + position.line;
    if (!position.filled) {
      add(
        "Section text: " + title,
        null,
        "No paragraph text found before the next heading",
        "Review any figures or subsections and add an explanation if required.",
      );
      checks.at(-1).position = position;
    }
  }
  const locate = lineLocator(text);
  try {
    checks.push(...sectionChecks(text, sectionRules(r.sectionLimits)));
  } catch (error) {
    add("Section word limits", null, error.message, "Correct the section limits before relying on this check.");
  }
  const images = [...doc.images];
  checks.push(...objectEvidence(doc,body,r,text,locate));
  try {
    const groups = questionGroups(r.questionPlan, r.questions);
    checks.push(...(groups.length
      ? paperEvidence(text, groups, locate)
      : questionEvidence(text, Number(r.questions), locate)));
  } catch (error) {
    add("Question plan", null, error.message, "Resolve the plan before relying on question checks.");
  }
  const physical = fileChecks(r, original);
  checks.push(...physical);
  for (const side of ["left", "right", "top", "bottom"]) {
    const required = r[side === "left" ? "margin" : side + "Margin"];
    if (required == null || required === "") continue;
    const sections = body.margins?.length
      ? body.margins
      : Array.isArray(body.layout?.sections) && body.layout.sections.length
        ? body.layout.sections
            .slice(0, 200)
            .map((x) => ({ [side]: x?.[side] ?? body.layout.margin }))
        : [null];
    for (const [index, section] of sections.entries()) {
      // Studio uses a uniform page inset. A missing DOCX value is inherited
      // and must not be filled from the first section or a different side.
      const actual = section
        ? section[side]
        : side === "left"
          ? (body.margin ?? body.layout?.margin)
          : body.layout?.margin;
      const heading = index
        ? "Section " + (index + 1) + " " + side + " margin"
        : side[0].toUpperCase() + side.slice(1) + " margin " + required + " mm";
      add(
        heading,
        actual == null ? null : Math.abs(+actual - Number(required)) < 0.2,
        actual == null
          ? "No explicit value for this section"
          : actual + " mm · required " + required + " mm",
        "Compare this section with the brief and inspect the final export.",
      );
    }
  }
  for (const [key, name] of [
    ["font", "body font"],
    ["size", "size (pt)"],
    ["spacing", "line spacing"],
  ]) {
    if (!r[key]) continue;
    const actual = body.layout?.[key];
    const overrides = (body.overrides || []).filter(
      ([k, n]) =>
        k === key && normalize(String(n)) !== normalize(String(r[key])),
    );
    if (overrides.length)
      add(
        "Local formatting · " + name,
        null,
        "Different values in body text · " +
          overrides.map((x) => x[1]).join(", "),
        "Inspect emphasis and intentional style changes.",
      );
    const match =
      actual == null
        ? null
        : key === "font"
          ? normalize(String(actual)) === normalize(String(r[key]))
          : Math.abs(+actual - Number(r[key])) < 0.01;
    add(
      "Default " + name + " · " + r[key],
      match,
      actual == null
        ? "Default not available"
        : "Default value " +
            actual +
            " · paragraph and run overrides need review",
      "Compare the Normal style or editor layout with the brief.",
    );
  }
  if (doc.querySelector("[data-academic=revision]"))
    add(
      "Pending revisions",
      null,
      "Tracked changes affect the word count.",
      "Resolve changes before checking the final draft.",
    );
  const headings = [...doc.querySelectorAll("h1,h2,h3,h4,h5,h6")];
  for (let i = 1; i < headings.length; i++) {
    const node = headings[i],
      previous = headings[i - 1];
    if (+node.tagName[1] <= +previous.tagName[1] + 1) continue;
    add(
      "Heading order",
      null,
      previous.tagName +
        " to " +
        node.tagName +
        " at " +
        node.textContent.slice(0, 100),
      "Check whether an intermediate heading is missing.",
    );
    const start = text.indexOf(node.textContent);
    if (start >= 0)
      checks.at(-1).position = locate(start, node.textContent.length);
  }
  if (images.length)
    add(
      "Image descriptions",
      images.every((x) => x.alt.trim()),
      images.filter((x) => !x.alt.trim()).length + " images lack alt text",
      "Describe each image and review meaning.",
    );
  // A header cell indicates markup, not that its text or relationships are meaningful.
  // A data-only table may be for layout; request review rather than declare failure.
  if (body.html && !["pdf", "txt", "md"].includes(body.ext)) {
    accessChecks(doc, add);
    const tables = [...doc.querySelectorAll("table")];
    for (const [index, table] of tables.entries()) {
      const owned = [...table.querySelectorAll("th,td")].filter(cell => cell.closest("table") === table);
      const header = owned.filter(cell => cell.tagName === "TH" && cell.textContent.trim());
      add(
        "Table " + (index + 1) + " header markup",
        header.length ? true : null,
        header.length ? header.length + " non-empty header cells detected" : "No non-empty header cells detected",
        "If this is a data table, identify its headers in the original document."
      );
      if (owned.some(cell => cell.colSpan > 1 || cell.rowSpan > 1 || cell.querySelector("table"))) {
        add(
          "Table " + (index + 1) + " complex structure",
          null,
          "Merged or nested cells detected",
          "Check reading order and header-to-data relationships in the original."
        );
      }
    }
  }
  const masked = body.html ? textOf(body.html, true) : text;
  const sourceText = masked.length === text.length ? masked : text;
  checks.push(...citationChecks(sourceText, body.refs?.length || 0, locate));
  const criteria = rubric.length
    ? rubric
    : String(r.reviewCriteria || "")
        .split(/\r?\n/)
        .filter((x) => x.trim())
        .map((label) => ({ label }));
  if (criteria.length > 60) throw Error("Review up to 60 criteria at a time.");
  checks.push(...rubricEvidence(sourceText, criteria, locate));
  const linked = [...doc.querySelectorAll('[data-academic="citation"]')],
    used = new Set(linked.map((el) => el.dataset.target));
  let citationOffset = 0;
  const sources = Array.isArray(body.refs) ? body.refs : [];
  const doiIndex = new Set(), sourceIndex = new Map();
  const ambiguous = new Set();
  for (const ref of sources) {
    if (ref.id && sourceIndex.has(ref.id)) ambiguous.add(ref.id);
    if (ref.id) sourceIndex.set(ref.id,ref);
    const raw = ref.DOI || ref.doi;
    const doi = canonicalDoi(raw);
    if (raw && !doi)
      add("Source identifier syntax",null,String(raw).slice(0,160),"Check the DOI against the publication.");
    if (!doi) continue;
    if (doiIndex.has(doi))
      add("Repeated source identifier", null, doi, "Check duplicate records before combining their citations.");
    doiIndex.add(doi);
  }
  for (const [i, hints] of duplicateHints(sources))
    if (hints.some(h => h.startsWith("Same title")))
      add("Possible duplicate source", null, sources[i].title, "Compare authors and edition before merging.");
  if (linked.length) {
    const bibs = Array.from(doc.querySelectorAll('[data-academic="bibliography"]'));
    const populated = bibs.filter(el=>el.textContent.trim() && el.textContent.trim()!=="No references");
    add("Linked bibliography", populated.length===1 && bibs.length===1 ? true : null, populated.length+" populated linked lists", "Review any manually prepared list or insert one from Citations.");
  }
  for (const el of linked) {
    const record = sourceIndex.get(el.dataset.target);
    const conflict = ambiguous.has(el.dataset.target);
    add(
      "Linked citation",
      !!record && !conflict && !/Missing citation/i.test(el.textContent),
      conflict ? "Multiple sources share a link" : record?.title || "No matching source in this draft",
      "Reinsert the reference from Citations.",
    );
    let index = text.indexOf(el.textContent, citationOffset);
    if (index >= 0) citationOffset = index + el.textContent.length;
    if (index >= 0)
      checks.at(-1).position = locate(index, el.textContent.length);
  }
  if (sources.length)
    for (const ref of sources) {
      if (!used.has(ref.id))
        add(
          "Source without linked citation",
          null,
          String(ref.title),
          "Check for manual citations or remove unused sources.",
        );
      if (!ref.author?.some(person => person?.family?.trim() || person?.literal?.trim()) ||
          !ref.issued?.["date-parts"]?.[0]?.[0] || !ref.title?.trim())
        add(
          "Incomplete source metadata",
          null,
          String(ref.title),
          "Check title, authors and year against the original.",
        );
    }
  for (const match of sourceText.matchAll(/Missing target|Missing citation/gi)) {
    add("Unresolved field", null, match[0], "Check the target or replace the field.");
    checks.at(-1).position = locate(match.index, match[0].length);
  }
  checks.push(...writingChecks(sourceText, locate));
  // A page image is uncertain evidence even when the engine reports high confidence.
  if (body.ocr?.length) {
    for (const rule of checks) {
      if (!physical.includes(rule)) {
        rule.status = "manual";
        rule.evidence += " · Check the original scan.";
      }
    }
    checks.unshift({
      status: "manual",
      requirement: "OCR review required",
      evidence: scanNotice(body),
    });
  }
  return { checks, words };
}
function renderReview(root, body, r, explicit, rubric = [], original) {
  const text = explicit ?? textOf(body.html);
  let { words, checks } = assess(body, r, text, rubric, original);
  const deadline = typeof r.deadline === "string" && r.deadline.trim() ? deadlineCheck(r.deadline) : null;
  if (deadline) checks.unshift(deadline);
  checks = checks.map(check=>({...check,...revisionStep(check)}));
  const urgent = checks.filter(check=>check.severity==="High").length;
  const passage = ({ start, end, line }) => {
    const left = Math.max(0, start - 65),
      right = Math.min(text.length, end + 90);
    return (
      '<details class="evidenceExcerpt"><summary>Show passage on line ' +
      line +
      "</summary><p>" +
      (left ? "…" : "") +
      e(text.slice(left, start)) +
      "<mark>" +
      e(text.slice(start, Math.min(start + 260, end))) +
      (end - start > 260 ? "…" : "") +
      "</mark>" +
      e(text.slice(end, right)) +
      (right < text.length ? "…" : "") +
      "</p></details>"
    );
  };
  const issues = checks.filter((x) => x.status === "issue").length;
  const manual = checks.filter((x) => x.status === "manual").length;

  root.innerHTML = (
    "<h3>" +
    words +
    (words === 1 ? " word · " : " words · ") +
    issues +
    (issues === 1 ? " issue" : " issues") +
    (manual ? " · " + manual + " to review" : "") +
    "</h3>" +
    "<p class=hint>Checks cover explicit rules. A match does not establish academic accuracy or predict a grade.</p>" +
    (urgent ? '<p class="hint">'+urgent+' high priority. Check these first. Priorities help plan revisions and do not affect marks.</p>' : "") +
    '<div class="bar review-controls">' +
    '<label>Show findings<select data-review-filter><option value="all">All (' + checks.length + ')</option><option value="high">High priority (' + urgent + ')</option><option value="issue">Issues (' + issues + ')</option><option value="manual">Manual review (' + manual + ')</option><option value="pass">Passed (' + (checks.length - issues - manual) + ')</option></select></label>' +
    '<button type="button" data-review-export>Download findings CSV</button>' +
    (deadline?.due && Date.parse(deadline.due) > Date.now()
      ? '<button type="button" data-deadline-export>Save deadline to calendar</button>'
      : "") +
    '</div><p role="status" data-review-count></p>' +
    checks
      .map(
        (x) =>
          '<div class="item" data-priority="' + x.severity + '" data-review-status="' + x.status + '"><strong class="' +
          (x.status === "issue"
            ? "warn"
            : x.status === "manual"
              ? ""
              : "pass") +
          '">' +
          e(x.status.toUpperCase()) +
          "</strong> · " +
          e(x.requirement) +
          "<br><small>" +
          e(x.evidence) +
          "</small>" +
          (x.action ? '<p data-action><b>'+e(x.severity==="Review"?"Manual review":x.severity+" priority")+'</b> · '+e(x.action)+'</p>' : "") +
          (explicit != null && x.position
            ? '<button type="button" data-jump="' +
              x.position.start +
              '" data-stop="' +
              x.position.end +
              '">Go to line ' +
              x.position.line +
              "</button>"
            : x.position
              ? passage(x.position)
              : "") +
          "</div>",
      )
      .join("")
  );
  root.querySelector("[data-deadline-export]")?.addEventListener("click", () => {
    if (Date.parse(deadline.due) <= Date.now()) {
      toast("This deadline has passed. Check the latest course instructions.");
      return;
    }
    const id = crypto.randomUUID();
    download("submission-deadline.ics",
      calendarText([{ id, title: r.deadlineTitle || "Assignment submission", due: deadline.due,
        complete: Date.parse(deadline.due) - Date.now() <= 86400000 }]),
      "text/calendar");
  });
  const filter = root.querySelector("[data-review-filter]");
  const count = root.querySelector("[data-review-count]");
  const update = () => {
    let shown = 0;
    for (const item of root.querySelectorAll("[data-review-status]")) {
      item.hidden = filter.value === "high" ? item.dataset.priority !== "High" :
        filter.value !== "all" && filter.value !== item.dataset.reviewStatus;
      if (!item.hidden) shown++;
    }
    count.textContent = shown ? "Showing " + shown + " of " + checks.length + " findings." : "No findings in this category.";
  };
  filter.addEventListener("change", update);
  update();
  root.querySelector("[data-review-export]").addEventListener("click", () =>
    csv("requirement-findings", [
      ["Requirement", "Status", "Evidence and guidance", "Draft line", "Severity", "Next action"],
      ...checks.map((x) => [x.requirement, x.status, x.evidence, x.position?.line ?? "", x.severity, x.action]),
    ]),
  );
}
function showRequirements(documents, target, status, candidates, run) {
    const { list: proposals, conflicts, limited, sectionList = [], sectionConflicts = [], deadlineUnclear } = compareBriefs(documents);
    const fields = target.elements;
    const list = proposals.filter(item => fields.namedItem(item.key));
    status.textContent = [
      documents.length +
        " source" +
        (documents.length === 1 ? "" : "s") +
        " read.",
      ...documents
        .filter((d) => d.notice)
        .map((d) => d.name + " · " + d.notice),
      limited
        ? "Extraction exceeds the review limit. Check the full text manually."
        : "",
      deadlineUnclear ? "Confirm the deadline and UTC offset in the original. No date was suggested." : "",
      sectionConflicts.length ? "Conflicting section limits withheld for " + sectionConflicts.join(", ") + "." : "",
      conflicts.length
        ? "Conflicting instructions withheld. Review " +
          conflicts.join(", ") +
          "."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    candidates.innerHTML =
      list
        .map(
          (x, i) =>
            '<div class="item"><small>' +
            e(x.source) +
            '</small><br><button type="button" data-proposal="' +
            i +
            '">Apply ' +
            e(
              x.allSides
                ? "all margins (mm)"
                : x.key === "reviewCriteria"
                  ? "rubric phrases"
                  : x.key === "questionPlan" ? "question plan"
                  : x.key === "minPages" ? "minimum PDF pages"
                  : x.key === "pages" ? "maximum PDF pages"
                  : x.key.replace(/Margin$/, " margin (mm)"),
            ) +
            " · " +
            e(String(x.value)) +
            "</button></div>",
        )
        .join("") + sectionList.map((x, i) => '<div class="item"><small>' + e(x.source) + '</small><br><button type="button" data-section-proposal="' + i + '">Apply section limit · ' + e(x.heading) + " · " + x.min + "–" + x.max + " words</button></div>").join("") || "<small>No clear rules found. Enter them below.</small>";
    candidates.onclick = (event) => {
      const sectionBtn = event.target.closest("[data-section-proposal]");
      if (sectionBtn) {
        const x = sectionList[Number(sectionBtn.dataset.sectionProposal)];
        const input = fields.sectionLimits;
        try {
          const added = x.heading + " | " + x.min + " | " + x.max;
          const next = [input.value.trim(), added].filter(Boolean).join("\n");
          sectionRules(next); // Never overwrite an existing section rule silently.
          input.value = next;
          input.closest("details").open = true;
          sectionBtn.disabled = true;
          run();
        } catch (error) { toast(error.message); }
        return;
      }
      const btn = event.target.closest("[data-proposal]");
      if (!btn) return;
      let x = list[+btn.dataset.proposal];
      if (x.key === "questionPlan" || x.key === "questions") {
        const plan = fields.questionPlan.value.trim();
        const count = Number(fields.questions.value);
        const changesPlan = plan && (x.key !== "questionPlan" || plan !== x.value);
        const changesCount = count && (x.key !== "questions" || count !== x.value);
        if (changesPlan || changesCount) {
          target.querySelector("#paperRules").open = true;
          return toast("Clear the existing question count or plan before applying a different rule.");
        }
        if (x.key === "questionPlan") target.querySelector("#paperRules").open = true;
      }
      fields[x.key].value = x.value;
      const reveal = fields[x.key].closest("details");
      if (reveal) reveal.open = true;
      if (x.allSides)
        for (const side of ["top", "right", "bottom"])
          fields[side + "Margin"].value = x.value;
      for (let b of candidates.querySelectorAll("[data-proposal]"))
        if (list[+b.dataset.proposal].key === x.key) b.disabled = false;
      btn.disabled = true;
      btn.textContent = btn.textContent.replace(/^Apply /, "Applied ");
      try {
        run();
      } catch (error) {
        toast(error.message);
      }
    };
}
function checker() {
  let fileEvidence = null, fileVersion = 0, reading = false;
  let body = take() || {},
    r = body.rules || { headings: "" };
  const draft = textOf(body.html);
  app.innerHTML =
    '<div class="split"><div class="panel stack"><h2>Requirements</h2>' +
    form(
      "rules",
      "<details><summary>Read instructions or rubric</summary>" +
        field("pastedBrief", "Paste assignment instructions or a question paper", "", "area",
          'maxlength="50000" placeholder="Answer all questions. Include at least 500 words."') +
        '<small>Suggestions appear as you type. Review the selected rules again if your instructions change.</small>' +
        '<button id="clearSources" type="button" hidden>Clear sources and keep applied rules</button>' +
        scanField("briefLanguage") +
        field(
          "brief",
          "Choose up to five briefs or rubrics",
          "",
          "file",
          'multiple accept=".txt,.docx,.pdf,.md"',
        ) +
        '<p>Review the extracted text and enter explicit requirements below. Choose only suggestions that match the brief. Labeled rubric rows can become review phrases. Weights stay with the source. Check for exceptions, conflicting limits and optional sections.</p><div role="status" id="briefStatus"></div><div id="candidates" class="stack"></div><details><summary>Extracted source text</summary><div class="scroll" id="brief"></div></details></details>' +
        rules(r) +
        field("deadline", "Submission deadline with time zone (optional)", r.deadline || "", "text",
          'maxlength="128" placeholder="2027-03-05 17:00 +05:30" aria-describedby="deadlineHelp"') +
        '<small id="deadlineHelp">Include a UTC offset or Z. Check the local time before adding a calendar reminder.</small>' +
        "<details><summary>Locate rubric evidence</summary><small>List up to 60 criterion names or key phrases. Matches point to text for your review. They never award marks.</small>" +
        field(
          "reviewCriteria",
          "One criterion or phrase per line",
          r.reviewCriteria || "",
          "area",
          'maxlength="10000"',
        ) +
        "</details>",
      "Check requirements",
    ) +
    '</div><div class="panel stack"><h2>' +
    e(body.title || "Your work") +
    "</h2>" +
    scanField("draftLanguage") +
    field(
      "file",
      "Import a copy",
      "",
      "file",
      'accept=".docx,.pdf,.md,.txt,.html"',
    ) +
    "<small>Text extraction may omit headings and images. Use # for a heading in pasted text. Word count includes headings.</small>" +
    field(
      "work",
      "Draft for review",
      draft,
      "area",
      'spellcheck="true" style="height:200px"',
    ) +
    (body.back ? '<a id="back" href="#">Return to editor</a>' : "") +
    '<div aria-live="polite" id="findings"></div></div></div>';
  on("#findings", (ev) => {
    const button = ev.target.closest("[data-jump]");
    if (!button) return;
    const work = $("[name=work]");
    work.focus();
    work.setSelectionRange(
      Number(button.dataset.jump),
      Number(button.dataset.stop),
    );
    work.scrollIntoView({ block: "center" });
  });
  const run = () => {
    if (reading) return;
    $("#findings").replaceChildren();
    renderReview(
      $("#findings"),
      body,
      Object.fromEntries(new FormData($("#rules"))),
      $("[name=work]").value,
      [], fileEvidence,
    );
  };
  let generation = 0, typing;
  let uploads = [], loadingBriefs = false, failedBrief = false;
  const suggest = () => {
    if (loadingBriefs || failedBrief) return;
    const pasted = $("[name=pastedBrief]").value.trim();
    const documents = pasted ? [{ name: "Pasted instructions", text: pasted }, ...uploads] : uploads;
    const status = $("#briefStatus"), candidates = $("#candidates");
    candidates.replaceChildren();
    candidates.onclick = null;
    $("#brief").textContent = documents
      .map(d => [d.name, d.notice, d.text].filter(Boolean).join("\n")).join("\n\n");
    if (!documents.length) {
      status.textContent = "";
      return;
    }
    if (documents.length > 5) {
      status.textContent = "Use up to five sources. Pasted instructions count as one.";
      return;
    }
    showRequirements(documents, $("#rules"), status, candidates, run);
  };
  on("[name=pastedBrief]", () => {
    clearTimeout(typing);
    $("#candidates").replaceChildren();
    $("#brief").replaceChildren();
    if (!loadingBriefs && !failedBrief) $("#briefStatus").textContent = "Reviewing instructions…";
    typing = setTimeout(suggest, 300);
  }, "input");
  const readBriefs = async () => {
    clearTimeout(typing);
    uploads = [];
    failedBrief = false;
    loadingBriefs = false;
    const tag = ++generation,
      selected = Array.from($("[name=brief]").files);
    const status = $("#briefStatus"),
      extracted = $("#brief"),
      candidates = $("#candidates");
    const language = $("[name=briefLanguage]").value;
    status.textContent = "";
    extracted.replaceChildren();
    candidates.replaceChildren();
    candidates.onclick = null;
    if (!selected.length) return suggest();
    if (selected.length > 5) {
      failedBrief = true;
      status.textContent = "Choose at most five documents together.";
      return;
    }
    const documents = [];
    loadingBriefs = true;
    for (const [index, file] of selected.entries()) {
      status.textContent =
        "Reading " + (index + 1) + " of " + selected.length + "…";
      let imported;
      try {
        imported = await convert(file, language);
      } catch (error) {
        if (tag !== generation) return;
        loadingBriefs = false;
        failedBrief = true;
        status.textContent =
            "Could not read " +
            file.name +
            ". No suggestions applied. " +
            error.message;
        return;
      }
      if (tag !== generation || !status.isConnected) return;
      const text = textOf(imported.html);
      documents.push({
        text,
        name: index + 1 + ". " + file.name,
        notice: imported.ocr?.length ? scanNotice(imported) : "",
      });
    }
    uploads = documents;
    loadingBriefs = false;
    suggest();
  };
  const clearSources = $("#clearSources");
  const toggleClear = () => {
    clearSources.hidden = !$("[name=pastedBrief]").value && !$("[name=brief]").files.length;
  };
  on("[name=pastedBrief]", toggleClear, "input");
  on("[name=brief]", toggleClear, "change");
  on(clearSources, () => {
    $("[name=pastedBrief]").value = "";
    $("[name=brief]").value = "";
    toggleClear();
    readBriefs();
    $("[name=pastedBrief]").focus();
  });
  on("[name=brief]", readBriefs, "change");
  on(
    "[name=briefLanguage]",
    () => {
      if ($("[name=brief]").files.length) {
        generation++;
        loadingBriefs = false;
        failedBrief = false;
        uploads = [];
        clearTimeout(typing);
        $("[name=brief]").value = "";
        toggleClear();
        $("#brief").replaceChildren();
        $("#candidates").replaceChildren();
        $("#briefStatus").textContent =
          "Select the documents again to use this language.";
        if ($("[name=pastedBrief]").value.trim()) suggest();
      }
    },
    "change",
  );

  on(
    "[name=file]",
    async (ev) => {
      const f = ev.target.files[0];
      const current = ++fileVersion;
      fileEvidence = null;
      reading = !!f;
      body = {};
      $("#findings").textContent = f ? "Reading your document…" : "Choose the original file again to check it.";
      if (!f) return;
      const ext = f.name.includes(".") ? f.name.split(".").pop().toLowerCase() : "";
      try {
        if (!["docx","pdf","txt","md","html"].includes(ext))
          throw Error("Choose a PDF, DOCX, TXT, Markdown or HTML file.");
        const imported = await convert(f, $("[name=draftLanguage]").value);
        if (current !== fileVersion) return;
        body = { ...imported, ext };
        fileEvidence = { format: imported.parsedFormat, pages: imported.pages };
      } catch (err) {
        if (current !== fileVersion) return;
        $("#findings").textContent =
          "Import failed. Your previous text is unchanged. " + err.message;
        return;
      } finally {
        if (current === fileVersion) reading = false;
      }
      $("[name=work]").value = textOf(body.html);
      run();
    },
    "change",
  );
  on(
    "[name=work]",
    () => {
      fileVersion++;
      reading = false;
      fileEvidence = null;
      $("[name=file]").value = "";
      body = {};
      $("#findings").textContent =
        "Recheck after editing. File-specific evidence is unavailable for edited text.";
    },
    "input",
  );
  on("#back", (ev) => {
    ev.preventDefault();
    history.back();
  });
  on(
    "#rules",
    () => {
      if ($("#findings").children.length)
        $("#findings").textContent =
          "Requirements changed. Check again for updated results.";
    },
    "input",
  );
  submit("#rules", run);
  if (draft) run();
}
const starter = [
  {
    label: "Evidence",
    max: 10,
    levels: "0 absent · 5 partial · 10 clear and supported",
  },
];
function criterion(c) {
  let el = document.createElement("fieldset");
  el.className = "panel stack";
  el.innerHTML =
    "<legend>Criterion</legend>" +
    field("criterion", "Criterion name", c.label, "text", "required") +
    field(
      "concept",
      "Assessed concept (optional)",
      c.concept || "",
      "text",
      'maxlength="80" placeholder="e.g. Conservation of energy"',
    ) +
    "<small>Use the same concept name across assignments to compare awarded points in this class.</small>" +
    field(
      "levels",
      "Performance levels and ranges",
      c.levels,
      "text",
      "required",
    ) +
    '<label><input name="validateLevels" type="checkbox" ' +
    (c.bands ? "checked" : "") +
    '> Use whole-mark ranges</label><small>For example, 0–3 Developing · 4–7 Sound · 8–10 Strong. The score selects a level.</small><output class="level"></output>' +
    '<div class="row">' +
    field(
      "weight",
      "Maximum",
      c.max,
      "number",
      'required step=".01" min=".01" max="10000"',
    ) +
    field(
      "points",
      "Awarded",
      c.score ?? 0,
      "number",
      'min="0" step=".01" required',
    ) +
    '<button type="button">Remove</button></div>';
  el.querySelector("button").onclick = () => {
    el.remove();
    total();
  };
  $("#criteria").append(el);
}
function criteria() {
  return all("#criteria fieldset").map((row) => {
    const v = (name) => row.querySelector("[name=" + name + "]").value;
    const opts = row.querySelector("[name=validateLevels]").checked
      ? { bands: bands(v("levels"), +v("weight")) }
      : {};
    if (opts.bands && !Number.isInteger(+v("points")))
      throw Error("Use a whole number for this score.");
    row.querySelector(".level").textContent = achievement(opts, +v("points"));
    return {
      ...opts,
      label: v("criterion"),
      ...(v("concept").trim() ? { concept: v("concept").trim() } : {}),
      levels: v("levels"),
      max: +v("weight"),
      score: +v("points"),
    };
  });
}
function total() {
  try {
    all(".level").forEach((el) => (el.textContent = ""));
    let a = scoreRubric(criteria());
    $("#total").textContent =
      a.total.toFixed(2) +
      " / " +
      a.maximum +
      " · " +
      a.percent.toFixed(1) +
      "%";
  } catch (x) {
    $("#total").textContent = x.message;
  }
}
async function rubric() {
  let id = query.get("file"),
    existing = id ? await files("get", { id }) : null;
  app.innerHTML =
    '<div class="stack">' +
    field("name", "Rubric title", existing?.title || "Assessment rubric") +
    '<details id="rubricImport" class="panel noprint"><summary>Import weighted criteria</summary><div class="stack">' +
    '<p>Paste a rubric or upload a document, CSV or Excel workbook. Use Criterion, Maximum, Levels and Concept columns. For percentages use Weight (%) with values totalling 100. Excel reads the active sheet. Awarded marks stay out of the new rubric.</p>' +
    scanField("rubricLanguage") +
    field("rubricSourceFile", "Choose a rubric file (optional)", "", "file", 'accept=".csv,.xlsx,.docx,.pdf,.txt,.md,.html"') +
    field("rubricSource", "Rubric source text", "", "area", 'maxlength="50000" rows="7" placeholder="Criteria | Marks&#10;Evidence | 10&#10;Reasoning | 20&#10;Total | 30"') +
    '<button id="previewRubric" type="button">Review extracted criteria</button><div id="rubricImportStatus" role="status"></div><div id="rubricImportPreview"></div><button id="applyRubric" class="primary" type="button" disabled>Replace criteria with reviewed rows</button></div></details>' +
    '<div id="criteria" class="stack"></div><div class="bar"><h2 id="total" aria-live="polite"></h2><div class="actions noprint"><button id="add">Add criterion</button><button id="csv">CSV</button><button id="print">Print / PDF</button>' +
    (user
      ? '<button class="primary" id="save">Save rubric</button>'
      : '<a href="/account/">Sign in to save</a>') +
    "</div></div></div>";
  (existing?.body.rubric || starter).forEach(criterion);
  let proposed = null, extraction = 0;
  const resetImport = () => {
    proposed = null;
    $("#applyRubric").disabled = true;
    $("#rubricImportPreview").replaceChildren();
  };
  on("[name=rubricSource]", () => {
    extraction++;
    resetImport();
    $("#previewRubric").disabled = false;
    $("#rubricImportStatus").textContent = "";
  }, "input");
  on("[name=rubricSourceFile]", async (event) => {
    const file = event.target.files[0], generation = ++extraction;
    resetImport();
    if (!file) {
      $("#previewRubric").disabled = false;
      return;
    }
    $("#previewRubric").disabled = true;
    $("#rubricImportStatus").textContent = "Reading " + file.name + "…";
    try {
      const imported = await convert(file, $("[name=rubricLanguage]").value);
      if (generation !== extraction || !$("#rubricImportStatus")) return;
      // Keep empty cells and literal pipes in descriptors when copying a table.
      const doc = new DOMParser().parseFromString(clean(imported.html), "text/html");
      const source = [...doc.body.children].map(el =>
        el.tagName === "TABLE"
          ? [...el.rows].map(tr => [...tr.cells].map(cell => {
              if (cell.colSpan !== 1 || cell.rowSpan !== 1 || cell.querySelector("table"))
                throw Error("Unmerge rubric cells or paste a simple table for review.");
              return cell.textContent.replace(/[\r\n\t]+/g, " ").trim();
            }).join("\t")).join("\n")
          : (/^H[1-6]$/.test(el.tagName) ? "# " : "") + el.textContent
      ).join("\n");
      if (source.length > 50000) throw Error("Extracted text exceeds the import limit. Copy just the relevant rubric.");
      resetImport();
      $("[name=rubricSource]").value = source;
      $("#rubricImportStatus").textContent = "Source ready for review. " + (imported.ocr?.length ? scanNotice(imported) : "");
    } catch (error) {
      if (generation === extraction && $("#rubricImportStatus"))
        $("#rubricImportStatus").textContent = error.message;
    } finally {
      if (generation === extraction && $("#previewRubric")) $("#previewRubric").disabled = false;
    }
  }, "change");
  on("#previewRubric", () => {
    resetImport();
    try {
      proposed = reviewRubricSource($("[name=rubricSource]").value);
      $("#rubricImportPreview").innerHTML =
        "<p><strong>" + proposed.criteria.length + " criteria · Total " + proposed.total +
        (proposed.unit === "percent" ? "%" : " marks") + "</strong></p>" +
        table(["Criterion", "Maximum", "Performance levels", "Concept"],
          proposed.criteria.map(row => [row.label, row.max, row.levels || "Add after import", row.concept || "—"]));
      $("#rubricImportStatus").textContent =
        (proposed.ignoredScores ? "Prior scores excluded. " : "") +
        "Check the rows against your source. Replacing clears current scores.";
      $("#applyRubric").disabled = false;
    } catch (error) {
      $("#rubricImportStatus").textContent = error.message;
    }
  });
  on("#applyRubric", () => {
    if (!proposed) return;
    $("#criteria").replaceChildren();
    proposed.criteria.forEach(row => criterion({ levels: "", ...row, score: 0 }));
    total();
    resetImport();
    $("#rubricImportStatus").textContent = "Criteria replaced locally. Complete performance levels and save when ready.";
  });
  total();
  on("#criteria", total, "input");
  on("#add", () => {
    criterion({ label: "", max: 10, levels: "" });
    total();
  });
  on("#csv", () => {
    scoreRubric(criteria());
    csv("rubric", [
      ["Criterion", "Levels", "Maximum", "Awarded", "Concept"],
      ...criteria().map((c) => [
        c.label,
        c.levels,
        c.max,
        c.score,
        c.concept || "",
      ]),
    ]);
  });
  // Render text rather than input boxes, whose long values are clipped on paper.
  const paper = document.createElement("article");
  paper.className = "rubricPaper";
  app.append(paper);
  const printable = () => {
    const rows = criteria(),
      grade = scoreRubric(rows);
    if (rows.some((x) => !x.levels.trim()))
      throw Error("Describe performance levels.");
    paper.innerHTML =
      '<div class="rubricHeading"><div><small>Assessment rubric</small><h1>' +
      e($("[name=name]").value || "Assessment rubric") +
      "</h1></div><p>" +
      grade.total.toFixed(2) +
      " / " +
      grade.maximum +
      " · " +
      grade.percent.toFixed(1) +
      "%</p></div>" +
      rows
        .map(
          (row, i) =>
            "<section><h2>" +
            (i + 1) +
            ". " +
            e(row.label) +
            "</h2><strong>" +
            row.score +
            " / " +
            row.max +
            (row.bands ? " · " + e(achievement(row, row.score)) : "") +
            "</strong>" +
            (row.concept
              ? "<p>Assessed concept · " + e(row.concept) + "</p>"
              : "") +
            "<p>" +
            e(row.levels) +
            "</p></section>",
        )
        .join("");
  };
  window.addEventListener("beforeprint", () => {
    try {
      printable();
    } catch (err) {
      paper.textContent = err.message;
    }
  });
  on("#print", () => {
    printable();
    window.print();
  });
  on("#save", async () => {
    let rubric = criteria();
    scoreRubric(rubric);
    if (rubric.some((x) => !x.levels.trim()))
      throw Error("Describe performance levels.");
    let data = {
      title: $("[name=name]").value,
      kind: "rubric",
      body: { rubric },
    };
    if (existing)
      Object.assign(
        existing,
        await files("save", { ...data, id, revision: existing.revision }),
      );
    else {
      existing = await files("create", data);
      id = existing.id;
      history.replaceState(null, "", "?file=" + id);
    }
    toast("Rubric saved");
  });
}
const pct = (s) => s.scores.reduce((a, b) => a + b, 0);
const latest = t => {
  const attempts = new Map();
  for (const s of t.submissions)
    if ((attempts.get(s.uid)?.attempt || 0) < s.attempt) attempts.set(s.uid, s);
  return [...attempts.values()];
};
const date = (d) => new Date(d).toLocaleString();
function taskMarkup(c, t) {
  let teacher = c.owner,
    submissions = t.submissions,
    possible = t.rubric.reduce((n, a) => n + a.max, 0);
  return (
    '<section tabindex="-1" id="assignment-' +
    e(t.id) +
    '" class="panel stack"><div class="bar"><h3>' +
    e(t.title) +
    '</h3><span class="chip">' +
    (!t.published
      ? "Draft"
      : Date.now() > Date.parse(t.due)
        ? "Past due"
        : "Published") +
    "</span></div><small>Due " +
    date(t.due) +
    '</small><p style="white-space:pre-wrap">' +
    e(t.instructions) +
    '</p><div class="actions">' +
    (catalog.some((x) => x.type === "lab" && x.path === t.simulation)
      ? '<a href="' + e(t.simulation) + '"' + (teacher ? "" : ' data-lab="' + e(t.id) + '"') + '>Open simulation</a>'
      : "") +
    (t.resource
      ? '<button data-resource="' + t.id + '">Reference material</button>'
      : "") +
    (teacher
      ? t.published
        ? '<button data-link="' + e(t.id) + '">Assignment link</button><button data-extend="' + e(t.id) + '">Extend deadline</button>'
        : '<button data-publish="' + t.id + '">Publish</button><button data-edit-task="' + t.id + '">Edit draft</button>'
      : '<button data-submit="' + t.id + '">Check or submit work</button>' +
        (submissions.length ? "" : '<button data-write="' + t.id + '">Start report</button>')) +
    (teacher ? '<button data-reuse="' + t.id + '">Duplicate assignment</button>' : "") +
    "</div>" +
    "<details><summary>Rubric · " +
    possible +
    " marks</summary>" +
    table(
      ["Criterion", "Levels", "Points"],
      t.rubric.map((x) => [
        x.concept ? x.label + " · " + x.concept : x.label,
        x.levels,
        x.max,
      ]),
    ) +
    "</details>" +
    (teacher
      ? '<div class="bar"><strong>' +
        latest(t).filter((s) => c.students.some((m) => m.id === s.uid)).length +
        " / " +
        c.count +
        ' submitted</strong><div class="actions"><button data-bulk="' +
        t.id +
        '">Check all</button>' + (t.published ? '<button data-tracker="' + t.id + '">Submission tracker</button>' : "") + '<button data-results="' +
        t.id +
        '">Results CSV</button></div></div>'
      : "") +
    submissions
      .map(
        (s) =>
          '<div class="item"><div class="bar"><strong>' +
          e(s.student) +
          " · Attempt " +
          s.attempt +
          '</strong><button data-read="' +
          s.id +
          '">' +
          (teacher ? "Review" : "View") +
          "</button></div>" +
          (teacher ? '<small class="chip" data-draft-for="' + s.id + '"' +
            (s.hasDraft ? "" : " hidden") + '>Private feedback draft</small> ' :
            (s.sourceRevision ? '<small>Submitted v' + s.sourceRevision + ' · </small>' : "")) +
          "<small>" +
          date(s.created) +
          (Date.parse(s.created) > Date.parse(t.due) ? " · Late" : "") +
          " · " +
          s.status +
          (s.scores.length ? " · " + pct(s) + " / " + possible : "") +
          "</small><p>" +
          e(s.feedback) +
          "</p></div>",
      )
      .join("") +
    "</section>"
  );
}
async function renderMaterial(article, data) {
  article.innerHTML = clean(data.html);
  for (const kind of ["footnote", "endnote"]) {
    const notes = article.querySelectorAll('[data-academic="' + kind + '"][data-note]');
    if (!notes.length) continue;
    const heading = document.createElement("h4");
    heading.textContent = kind === "footnote" ? "Footnotes" : "Endnotes";
    const list = document.createElement("ol");
    for (const marker of notes) {
      const item = document.createElement("li");
      item.innerHTML = noteBody(marker.dataset.note);
      list.append(item);
    }
    article.append(heading, list);
  }
  const equations = article.querySelectorAll("[data-latex]");
  if (!equations.length) return;
  const { default: katex } = await import("katex");
  for (const block of equations) {
    const code = block.dataset.latex;
    if (code.length > 1500) {
      block.textContent = code;
      continue;
    }
    try {
      katex.render(code, block, {
        displayMode: block.tagName === "DIV",
        trust: false,
        maxSize: 10,
        maxExpand: 500,
        throwOnError: true,
      });
    } catch {
      block.textContent = code;
    }
  }
}
async function classroom() {
  if (!user) return login();
  if (page.type === "join") {
    app.innerHTML =
      '<button id="join" class="primary">Join with this invitation</button>';
    on("#join", async () => {
      await classes("join", { invite: location.hash.slice(1) });
      location.assign("/classes/");
    });
    return;
  }
  let { items } = await classes("list"),
    docs = (await files("list")).items.filter((f) => !f.trash);
  const teacher = user.role === "teacher";
  const returnLimit = plans[user.benefit].return_batch;
  const prepared = teacher && docs.find(doc=>doc.kind==="document" && doc.id===query.get("material"));
  app.innerHTML =
    '<div class="bar"><h2>' +
    items.length +
    (items.length === 1 ? " class</h2>" : " classes</h2>") +
    (teacher
      ? '<button id="create" class="primary">Create class</button>'
      : '<p>Open an invitation from your teacher to join. <a href="/account/">Switch role</a></p>') +
    '</div><div id="groups" class="stack gap"></div>';
  if (prepared) {
    const prompt = document.createElement("p");
    prompt.className = "panel";
    prompt.textContent = "Ready to attach “" + prepared.title + "”. Choose New assignment in the class below, then review the student copy. Nothing has been published.";
    $("#groups").before(prompt);
  }
  if (!items.length)
    $("#groups").innerHTML =
      '<div class="panel">Your assignments and feedback will appear here.</div>';
  on("#create", () => {
    modal(
      "Create class",
      form(
        "createForm",
        field("name", "Class name", "", "text", "required") +
          field("subject", "Subject", "", "text", "required"),
        "Create",
      ),
    );
    submit("#createForm", async (d) => {
      await classes("create", d);
      dialog.close();
      await classroom();
    });
  });
  for (let c of items) {
    let section = document.createElement("div");
    section.className = "stack gap";
    section.innerHTML =
      '<div class="bar"><div><h2>' +
      e(c.name) +
      "</h2><small>" +
      e(c.subject) +
      " · " +
      c.count +
      (c.count === 1 ? " student</small></div>" : " students</small></div>") +
      (c.owner
        ? '<div class="actions"><button data-invite="' +
          c.id +
          '">Invite & roster</button><button data-task="' +
          c.id +
          '" class="primary">New assignment</button></div>'
        : "") +
      '</div><div class="tasks">' +
      c.tasks.map((t) => taskMarkup(c, t)).join("") +
      "</div>";
    $("#groups").append(section);
    progress(section, c);
    const bind = (k, id, fn) => on("[data-" + k + '="' + id + '"]', fn);
    const refresh = async (op, d) => {
      await classes(op, d);
      if (op==="task" && query.has("material")) {
        query.delete("material");
        history.replaceState(null,"",location.pathname);
      }
      dialog.close();
      await classroom();
    };
    bind("invite", c.id, () => {
      modal(
        "Class invitation",
        '<label>Anyone with this link can join<input readonly value="' +
          location.origin +
          "/join/#" +
          e(c.invite) +
          '"></label><button id="rotate">Replace invitation</button>' +
          c.students
            .map(
              (s) =>
                '<div class="item bar">' +
                e(s.first_name) +
                '<button data-drop="' +
                s.id +
                '">Remove student</button></div>',
            )
            .join(""),
      );
      on("#rotate", () => refresh("rotate", { course: c.id }));
      for (let s of c.students)
        bind("drop", s.id, () => {
          modal(
            "Remove student?",
            "<p>Remove <strong>" +
              e(s.first_name) +
              "</strong> from " +
              e(c.name) +
              "? They will lose class access. Past submissions will remain on record.</p>" +
              "<p>This will also replace the invitation for everyone. Send the new link to anyone who still needs to join.</p>" +
              '<div class="actions"><button id="cancelDrop">Cancel</button><button id="confirmDrop">Remove and replace link</button></div>',
          );
          $("#cancelDrop").focus();
          on("#cancelDrop", () => $('[data-invite="' + c.id + '"]').click());
          on("#confirmDrop", async () => {
            await refresh("remove", { course: c.id, uid: s.id });
            toast("Student removed. The old invitation no longer works.");
          });
        });
    });
    const assignmentForm = (original = null, duplicate = false) => {
      const edit = original && !duplicate;
      const list = (kind) =>
        docs.filter((f) => f.kind === kind).map((f) => [f.id, f.title]);
      modal(
        edit ? "Edit draft" : duplicate ? "Duplicate assignment" : "New assignment",
        form(
          "assignment",
          (duplicate ? "<p>Choose a new due date. No submissions, grades or feedback will be copied.</p>" : "") +
          field("title", "Assignment title", original ? (original.title + (duplicate ? " (copy)" : "")).slice(0,200) : prepared?.title || "", "text", 'required maxlength="200"') +
            field("instructions", "Instructions", original?.instructions || "", "area", 'required maxlength="12000"') +
            '<details id="teacherSuggestions"><summary>Find requirements in these instructions</summary>' +
            '<p class="hint">Select suggestions to fill submission requirements. Set the deadline and grading rubric separately.</p>' +
            '<small role="status" id="suggestionStatus"></small><div class="stack" id="suggestedRules"></div></details>' +
            field(
              "due",
              "Due in your local time",
              edit ? localTime(original.due) : "",
              "datetime-local",
              "required",
            ) +
            select("simulation", "Simulation", [
              ["", "None"],
              ...catalog
                .filter((x) => x.type === "lab")
                .map((x) => [x.path, x.title]),
            ], original?.simulation) +
            select("resource", "Share a copy of a document", [
              ...(original?.resource ? [["keep","Keep the attached class copy"]] : []),
              ["", "None"],
              ...list("document"),
            ]) +
            '<div id="classCopy" class="stack" hidden aria-live="polite"></div>' +
            select("rubric", "Assessment rubric", [
              ...(original ? [["keep","Keep existing rubric"]] : []),
              ["", "Evidence · 10 marks"],
              ...list("rubric"),
            ]) +
            '<a href="/tools/academic-rubric-calculator/">Build a reusable rubric</a><details><summary>Submission requirements</summary>' +
            rules(original?.rules) +
            '</details><label><input name="published" type="checkbox"> Publish to class now</label>',
          "Save assignment",
        ),
      );
      const assignment = $("#assignment");
      const suggestions = $("#teacherSuggestions");
      const suggestRules = () => {
        const text = assignment.elements.instructions.value.trim();
        const status = $("#suggestionStatus"), choices = $("#suggestedRules");
        choices.replaceChildren();
        choices.onclick = null;
        if (!suggestions.open || !text) {
          status.textContent = text ? "" : "Enter the instructions above first.";
          return;
        }
        showRequirements([{text, name:"Instructions"}], assignment, status, choices, () => {
          assignment.elements.headings.closest("details").open = true;
          status.textContent = "Applied. Review the submission requirements before saving.";
        });
      };
      on(suggestions, suggestRules, "toggle");
      on(assignment.elements.instructions, () => {
        suggestions.open = false;
        suggestRules();
      }, "input");
      const material = assignment.elements.resource;
      const saveAssignment = assignment.querySelector("button.primary");
      const preview = $("#classCopy");
      const chosen = () =>
        docs.find((doc) => doc.id === material.value && doc.kind === "document");
      let generation = 0;
      const showCopy = async () => {
        const selected = chosen(),
          token = ++generation;
        const keep = material.value === "keep";
        saveAssignment.disabled = !!selected || keep;
        preview.hidden = !selected && !keep;
        preview.replaceChildren();
        if (!selected && !keep) return;
        preview.textContent = "Preparing a read-only copy…";
        try {
          const copy = keep ? await classes("resource", {task:original.id}) : await classes("preview_material", {
            course: c.id,
            resource: selected.id,
            revision: selected.revision,
          });
          if (!assignment.isConnected || token !== generation) return;
          const article = document.createElement("article");
          article.className = "reading scroll";
          await renderMaterial(article, copy);
          if (!assignment.isConnected || token !== generation) return;
          preview.innerHTML =
            "<small>Student view · " +
            (keep ? "saved attachment" : "version " + e(selected.revision)) +
            ". This snapshot includes the text, links and images shown here. Later edits stay in your original.</small>";
          preview.append(article);
          saveAssignment.disabled = false;
        } catch (error) {
          if (token === generation)
            preview.textContent =
              error.message +
              " Select None to detach the material or reselect it to retry.";
        }
      };
      material.onchange = showCopy;
      if (original?.resource) showCopy();
      else if (prepared && !original) {
        material.value = prepared.id;
        showCopy();
      }
      submit(
        "#assignment",
        async ({
          title,
          instructions,
          due,
          simulation,
          resource,
          rubric,
          published,
          ...rules
        }) => {
          if (resource && !preview.querySelector("article"))
            throw Error("Review the class copy first.");
          pageBounds(rules);
          sectionRules(rules.sectionLimits);
          questionGroups(rules.questionPlan, rules.questions);
          if (+rules.min > +rules.max) throw Error("Minimum words cannot exceed the maximum.");
          let criteria = rubric === "keep" ? original.rubric : rubric
            ? (await files("get", { id: rubric })).body.rubric
            : starter;
          await refresh(edit ? "edit_task" : "task", {
            task: edit ? original.id : undefined,
            copyFrom: duplicate ? original.id : undefined,
            version: original?.version,
            title,
            instructions,
            simulation,
            resource,
            materialRevision: docs.find(doc=>doc.id===resource)?.revision,
            course: c.id,
            rubric: criteria.map(({ label, max, levels, bands, concept }) => ({
              concept,
              label,
              max,
              levels,
              bands,
            })),
            due: edit && due === localTime(original.due) ? original.due : instant(due),
            published: !!published,
            rules,
          });
        },
      );
    };
    bind("task", c.id, () => assignmentForm());
    for (let t of c.tasks) {
      bind("edit-task", t.id, () => assignmentForm(t));
      bind("reuse", t.id, () => assignmentForm(t, true));
      bind("lab", t.id, ev => {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        location.assign(t.simulation + "?assignment=" + t.id);
      });
      bind("write", t.id, () => {
        location.assign("/tools/academic-report-maker/?assignment=" + t.id);
      });
      bind("extend", t.id, () => {
        modal("Extend deadline", form("extendDeadline",
          "<strong>" + e(t.title) + "</strong><p>Currently due " + date(t.due) +
          ". The new deadline applies to the whole class. Late status will be recalculated. Existing attempts, marks and feedback stay in place.</p>" +
          field("due", "New deadline in your local time", localTime(t.due), "datetime-local", "required") +
          "<small>Students who downloaded a calendar should download it again.</small>",
          "Save extension"));
        submit("#extendDeadline", async ({due}) => {
          const deadline = instant(due);
          if (!deadline || Date.parse(deadline) <= Math.max(Date.now(), Date.parse(t.due)))
            throw Error("Choose a later, future deadline.");
          await refresh("extend", {task:t.id, version:t.version, due:deadline});
          document.getElementById("assignment-" + t.id)?.focus();
          toast("Deadline extended to " + date(deadline));
        });
      });
      bind("link", t.id, () => {
        const path = location.origin + "/classes/#assignment-" + t.id;
        modal(
          "Assignment link",
          '<p>Only enrolled students and the class owner can open this assignment. Invite new students separately.</p><label>Link for this class<input readonly id="taskUrl" value="' +
            e(path) +
            '"></label><button id="copyTask">Copy link</button>',
        );
        $("#taskUrl").select();
        on("#copyTask", async () => {
          try {
            await navigator.clipboard.writeText(path);
            $("#copyTask").textContent = "Copied";
          } catch {
            $("#taskUrl").select();
            toast("Select Copy from your device menu.");
          }
        });
      });
      bind("publish", t.id, () => refresh("publish", { task: t.id, version: t.version }));
      bind("resource", t.id, async () => {
        const data = await classes("resource", {task:t.id});
        modal("Reference material", '<article id="readMaterial" class="reading"></article>');
        await renderMaterial($("#readMaterial"),data);
      });
      bind("tracker", t.id, () => {
        const labels = { missing: "Not submitted", overdue: "Overdue", submitted: "Awaiting review", revision: "Revision requested", graded: "Graded" };
        const roster = submissionRoster(t, c.students);
        const headings = ["Student", "Student ID", "Status", "Attempt", "First submission", "Latest submission"];
        modal("Submission tracker · " + t.title,
          "<p>Current enrolment only. Late status uses the first submitted attempt; later revisions do not change it.</p>" +
          '<div class="bar"><label>Student name or ID<input type="search" id="trackerSearch"></label>' +
          select("trackerStatus", "Submission status", [["all", "All statuses"], ...Object.entries(labels)]) +
          '<button id="trackerCSV">Export shown students</button></div><p role="status" id="trackerCount"></p><div id="trackerRows"></div>');
        const search = $("#trackerSearch"), filter = $("[name=trackerStatus]");
        const visible = () => roster.filter((row) => {
          const query = search.value.trim().toLocaleLowerCase();
          return (filter.value === "all" || row.status === filter.value) &&
            (String(row.name).toLocaleLowerCase().includes(query) || String(row.id).includes(query));
        });
        const records = () => visible().map((row) => [row.name, row.id, labels[row.status] || row.status, row.attempt || "—", row.firstLate == null ? "—" : row.firstLate ? "Late" : "On time", row.updated ? date(row.updated) : "—"]);
        const render = () => {
          const rows = records();
          $("#trackerRows").innerHTML = rows.length ? table(headings, rows) : "<p>No students match this filter.</p>";
          $("#trackerCount").textContent = "Showing " + rows.length + " of " + roster.length + " students.";
          $("#trackerCSV").disabled = !rows.length;
        };
        on(search, render, "input");
        on(filter, render, "change");
        on("#trackerCSV", () => csv("assignment-submission-tracker", [headings, ...records()]));
        render();
      });
      bind("results", t.id, () =>
        csv("results", [
          [
            "Student",
            "Attempt",
            "Date",
            "State",
            ...t.rubric.map((r) => r.label),
            "Total",
            "Feedback",
          ],
          ...t.submissions.map((s) => [
            s.student,
            s.attempt,
            s.created,
            s.status,
            ...(s.scores.length ? s.scores : t.rubric.map(() => "")),
            s.scores.length ? pct(s) : "",
            s.feedback,
          ]),
        ]),
      );
      bind("bulk", t.id, async () => {
        const candidates = latest(t).filter((s) =>
            c.students.some((m) => m.id === s.uid),
          ),
          rows = [],
          incidence = new Map(),
          pending = candidates.filter((s) => s.status === "submitted");
        modal(
          "Latest submissions",
          '<p id="reviewProgress" role="status">Checking submissions…</p>',
        );
        const progress = $("#reviewProgress");
        for (let i = 0; i < candidates.length;) {
          const pack = candidates.slice(i, i + 10);
          const { work } = await classes("review_set", {
            task: t.id,
            ids: pack.map((s) => s.id),
          });
          if (!dialog.open || !progress.isConnected) return;
          if (!work[pack[0].id])
            throw Error(
              "Could not load a complete submission. Reopen this review.",
            );
          for (const s of pack) {
            const body = work[s.id];
            if (!body) break;
            const { words, checks } = assess(
              body,
              t.rules,
              undefined,
              t.rubric,
            );
            collectFindings(incidence, checks);
            const list = (status) =>
              checks
                .filter((x) => x.status === status)
                .map((x) => x.requirement)
                .join(", ");
            rows.push([
              s.student,
              s.attempt,
              words,
              list("issue") || "None",
              list("manual") || "None",
              s.scores.length + " / " + t.rubric.length,
            ]);
            i++;
          }
          progress.textContent = "Reviewed " + i + " of " + candidates.length;
        }
        const headings = [
          "Student",
          "Attempt",
          "Words",
          "Flagged",
          "Manual review",
          "Criteria scored",
        ];
        const recurring = [...incidence.values()].sort(
          (a, b) =>
            b.count - a.count || a.requirement.localeCompare(b.requirement),
        );
        modal(
          "Latest submissions",
          table(headings, rows) +
            '<section id="recurring"><h3>Checks to revisit</h3><p>Each issue counts once per latest submission. Checks needing manual review are excluded.</p>' +
            (recurring.length
              ? "<ul>" +
                recurring
                  .map(
                    (x) =>
                      "<li><strong>" +
                      x.count +
                      " of " +
                      rows.length +
                      "</strong> · " +
                      e(x.group) +
                      " · " +
                      e(x.requirement) +
                      "</li>",
                  )
                  .join("") +
                '</ul><button id="patternCSV">Download issue counts</button>'
              : "<p>No automatic flags in this set.</p>") +
            "</section>" +
            '<p>Review evidence and subject knowledge individually. These checks do not assign marks.</p><button id="reviewCSV">Export review CSV</button>' +
            (pending.length
              ? "<details><summary>Request revisions for selected submissions</summary>" +
                form(
                  "returnSet",
                  "<fieldset><legend>Choose up to " +
                    returnLimit +
                    " ungraded submissions</legend>" +
                    pending
                      .map(
                        (s) =>
                          '<label><input type="checkbox" name="selected" value="' +
                          e(s.id) +
                          '"> ' +
                          e(s.student) +
                          " · Attempt " +
                          s.attempt +
                          "</label>",
                      )
                      .join("") +
                    "</fieldset>" +
                    field(
                      "feedback",
                      "Shared feedback for selected students",
                      "",
                      "area",
                      'required maxlength="6000"',
                    ) +
                    "<small>This reopens the selected submissions without changing marks.</small>",
                  "Return selected for revision",
                ) +
                "</details>"
              : ""),
        );
        on("#patternCSV", () =>
          csv("assignment-issues", [
            [
              "Category",
              "Requirement",
              "Flagged submissions",
              "Reviewed submissions",
            ],
            ...recurring.map((x) => [
              x.group,
              x.requirement,
              x.count,
              rows.length,
            ]),
          ]),
        );
        on("#reviewCSV", () => csv("submission-review", [headings, ...rows]));
        if (pending.length)
          submit("#returnSet", (d) => {
            const ids = all("#returnSet input:checked").map((x) => x.value);
            if (!ids.length || ids.length > returnLimit)
              throw Error(
                "Choose between 1 and " +
                  returnLimit +
                  " ungraded submissions.",
              );
            return refresh("return_set", {
              task: t.id,
              ids,
              feedback: d.feedback,
            });
          });
      });
      bind("submit", t.id, () => {
        const list = docs.filter(f => f.kind === "document");
        const latest = t.submissions[0];
        const fresh = query.get("work") && location.hash === "#assignment-" + t.id ? query.get("work") : "";
        const write = "/tools/academic-report-maker/?assignment=" + t.id;
        if (!list.length)
          return modal("Create a document first", '<a href="' + write + '">Write and save a report</a>');
        const canSubmit = !latest || latest.status === "revision";
        const preferred = list.find(f => f.id === fresh) || list.find(f => f.id === latest?.source) || list[0];
        modal("Review submission",
          form("submitForm",
            select("file", "Submit a snapshot of", list.map(f => [f.id, f.title]), preferred.id) +
            '<small id="fileState" role="status"></small><a id="openAssignmentFile">Edit this file</a>' +
            '<small>Your teacher receives the document title, text, images, notes, changes, links, cited source details and basic formatting. Check for personal details before submitting.</small>' +
            (!canSubmit ? "<p>Your latest work is already with your teacher. You can still check a file or ask for a revision.</p>" : "") +
            '<button type="button" id="preflight">Check requirements</button><div id="findings"></div>',
            latest ? "Submit revision" : "Submit to teacher")
        );
        const selection = $("#submitForm [name=file]"), review = $("#findings"),
          send = $("#submitForm button.primary"), check = $("#preflight");
        let request = 0, version, receipt;
        function choose() {
          request++;
          const file = list.find(f => f.id === selection.value);
          version = file.revision;
          receipt = crypto.randomUUID();
          $("#openAssignmentFile").href = openFile(file) + "&assignment=" + t.id;
          $("#fileState").textContent = "Saved version " + version + " · " + date(file.updated) +
            ". Later edits do not change a submitted copy.";
          send.disabled = !canSubmit;
          send.hidden = !canSubmit;
          review.textContent = "";
        }
        choose();
        on(selection, choose, "change");
        on(check, async () => {
          const id = selection.value, current = ++request;
          send.disabled = true;
          review.textContent = "Checking the selected file…";
          try {
            const record = await files("get", { id });
            if (current !== request || !review.isConnected) return;
            if (record.revision !== version) receipt = crypto.randomUUID();
            version = record.revision;
            renderReview(review, record.body, { ...t.rules, deadline: t.due, deadlineTitle: t.title }, undefined, t.rubric);
            $("#fileState").textContent = "Checked version " + version + " · " + date(record.updated) +
              ". Only this version can be submitted.";
            send.disabled = !canSubmit;
          } catch (err) {
            if (current === request) review.textContent = err.message;
          }
        });
        submit("#submitForm", async ({file}) => {
          if (!canSubmit || !version) return;
          selection.disabled = check.disabled = true;
          try {
            const result = await classes("submit", { file, task:t.id, revision:version, receipt,
              previous:latest?.attempt || 0 });
            dialog.close();
            history.replaceState(null, "", "/classes/#assignment-" + t.id);
            query.delete("work");
            toast("Submitted · attempt " + result.attempt + " · " + date(result.created));
            await classroom();
          } finally { selection.disabled = check.disabled = false; }
        });
        if (fresh && preferred.id === fresh) check.click();
      });
      for (let s of t.submissions)
        bind("read", s.id, async () => {
          const [data, marking] = await Promise.all([classes("review", {id:s.id}), import("./marking.js")]);
          modal(s.student + " · " + data.body.title,
            '<article class="reading scroll" id="submittedText"></article>' +
            '<details><summary>Requirement checks</summary><div id="submissionFindings"></div></details>' +
            marking.reviewPanel(t, data, c.owner));
          marking.bindReview(t, data, clean, async () => {
            const panel = section.querySelector(".classGradebook[open]");
            const search = panel?.querySelector("[data-find-student]").value;
            const filter = panel?.querySelector("[data-grade-status]").value;
            await classroom();
            if (panel) {
              const next = document.querySelector('[data-roster="' + c.id + '"]');
              if (!next) return;
              next.querySelector("[data-find-student]").value = search;
              next.querySelector("[data-grade-status]").value = filter;
              next.open = true;
              next.scrollIntoView({block:"start"});
            }
          }, () => {
            if (s.hasDraft) return;
            s.hasDraft = true;
            section.querySelector(".classGradebook")?.dispatchEvent(new Event("draftsaved"));
          });
          renderReview($("#submissionFindings"), data.body, t.rules, undefined, t.rubric);
          await renderMaterial($("#submittedText"), data.body);
        });
    }
  }
  if (location.hash.startsWith("#assignment-")) {
    const target = document.getElementById(location.hash.slice(1));
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
      if (query.has("work") && docs.some(f => f.id === query.get("work") && f.kind === "document")) {
        target.querySelector("[data-submit]")?.click();
        query.delete("work");
        history.replaceState(null, "", location.pathname + location.hash);
      }
    } else {
      $("#groups").insertAdjacentHTML(
        "afterbegin",
        '<p class="panel" role="status">Assignment unavailable. Check your class enrolment or ask the teacher for a current link.</p>',
      );
    }
  }
}
export async function start() {
  if (page.type === "checker") return checker();
  if (page.type === "rubric") return rubric();
  if (page.type === "classes" && user) on(window, classroom, "hashchange");
  return classroom();
}
