import { table, csv } from "./ui.js";
import { models } from "./models.js";

export function updateComparison(run, input) {
  const target = document.getElementById("algorithmCost");
  if (!target) return;
  target.replaceChildren();
  if (!run?.complexity) return;
  const explanation = document.createElement("p");
  explanation.textContent = run.complexity.summary;
  target.append(explanation);
  if (!("Comparisons" in run.stats)) return;
  const details = document.createElement("details");
  details.innerHTML =
    "<summary>Compare five sorts on this input</summary>" +
    "<p>Counts cover the entire run. Each key comparison counts once. Writes count assignments to the main array, including two per swap, even when the indices match. Temporary copies are excluded.</p>" +
    '<div id="sortRows"></div><button type="button">Download comparison CSV</button>';
  const heads = ["Sort", "Comparisons", "Writes", "Worst time", "Extra space"];
  let rows;
  const populate = () => {
    if (rows) return;
    rows = Object.entries(models)
      .filter(([key]) => key.endsWith("-sort"))
      .map(([, m]) => {
        const result = m.run(input);
        return [
          m.title.replace(" Visualizer", ""),
          result.stats.Comparisons,
          result.stats.Writes,
          result.complexity.time,
          result.complexity.space,
        ];
      });
    details.querySelector("#sortRows").innerHTML = table(heads, rows);
  };
  details.ontoggle = () => {
    if (details.open) populate();
  };
  details.querySelector("button").onclick = () => {
    populate();
    csv("sort-comparison", [["Simulated input", input], heads, ...rows]);
  };
  target.append(details);
}
