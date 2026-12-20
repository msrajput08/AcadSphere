import { closeHistory } from "@tiptap/pm/history";
import { $, dialog, e, form, modal, on, page, submit, toast } from "./ui.js";

const guides = {
  assignment:
    "Paste the exact question and identify the command verb.|Which concepts or steps will you use to answer it?|Give your answer and support it with an example or calculation.|Which sources support the answer? Include page numbers when relevant.",
  "practical-journal":
    "When did you run this practical and what did you want to find out?|List each instrument with its range and smallest division.|Record what you actually did, including changes to the plan.|Use one row per trial. Which quantities and units did you record?|What pattern did you see across trials?|Leave space for your teacher to note a correction or a next step.",
  "lab-report":
    "What relationship are you testing?|Identify the variables, controls and number of trials.|Report measurements or simulated outputs with units and uncertainty.|Which pattern stands out and what might explain the spread?|How far do the results support the prediction?|Identify the protocol, model or reference values you used.",
  "mini-project":
    "Who encounters the problem and what fails today?|Give one observable acceptance condition for each feature.|Trace one input through the components to its output.|Record an input, expected output and actual result for each test.|Which edge case still needs work?",
  "engineering-project-report":
    "Summarize the design goal, prototype and measured outcome.|State the operating conditions and a measurable constraint.|Explain the interfaces and why you chose this design.|Which build steps would another team need to reproduce it?|Compare a measured value with the design tolerance.|List quantities, unit prices, currency and recurring costs.|Which requirement was hardest to meet and what would you change?|Cite the relevant datasheets, standards and design sources.",
  "internship-report":
    "Describe your team and remit without disclosing confidential details.|Which skill did you want to demonstrate by the end?|For each week, record a task, obstacle and outcome.|What did you deliver and how did your supervisor assess it?|Give an example of feedback that changed your working practice.",
  "research-paper":
    "Summarize the question, method, main finding and scope.|Which gap in the literature motivates this question?|Describe the sample, measurements and analysis in reproducible detail.|Report estimates, uncertainty and the sample size.|How does the result compare with previous work?|Where can readers obtain the data or request access?|List the sources cited in the manuscript.",
  dissertation:
    "State the problem, design, main finding and significance.|List the questions in the order the study addresses them.|Which studies shaped the design and what gap remains?|Justify the sample, measures and analysis.|Connect each finding to its research question.|What limits generalization or interpretation?|Record the sources and editions used.|Label supplementary instruments or tables and refer to them in the text.",
  thesis:
    "Check your department’s required declaration before adding it.|What is your central claim and strongest evidence?|Define the problem and the boundaries of the thesis.|Which concepts link your predictions to prior work?|Explain why the approach fits your claim.|Identify the strongest evidence and a possible counterexample.|What does your argument add to existing work?|Include a source for each borrowed idea or quotation.",
  "seminar-report":
    "What problem did the seminar address?|Record the speaker, host and date.|Summarize the main argument and supporting example.|Which question remained open after discussion?|Identify one recommended reading and why it matters.",
  "case-study":
    "Use a fictional or fully de-identified teaching scenario. Omit names, exact dates and locations.|Describe relevant observations in chronological order without identifiers.|Which explanations were compared in the teaching material?|Which supplied observations support or weaken each explanation?|What principle should learners take away from the case?|Cite the teaching sources and their publication dates.",
  "literature-review":
    "Define your topic, period and inclusion criteria.|Record databases, search terms and screening decisions.|Group authors by a shared argument and cite each example.|Where do interpretations diverge and why?|Which question does the selected literature leave unanswered?|Record publication details and page ranges for the works reviewed.",
  "research-proposal":
    "Which population or setting makes this issue worth studying?|Define a focused, answerable question.|What would you expect to observe and what would challenge it?|Describe sampling, data collection and analysis.|How will you handle consent, withdrawal and privacy?|Give a milestone and deadline for each phase.|Estimate quantities and costs, including participant support.|Identify the studies behind the proposed approach.",
  "lecture-notes":
    "What should you be able to explain after class?|Define each term in your own words.|Show a complete example and explain the hardest step.|Write a question you can answer from memory tomorrow.",
  "question-paper":
    "State the duration and verify the sum of marks.|Specify required questions, permitted materials and choice rules.|Write a short recall question and its marks.|Give all data, required units and marks for each problem.|State the argument or explanation required and its assessment criteria.",
  worksheet:
    "Leave a space for the learner’s name and date.|Ask a short question that recalls yesterday’s lesson.|Model one step and leave the next for the learner.|Change one condition and ask the learner to explain the effect.|Which step can the learner now do independently?",
  "lab-manual":
    "What should a learner demonstrate by the end?|Refer to approved safety instructions and required supervision.|List the instruments and their measurement ranges.|Give numbered steps and checkpoints for the practical.|Specify what to record, how often and in which units.|Ask learners to explain an unexpected observation.",
  "lesson-plan":
    "Which group is this for and how many minutes are available?|Describe an observable skill learners will demonstrate.|List resources and an accessible alternative for each activity.|How will you check prior knowledge in the first few minutes?|Describe a worked example and a point where learners take over.|What response would show the outcome was achieved?|Set a follow-up task with a clear completion criterion.",
  "progress-report":
    "State the period covered by the report.|List the tasks completed against learning goals.|Which assessment demonstrates progress and what was observed?|Give a concrete example of an emerging strength.|Choose one achievable goal and a review date.|Give actionable feedback and explain how support will be provided.",
};

function sections(doc) {
  const ranges = [];
  let current;
  doc.forEach((node, pos) => {
    if (node.type.name === "heading" && node.attrs.level <= 2) {
      current = null;
      if (node.attrs.level === 2) {
        current = {
          heading: node.textContent.trim(),
          end: pos + node.nodeSize,
          words: 0,
          content: false,
        };
        ranges.push(current);
      }
    } else if (current) {
      current.end = pos + node.nodeSize;
      current.words += (node.textContent.match(/[\p{L}\p{N}]+/gu) || []).length;
      if (node.type.name !== "paragraph" || node.content.size)
        current.content = true;
      else if (
        !current.blank &&
        !node.marks.length &&
        !Object.values(node.attrs).some(Boolean)
      )
        current.blank = [pos, current.end];
    }
  });
  return page.sections.map((heading) => {
    const matches = ranges.filter((r) => r.heading === heading);
    if (matches.length !== 1)
      return {
        heading,
        issue: matches.length ? "Duplicate heading" : "Heading missing",
      };
    return matches[0];
  });
}

export function guide(ed) {
  const doc = ed.state.doc;
  const rows = sections(doc);
  const prompts = guides[page.path.split("/")[2]].split("|");
  const filled = rows.filter((r) => r.content).length;
  modal(
    page.title,
    "<p>" +
      e(page.example) +
      "</p><small>Drafting aid only. Check your institution’s or journal’s own requirements before submitting.</small>" +
      "<details><summary>Suggested headings</summary><ol>" +
      rows.map((r) => "<li>" + e(r.heading) + "</li>").join("") +
      "</ol></details>" +
      "<h3>" +
      filled +
      " of " +
      rows.length +
      " sections have content</h3>" +
      "<p>Add notes to any section. Existing work stays in place. Notes are saved with the document once you add them.</p>" +
      form(
        "sectionDraft",
        rows
          .map(
            (r, i) =>
              '<div class="item"><strong>' +
              e(r.heading) +
              "</strong> · <small>" +
              (r.issue ||
                (r.content ? "Has content · " + r.words + " words" : "Empty")) +
              "</small>" +
              (r.issue
                ? "<p>Restore one matching heading in the document to add notes.</p>"
                : "<label>" +
                  e(prompts[i]) +
                  '<textarea rows="2" maxlength="10000" name="entry' +
                  i +
                  '" aria-label="' +
                  e(r.heading + ". " + prompts[i]) +
                  '"></textarea></label>') +
              "</div>",
          )
          .join("") + '<small id="draftCount" role="status"></small>',
        "Add notes to document",
      ),
  );
  dialog.scrollTop = 0;
  on(
    "#sectionDraft",
    () => {
      const n = [...$("#sectionDraft").querySelectorAll("textarea")].filter(
        (el) => el.value.trim(),
      ).length;
      $("#draftCount").textContent =
        n + (n === 1 ? " section" : " sections") + " ready to add";
    },
    "input",
  );
  submit("#sectionDraft", (data) => {
    if (!ed.isEditable || !doc.eq(ed.state.doc))
      throw Error(
        "The document changed. Copy your notes before reopening the guide.",
      );
    const tr = closeHistory(ed.state.tr);
    const batches = rows
      .map((r, i) => ({ ...r, text: data["entry" + i]?.trim() }))
      .filter((r) => r.text && !r.issue)
      .sort((a, b) => b.end - a.end);
    if (!batches.length) throw Error("Write a note in at least one section.");
    for (const r of batches) {
      const paragraphs = r.text
        .split(/\r?\n/)
        .map((line) =>
          ed.schema.nodes.paragraph.create(
            null,
            line ? ed.schema.text(line) : null,
          ),
        );
      const [from, to] = !r.content && r.blank ? r.blank : [r.end, r.end];
      tr.replaceWith(from, to, paragraphs);
    }
    ed.view.dispatch(tr);
    dialog.close();
    ed.commands.focus();
    toast("Notes added. Use Undo to remove this set of notes.");
  });
}
