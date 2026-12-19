// Local English proofreading. Matches are review prompts, never used to grade or rewrite.
const corrections = new Map(
  Object.entries({
    teh: "the",
    recieve: "receive",
    recieved: "received",
    recieving: "receiving",
    seperate: "separate",
    seperately: "separately",
    seperation: "separation",
    occured: "occurred",
    occuring: "occurring",
    occurence: "occurrence",
    adress: "address",
    accomodate: "accommodate",
    acheive: "achieve",
    alot: "a lot",
    apparant: "apparent",
    arguement: "argument",
    assigment: "assignment",
    becuase: "because",
    begining: "beginning",
    beleive: "believe",
    caluclation: "calculation",
    comparision: "comparison",
    concensus: "consensus",
    conclution: "conclusion",
    consistant: "consistent",
    definately: "definitely",
    dependancy: "dependency",
    developement: "development",
    diffrent: "different",
    enviroment: "environment",
    equiptment: "equipment",
    evidance: "evidence",
    existance: "existence",
    experiement: "experiment",
    explaination: "explanation",
    figuer: "figure",
    finaly: "finally",
    foriegn: "foreign",
    frequencey: "frequency",
    futher: "further",
    hypothisis: "hypothesis",
    independant: "independent",
    intial: "initial",
    lenght: "length",
    libary: "library",
    literatue: "literature",
    measurment: "measurement",
    neccessary: "necessary",
    noticable: "noticeable",
    obsevation: "observation",
    occurrance: "occurrence",
    paramater: "parameter",
    percantage: "percentage",
    prefered: "preferred",
    preperation: "preparation",
    principaly: "principally",
    probablity: "probability",
    recomend: "recommend",
    refernce: "reference",
    refrence: "reference",
    relevent: "relevant",
    reserch: "research",
    responce: "response",
    signficant: "significant",
    similiar: "similar",
    succesful: "successful",
    sumary: "summary",
    temperture: "temperature",
    thier: "their",
    untill: "until",
    varible: "variable",
    writting: "writing",
  }),
);
const patterns = [
  [
    /\b([A-Za-z]+)[ \t]+\1\b/gi,
    "Possible repeated word",
    () => "Remove the extra word if the repetition is unintentional.",
  ],
  [
    /\b(?:these|those) (?:result|experiment|equation|figure|table|measurement|observation|method|sample|finding)\b/gi,
    "Check singular and plural",
    () => "Use a plural noun or choose a singular determiner.",
  ],
  [
    /\b(?:this|that) (?:results|experiments|equations|figures|tables|measurements|observations|methods|samples|findings)\b/gi,
    "Check singular and plural",
    () => "Use a singular noun or choose a plural determiner.",
  ],
  [
    /\b(?:results|experiments|equations|figures|tables|measurements|observations|findings|samples) (is|was|has|indicates|shows|suggests|demonstrates)\b/gi,
    "Check subject and verb",
    (m) =>
      "If the subject is plural, consider “" +
      {
        is: "are",
        was: "were",
        has: "have",
        indicates: "indicate",
        shows: "show",
        suggests: "suggest",
        demonstrates: "demonstrate",
      }[m[1].toLowerCase()] +
      "”.",
  ],
  [
    /\b(?:a (?:analysis|example|observation|equation|experiment|effect|increase|error|estimate|hour)|an (?:hypothesis|figure|table|sample|result|university|unit|method|decrease))\b/gi,
    "Check article",
    (m) =>
      "Check the initial sound. Consider “" +
      (m[0].toLowerCase().startsWith("an ") ? "a" : "an") +
      "”.",
  ],
];

export function writingChecks(text, locate) {
  const checks = [];
  const add = (match, requirement, advice, start) => {
    checks.push({
      requirement,
      status: "manual",
      evidence: match[0] + " · " + advice,
      position: locate(start + match.index, match[0].length),
    });
  };
  let start = 0,
    fence = "";
  for (const line of text.split("\n")) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence)) fence = "";
    } else if (!fence) {
      const prose = line.replace(
        /https?:\/\/\S+|`[^`\n]*`|\$[^$\n]+\$|[\w.+-]{1,64}@[\w.-]+/g,
        (x) => "~".repeat(x.length),
      );
      for (const m of prose.matchAll(/\b[A-Za-z]{3,25}\b/g)) {
        const correction = corrections.get(m[0].toLowerCase());
        if (correction && m[0] !== m[0].toUpperCase()) {
          add(
            m,
            "Check spelling",
            "Did you mean “" + correction + "”? Review in context.",
            start,
          );
          if (checks.length >= 80) break;
        }
      }
      for (const [pattern, name, advice] of patterns) {
        if (checks.length >= 80) break;
        for (const m of prose.matchAll(pattern)) {
          add(m, name, advice(m), start);
          if (checks.length >= 80) break;
        }
      }
    }
    if (checks.length >= 80) {
      checks.push({
        status: "manual",
        requirement: "Writing review limit",
        evidence:
          "Showing 80 possible edits. Check the remaining text in shorter sections.",
      });
      break;
    }
    start += line.length + 1;
  }
  return checks.sort(
    (a, b) => (a.position?.start ?? Infinity) - (b.position?.start ?? Infinity),
  );
}
