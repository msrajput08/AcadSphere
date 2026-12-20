import { $, all, app, catalog, csv, e, table, transfer } from "./ui.js";
import elements from "./elements.json";
import { structure } from "./atoms.js";
import { position, matchElements } from "./element-grid.js";

const headers = [
  "Element",
  "Atomic number",
  "Period",
  "Group or series",
  "Mass (u)",
  "Shell populations",
  "Configuration",
  "Basis",
];
function details([n, s, name, m]) {
  const { period, group, series } = position(n);
  const electron = structure(n).stats;
  return [
    s + " · " + name,
    n,
    period,
    group || series,
    m,
    electron["Shell populations"],
    electron.Configuration,
    electron.Basis,
  ];
}
const note =
  "Neutral atoms. Masses use the periodictable dataset, including representative isotope values for some elements. Configurations above 103 are estimates.";
function tile([n, s, name], grid) {
  const { column, row, period, group, series } = position(n);
  const where = "Period " + period + " · " + (series || "Group " + group);
  return (
    '<button type="button" class="atomTile" data-n="' +
    n +
    '" aria-pressed="false" title="' +
    e(name + " · " + where) +
    '" aria-label="' +
    e(n + " " + s + ", " + name + ", " + where) +
    '"' +
    (grid ? ' style="grid-row:' + row + ";grid-column:" + column + '"' : "") +
    "><small>" +
    n +
    "</small> <b>" +
    e(s) +
    "</b></button>"
  );
}

export function periodic() {
  app.innerHTML =
    '<div class="stack elementStudy"><div class="bar"><label class="grow">Find an element<input id="find" type="search" placeholder="Name, symbol or atomic number"></label><button id="allAtoms">Show all 118</button></div>' +
    '<div class="panel stack"><div id="atom" aria-live="polite"></div><div class="actions"><button id="compareAtom">Pin for comparison</button><button id="atomCSV">CSV</button><button id="atomReport" class="primary">Add to report</button></div></div>' +
    '<div class="bar"><strong id="atomCount"></strong><small>Select an element to inspect its properties. Scroll across the grid on small screens.</small></div>' +
    '<div id="atomWindow" role="region" tabindex="0" aria-label="Periodic table of elements"><div class="elements"></div></div><small>' +
    e(note) +
    "</small></div>";
  let pinned,
    active,
    rows = [];
  const sim = catalog.some((x) => x.path === "/simulations/atomic-structure/");
  const controls = all("#atomReport,#atomCSV,#compareAtom");
  function show(item) {
    active = item;
    for (const button of all(".atomTile"))
      button.setAttribute(
        "aria-pressed",
        String(+button.dataset.n === active?.[0]),
      );
    controls.forEach((button) => (button.disabled = !item));
    if (!active) {
      rows = [];
      $("#atom").textContent = "No matching element. Try a symbol such as Na.";
      return;
    }
    const [n, s, name] = active;
    const comparing = pinned && pinned !== active;
    const selected = comparing ? [pinned, active] : [active];
    rows = selected.map(details);
    const [label, , period, group, mass, shells, configuration, basis] =
      rows.at(-1);
    $("#atom").innerHTML =
      '<div class="bar"><h2>' +
      e(label) +
      "</h2>" +
      (sim
        ? '<a href="/simulations/atomic-structure/?v=' +
          encodeURIComponent(JSON.stringify([n])) +
          '">Explore electron shells</a>'
        : "") +
      "</div>" +
      (comparing
        ? table(
            ["Property", pinned[1], s],
            headers.map((heading, i) => [heading, rows[0][i], rows[1][i]]),
          )
        : '<div class="stats">' +
          Object.entries({
            "Atomic number": n,
            Period: period,
            "Group or series": group,
            "Mass (u)": mass,
            Protons: n,
            Electrons: n,
          })
            .map(
              ([key, value]) =>
                "<div><small>" +
                key +
                "</small><strong>" +
                e(value) +
                "</strong></div>",
            )
            .join("") +
          "</div>" +
          "<p><strong>Shell populations</strong> " +
          e(shells) +
          "</p><p><strong>Configuration</strong> " +
          e(configuration) +
          " · " +
          e(basis) +
          "</p>" +
          (pinned
            ? "<small>" +
              e(name) +
              " is pinned. Select another element to compare.</small>"
            : ""));
    $("#compareAtom").textContent = pinned
      ? "Unpin " + pinned[1]
      : "Pin " + s + " for comparison";
  }
  function filter(reset = false) {
    const q = $("#find").value;
    const hits = matchElements(elements, q);
    const grid = !q.trim();
    const list = $("#app .elements");
    list.classList.toggle("atomGrid", grid);
    list.innerHTML =
      hits.map((item) => tile(item, grid)).join("") +
      (grid
        ? '<span class="atomSeries">57–71</span><span class="atomSeries">89–103</span>'
        : "");
    $("#atomWindow").scrollLeft = 0;
    $("#atomCount").textContent = grid
      ? "118 elements"
      : hits.length + " matches";
    show(!reset && grid && hits.includes(active) ? active : hits[0]);
  }
  $("#app .elements").onclick = (event) => {
    const target = event.target.closest("[data-n]");
    if (target) show(elements[+target.dataset.n - 1]);
  };
  $("#find").oninput = () => filter();
  $("#allAtoms").onclick = () => {
    $("#find").value = "";
    filter();
    $("#atomWindow").focus();
    const button = $(".atomTile[aria-pressed=true]");
    if (button) button.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  $("#compareAtom").onclick = () => {
    pinned = pinned ? null : active;
    show(active);
  };
  $("#atomCSV").onclick = () => csv("elements", [headers, ...rows, [note]]);
  $("#atomReport").onclick = () => {
    const title = rows.map((row) => row[0]).join(" and ");
    transfer({
      title,
      insert: true,
      html:
        "<h1>" +
        e(title) +
        "</h1><h2>Element comparison</h2>" +
        table(headers, rows) +
        "<p>" +
        e(note) +
        "</p><h2>Discussion</h2><p></p>",
    });
  };
  filter(true);
}
