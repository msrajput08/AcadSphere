// Standalone file. Keep imports limited to the application's pure model and SVG code.
import { models, fmt } from "./models.js";
import { renderChart } from "./chart.js";
import { illustration } from "./diagrams.js";

const $ = (id) => document.getElementById(id);
const e = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let slug,
  model,
  values,
  data,
  timer,
  index = 0;
const groups = new Map();
for (const [id, item] of Object.entries(models)) {
  if (!groups.has(item.category)) {
    const group = document.createElement("optgroup");
    group.label = item.category;
    $("model").append(group);
    groups.set(item.category, group);
  }
  groups.get(item.category).append(new Option(item.title, id));
}
$("model").value = "projectile-motion";
function pause() {
  clearInterval(timer);
  timer = null;
  $("play").textContent = "Play";
  $("readout").setAttribute("aria-live", "polite");
}
function choose() {
  slug = $("model").value;
  model = models[slug];
  $("title").textContent = model.title;
  $("note").textContent = model.note;
  $("rule").textContent = model.formula;
  $("inputs").replaceChildren(
    ...model.params.map((p, i) => {
      const label = document.createElement("label");
      const control = document.createElement(p.choices ? "select" : "input");
      label.textContent = p.name;
      if (p.choices)
        p.choices.forEach((v, n) => control.add(new Option(v, String(n))));
      else if (typeof p.val === "number") {
        Object.assign(control, {
          type: "number",
          min: p.min,
          max: p.max,
          step: p.step,
        });
      } else control.maxLength = 250;
      Object.assign(control, {
        id: "p" + i,
        value: p.val,
        required: true,
        autocomplete: "off",
      });
      control.oninput = calculate;
      label.append(control);
      return label;
    }),
  );
  calculate();
}
function calculate() {
  pause();
  data = null;
  index = 0;
  $("progress").value = 0;
  for (const id of ["play", "progress", "step", "keep"]) $(id).disabled = true;
  for (const label of $("inputs").children) delete label.dataset.value;
  for (const id of ["plot", "count", "series", "stats"])
    $(id).replaceChildren();
  try {
    values = model.params.map((p, i) => {
      const el = $("p" + i);
      if (!el.checkValidity() || !el.value.trim())
        throw Error(
          "Check " +
            p.name +
            (p.min === undefined ? "." : " · " + p.min + " to " + p.max + "."),
        );
      return typeof p.val === "number" ? Number(el.value) : el.value;
    });
    data = model.run(...values);
    $("note").textContent = [model.note, data.guidance].filter(Boolean).join(" ");
    $("rule").textContent = [model.formula, data.equation, data.complexity?.summary].filter(Boolean).join(" ");
    model.params.forEach(
      (p, i) =>
        ($("p" + i).parentElement.dataset.value =
          p.choices?.[values[i]] ?? values[i]),
    );
    $("progress").max = (data.frames || data.rows).length - 1;
    const summary = Object.entries(data.stats || {})
      .map(([key, value]) => key + " " + value)
      .join("  ·  ");
    $("stats").textContent = summary ? "Full run · " + summary : "";
    draw();
    for (const id of ["play", "progress", "step", "keep"])
      $(id).disabled = false;
  } catch (err) {
    data = null;
    $("readout").textContent = err.message;
  }
}
function draw() {
  const frame = data.frames?.[index] || data;
  $("plot").innerHTML = data.visual
    ? illustration(data, index, false)
    : renderChart(
        { slug, page: {}, home: false, e },
        frame.rows,
        data.labels,
        data.frames ? 0 : index,
        data.bars,
      );
  $("progress").value = index;
  $("count").textContent = index + 1 + " / " + (Number($("progress").max) + 1);
  const reading = (row) =>
    data.labels.map((k, n) => k + " " + fmt(row[n])).join(" · ");
  $("readout").textContent =
    "At this step · " + (frame.label || reading(frame.rows[index]));
  if (index === 0 || data.frames || !$("series").firstChild) {
    $("series").innerHTML =
      "<table><thead><tr>" +
      data.labels.map((v) => "<th scope='col'>" + e(v) + "</th>").join("") +
      "</tr></thead><tbody>" +
      frame.rows
        .map(
          (row) =>
            "<tr>" +
            row.map((v) => "<td>" + e(fmt(v)) + "</td>").join("") +
            "</tr>",
        )
        .join("") +
      "</tbody></table>";
  }
}
function step() {
  const max = Number($("progress").max);
  index = index >= max ? 0 : index + 1;
  if (index === max) pause();
  draw();
}
$("step").onclick = () => {
  pause();
  step();
};
$("play").onclick = () => {
  if (timer) return pause();
  $("play").textContent = "Pause";
  $("readout").setAttribute("aria-live", "off");
  timer = setInterval(step, data.frames ? 700 : 85);
};
$("progress").oninput = () => {
  pause();
  index = Number($("progress").value);
  draw();
};
$("model").onchange = $("reset").onclick = choose;
$("keep").onclick = () => {
  pause();
  const record = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = model.title + " · Step " + $("count").textContent;
  const inputs = document.createElement("div");
  inputs.textContent = model.params
    .map((p, i) => p.name + " " + (p.choices?.[values[i]] ?? values[i]))
    .join(", ");
  const result = document.createElement("div");
  result.textContent = [$("readout").textContent, $("stats").textContent]
    .filter(Boolean)
    .join(" · ");
  record.append(title, inputs, result);
  $("records").append(record);
  $("help").textContent =
    "Recorded " +
    $("records").childElementCount +
    ". Compare observations after changing one input.";
  $("undo").disabled = false;
};
const help = $("help").textContent;
$("help").setAttribute("role", "status");
$("undo").onclick = () => {
  $("records").lastElementChild?.remove();
  $("undo").disabled = !$("records").childElementCount;
  $("help").textContent = $("undo").disabled
    ? help
    : "Remaining observations · " + $("records").childElementCount;
};
$("print").onclick = () => {
  pause();
  window.print();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
choose();
