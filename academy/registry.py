"""Single source for routes, navigation, metadata, examples and starter outlines."""

import json
from django.conf import settings

pages = {}


def page(path, title, kind, desc, example="", group="", faq="", **extra):
    pages[path] = dict(
        path=path,
        title=title,
        type=kind,
        desc=desc,
        example=example,
        group=group,
        faq=faq,
        **extra,
    )


page(
    "/",
    "Academic tools for reports, simulations and assignments",
    "home",
    "Run an interactive experiment, turn results into a lab report and check your work against the assignment brief.",
)
page(
    "/tools/",
    "Academic tools",
    "directory",
    "Find a calculator, format a document or check an assignment. Start without an account.",
)
page(
    "/templates/",
    "Academic templates",
    "templates",
    "Choose a structure for your next paper, practical or lesson. Each outline opens as an editable document.",
)
page(
    "/simulations/",
    "Interactive simulations",
    "labs",
    "Change the inputs, inspect the calculations and take the resulting figure and data into a report.",
)


def tool(slug, title, kind, desc, example, faq, group="Writing", **kw):
    page("/tools/" + slug + "/", title, kind, desc, example, group, faq, **kw)


tool(
    "academic-report-maker",
    "Academic Report Maker",
    "editor",
    "Write with headings, equations, figures and citations. Download a Word document or print to PDF.",
    "Create a section called Methods. Use Insert to add a table of measurements and describe how they were obtained.",
    "How do I keep earlier drafts?|Sign in and save a file to retain up to 20 earlier versions. Guests should download their work before leaving this browser.",
)
tool(
    "assignment-formatter",
    "Assignment Formatter",
    "editor",
    "Import your assignment, preview type and line spacing, then export an editable document.",
    "Try 12 pt text, double spacing and a 25 mm margin. Compare the result with your department brief.",
    "Does this change my original?|No. Import creates a working copy. Complex page layout, embedded objects and comments may be lost.",
    mode="format",
)
tool(
    "scientific-graph-maker",
    "Scientific Graph Maker",
    "graph",
    "Plot paired measurements and label both axes. Save the graph or include it with a data table in your report.",
    "Enter time and temperature pairs 0,20 and 1,25 on separate lines. Use units in both labels.",
    "Are points fitted to a model?|No. Lines connect rows in input order. They do not imply a fitted trend.",
    "Data",
)
tool(
    "function-plotter",
    "Function Plotter",
    "graph",
    "Plot a function of x and inspect numerical slope and signed area across your chosen interval.",
    "Compare sin(x) from 0 to 3.14159 with x^2 from 0 to 1. Use radians.",
    "How accurate is the integral?|The trapezoid rule uses a fixed sampling grid. Avoid discontinuities and sharp peaks.",
    "Mathematics",
    mode="function",
)
tool(
    "chemical-equation-balancer",
    "Chemical Equation Balancer",
    "chem",
    "Balance neutral chemical equations using exact rational arithmetic. Inspect atom counts on both sides.",
    "Enter Fe + O2 -> Fe2O3 without coefficients. Iron needs four atoms and oxygen needs six on each side.",
    "Can I use ions or hydrates?|Use neutral formulas. Enter a middle dot before water of hydration, as in CuSO₄·5H₂O. Charges and ambiguous balances are unsupported.",
    "Chemistry",
    mode="balance",
)
tool(
    "molar-mass-calculator",
    "Molar Mass Calculator",
    "chem",
    "Enter a molecular formula to calculate grams per mole and inspect the contribution from each element.",
    "Try Ca(OH)2. The multiplier applies to both oxygen and hydrogen.",
    "Are these isotope masses?|No. Values use the element masses in the periodictable data package. Check significant figures for your application.",
    "Chemistry",
    mode="mass",
)
tool(
    "periodic-table",
    "Interactive Periodic Table",
    "elements",
    "Browse 118 elements by atomic number, name or symbol. Compare their masses and atomic numbers.",
    "Search for oxygen or select O to see the number of protons in its nucleus.",
    "What does the atomic number mean?|It counts protons. A neutral atom contains the same number of electrons.",
    "Chemistry",
)
tool(
    "citation-generator",
    "Citation & Bibliography Generator",
    "refs",
    "Organize sources by DOI, BibTeX, RIS or manual entry. Format a bibliography in six citation styles.",
    "Enter a DOI from your source. Verify its metadata before inserting a citation.",
    "What if metadata is incomplete?|Edit your original record and reimport it. Never infer a missing author or publication date.",
    "Research",
)
tool(
    "equation-editor",
    "LaTeX Equation Editor",
    "equation",
    "Typeset math, inspect the rendered expression and transfer it into a report.",
    "Try x^2 + y^2 = r^2 for a circle centered on the origin.",
    "Does this compile a full paper?|The renderer supports the KaTeX math subset. Paste a single expression without delimiters.",
    "Mathematics",
)
tool(
    "assignment-requirement-checker",
    "Assignment Requirement Checker",
    "checker",
    "Check an assignment against explicit headings, length, questions and supporting evidence.",
    "Require Results as a heading and 400 words. A mention of results in prose does not count as a heading.",
    "Can this predict a grade?|No. It checks observable features and flags judgment calls for a person.",
    "Review",
)
tool(
    "academic-rubric-calculator",
    "Academic Rubric Builder",
    "rubric",
    "Define criteria, performance levels and maximum marks. Export a weighted score sheet or reuse it in a class.",
    "Give analysis 30 points and presentation 10. Scores of 24 and 8 total 32 out of 40.",
    "Who awards points?|A teacher determines each mark. Maximum points determine relative weight.",
    "Teaching",
)
tool(
    "academic-presentation",
    "Academic Presentation Maker",
    "slides",
    "Build a slide deck with speaker notes. Reorder slides, present and export to PowerPoint.",
    "Create one slide per claim, add an illustrative graph and put your interpretation in the notes.",
    "What transfers to PowerPoint?|Titles, text, notes, images and tables transfer. Long content may continue on extra slides. Complex layout is simplified.",
    "Teaching",
)
outlines = """assignment|Assignment|University|Question 1,Approach,Answer,References
practical-journal|Practical Journal|School|Date and aim,Apparatus,Procedure,Observation table,Inference,Teacher remarks
lab-report|Laboratory Report|Natural sciences|Objective,Method,Results,Discussion,Conclusion,References
mini-project|Mini Project Report|Computer science|Problem statement,Requirements,Implementation,Test cases,Limitations
engineering-project-report|Final Year Project Report|Engineering|Abstract,Problem definition,System design,Implementation,Validation,Cost analysis,Conclusion,References
internship-report|Internship Report|Business|Organization,Learning goals,Weekly log,Deliverables,Reflection
research-paper|Research Paper|Research|Abstract,Introduction,Methods,Results,Discussion,Data availability,References
dissertation|Dissertation|University|Abstract,Research questions,Prior research,Methodology,Findings,Limitations,References,Appendices
thesis|Thesis|Research|Declaration,Abstract,Introduction,Theoretical framework,Methods,Evidence,Contribution,References
seminar-report|Seminar Report|University|Topic,Speaker,Key ideas,Questions,Further reading
case-study|Clinical Case Study|Medical education|De-identified context,Presentation,Differential reasoning,Evidence,Learning points,References
literature-review|Literature Review|Humanities|Scope,Search strategy,Themes,Contradictions,Research gaps,References
research-proposal|Research Proposal|Social sciences|Context,Research question,Hypothesis,Method,Ethics,Timeline,Budget,References
lecture-notes|Lecture Notes|University|Learning goals,Important terms,Worked example,Questions for review
question-paper|Question Paper|School|Time and total marks,Instructions,Section A • Short answers,Section B • Problems,Section C • Extended response
worksheet|Worksheet|School|Name and date,Warm-up,Practice,Challenge,Self-assessment
lab-manual|Laboratory Manual|Engineering|Learning objectives,Safety and preparation,Equipment,Procedure,Observations,Review questions
lesson-plan|Lesson Plan|School|Class and duration,Learning outcomes,Materials,Opening activity,Guided practice,Assessment,Homework
progress-report|Academic Progress Report|School|Reporting period,Completed work,Assessment evidence,Strengths,Next steps,Teacher comments"""
template_guides = {}
for row in (settings.BASE_DIR / "docs/template-guides.txt").read_text().splitlines():
    key, guide, question, answer = row.split("|")
    template_guides[key] = (guide, question + "|" + answer)
for row in outlines.splitlines():
    slug, name, group, sections = row.split("|")
    parts = sections.split(",")
    guide, faq = template_guides[slug]
    page(
        "/templates/" + slug + "/",
        name + " Template",
        "template",
        f'Use this {name.lower()} template with editable sections for {", ".join(parts[:3]).lower()} and more.',
        guide,
        group,
        faq,
        sections=parts,
    )
lab_questions = dict(
    row.split("|", 1)
    for row in (settings.BASE_DIR / "docs/lab-questions.txt").read_text().splitlines()
)
for slug, title, category, note, formula, worked, practice in json.loads(
    (settings.BASE_DIR / "static/dist/labs.json").read_text()
):
    page(
        "/simulations/" + slug + "/",
        title,
        "lab",
        note,
        formula,
        category,
        lab_questions[slug],
        slug=slug,
        worked=worked,
        practice=practice,
    )
for path, title, kind in [
    ("teams", "Teams and institutions", "teams"),
    ("workspace", "My workspace", "workspace"),
    ("account", "Account", "account"),
    ("classes", "Classes", "classes"),
    ("shared", "Shared document", "editor"),
    ("join", "Join a class", "join"),
    ("verify", "Confirm email", "verify"),
    ("reset", "Reset password", "reset"),
    ("billing", "Subscription", "billing"),
    ("pricing", "Pricing", "pricing"),
    ("contact", "Contact & support", "contact"),
    ("status", "Service status", "status"),
]:
    page(
        "/" + path + "/",
        title,
        kind,
        {
            "pricing": "Compare storage and class limits. Paid plans are proposals pending commercial approval.",
            "contact": "Report a problem, request support or flag abuse. Keep private coursework out of your message.",
            "status": "Check the application and database connection.",
        }.get(path, "Manage your StudyQuire workspace."),
    )
# A downloadable resource. Its canonical classroom listing is /simulations/.
page(
    "/classroom/simulations.html",
    "Offline classroom simulations",
    "attachment",
    "Download the lab notebook for local use in a classroom.",
)
private = {
    "attachment",
    "teams",
    "workspace",
    "account",
    "classes",
    "join",
    "reset",
    "verify",
    "billing",
}


def public(path):
    return path != "/shared/" and pages[path]["type"] not in private


for row in (settings.BASE_DIR / "docs/pages.txt").read_text().strip().splitlines():
    path, title, desc, cta, content = row.split("|")
    page("/" + path + "/", title, "article", desc, cta=cta, content=content.split("~"))
