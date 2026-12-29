// Priorities are for revision planning. They never change the teacher's score.
const rules = [
  [
    /link text|link purpose/i,
    "Use link text that identifies the destination without relying on the surrounding sentence.",
  ],
  [
    /deadline/i,
    "Confirm the due time and any extension with the course team before submitting.",
  ],
  [
    /file format/i,
    "Export in the required format. Import the exported file to verify it.",
  ],
  [
    /citation|reference|bibliography|source|unresolved field/i,
    "Compare the in-text link with the original publication and refresh the bibliography in Citations.",
  ],
  [
    /caption|diagram|image|figure/i,
    "Review the embedded graphic, its description and its numbered caption in the original.",
  ],
  [
    /table/i,
    "Check the table contents, first-row headers and caption in the exported file.",
  ],
  [
    /word count|length|word limits/i,
    "Compare the counted words with the requested range. Revise the relevant section and recount.",
  ],
  [
    /heading|section text/i,
    "Check the section title, heading level and supporting text against the brief.",
  ],
  [
    /question|rubric/i,
    "Match each requirement to a specific answer and verify that the evidence addresses it.",
  ],
  [
    /spacing|margin|layout|font|formatting|pages?\b|size \(pt\)/i,
    "Compare Layout settings with the brief and inspect the final page preview.",
  ],
  [
    /ocr/i,
    "Read the original scan alongside the extracted text before relying on these results.",
  ],
  [
    /writing|spelling|grammar/i,
    "Read the full sentence before applying a language change.",
  ],
  [
    /academic correctness/i,
    "Verify reasoning, calculations and conclusions against the marking criteria.",
  ],
];
export function revisionStep({ status, requirement }) {
  if (status === "pass") return { severity: "None", action: "" };
  const severity =
    status === "manual"
      ? "Review"
      : /^(Submission deadline|File format|Linked citation|Unresolved field|Heading:|(?:Minimum|Maximum|Exactly|Between) \d+|Question \d+)/i.test(
            requirement,
          )
        ? "High"
        : "Standard";
  const action =
    rules.find(([pattern]) => pattern.test(requirement))?.[1] ||
    "Compare the evidence with the original requirement. Recheck after making changes.";
  return { severity, action };
}
