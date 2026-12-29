import { read, write } from "./storage.js";
import { updateComparison } from "./algorithm-view.js";
import { graphFields, graphControls, png } from "./graph-controls.js";
import { renderChart } from "./chart.js";
import { illustration } from "./diagrams.js";
import {
  $,
  all,
  app,
  catalog,
  e,
  page,
  icon,
  icons,
  table,
  download,
  transfer,
  field,
  api,
  user,
  files,
  toast,
  on,
  csv,
  query,
} from "./ui.js";
import { notebook, loadNotebook } from "./lab-notebook.js";
import { models, fmt } from "./models.js";
const home = page.type === "home",
  slug = home ? "projectile-motion" : page.slug;
export const chart = (...args) => renderChart({ home, slug, page, e }, ...args);
let assigned = user && page.type === "lab" && /^[a-f0-9-]{36}$/.test(query.get("assignment") || "")
  ? query.get("assignment") : "";
let trials;
let data,
  index = 0,
  timer,
  params,
  model;
const actions =
  '<div class="actions"><button class="primary" id="send">Add to report</button><button id="csv">CSV</button><button id="svg">SVG</button><button id="png">PNG</button></div>';
// Keep the descriptive formula as text. Expand selected models with an
// editable equation that also survives export to native Word math.
const labEquation = new Map([
  ["projectile-motion", String.raw`R=\frac{v^2\sin{(2\theta)}}{g}`],
  ["newtons-second-law", String.raw`s=vt+\frac{Ft^2}{2m}`],
  ["kinetic-energy", String.raw`K=\frac{mv^2}{2}`],
  ["ohms-law", String.raw`I=\frac{V}{R}`],
]);
const stats = (obj) =>
  '<div class="stats">' +
  Object.entries(obj || {})
    .map(
      ([name, value]) =>
        "<div><small>" +
        e(name) +
        "</small><strong>" +
        e(value) +
        "</strong></div>",
    )
    .join("") +
  "</div>";
const round = (rows) => rows.map((a) => a.map(fmt));
const chemRow = row => row.map(v =>
  typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(7)) : v,
);
function current() {
  if (!data) throw Error("Correct the input first.");
  return data.frames?.[index] || data;
}
function exportChart() {
  if (!data) throw Error("Correct the inputs before exporting.");
  if (data.visual) return illustration(data, index, true);
  return chart(
    data.plotRows || current().rows,
    data.plotLabels || data.labels,
    data.frames ? 0 : index,
    data.bars,
    true,
  );
}
function exportsUI() {
  on("#svg", () => download("figure.svg", exportChart(), "image/svg+xml"));
  on("#png", async () => {
    let a = document.createElement("a");
    const previous = data;
    a.href = await png(exportChart());
    if (previous !== data) return;
    a.download = "figure.png";
    a.click();
  });
  on("#csv", () => {
    current();
    return csv(slug || "observations", [
      [slug ? "Simulated • " + model.title : page.title],
      ...(data.method ? [["Input", data.input], ["Result", data.stats.Result], ["Method", data.method]] : []),
      ...(data.frames
        ? [
            ...(data.complexity ? [["Algorithm", data.complexity.summary], ["Inputs", ...params]] : []),
            ["Step", "Operation", ...data.labels, ...Object.keys(data.frames[0].metrics || {})],
            ...data.frames.flatMap((f, i) =>
              f.rows.map((r) => [i + 1, f.label, ...r, ...Object.values(f.metrics || {})]),
            ),
          ]
        : [data.labels, ...current().rows]),
    ]);
  });
  on("#send", async () => {
    if (model) stop();
    const recorded = trials?.observations(params);
    let rows = current().rows,
      observations = recorded?.length
        ? recorded
        : rows.length > 26 && !data.method
          ? rows.filter(
              (_, i) =>
                i % Math.ceil(rows.length / 20) === 0 || i === rows.length - 1,
            )
          : rows;
    let name = (slug ? "Simulated • " : "") + (model?.title || page.title);
    const previous = data;
    let src = await png(exportChart());
    if (previous !== data) return;
    const embedded =
      !model && page.type === "graph" && page.mode !== "function"
        ? ' data-plot="' +
          e(JSON.stringify({ rows: data.rows, labels: data.labels })) +
          '"'
        : "";
    let html =
      "<h1>" +
      e(name) +
      "</h1><h2>Objective</h2><p></p><h2>Method</h2><p>" +
      e([data.method || model?.formula || "User-provided inputs", data.equation].filter(Boolean).join(" · ")) +
      "</p>" +
      (labEquation.has(slug) ? '<div data-type="block-math" data-latex="' + e(labEquation.get(slug)) + '"></div>' : "") +
      "<p>" +
      e([model?.note, data.complexity?.summary].filter(Boolean).join(" ")) +
      "</p><p>" +
      e(
        model
          ? model.params
              .map(
                (v, i) =>
                  v.name + " = " + (v.choices?.[params[i]] ?? params[i]),
              )
              .join(", ")
          : data.input || "",
      ) +
      "</p><h2>Results</h2><p>" +
      e(
        Object.entries(data.stats || {})
          .map(([k, v]) => k + " " + v)
          .join(" • "),
      ) +
      '</p><img alt="' +
      e(name) +
      '" src="' +
      src +
      '"' +
      embedded +
      "><p>Figure 1. " +
      e(name) +
      "</p><p>" +
      e(current().label || "") +
      "</p><p>" +
      (observations.length === rows.length ? "Data" : "Selected observations") +
      "</p>" +
      table(data.labels, data.method ? observations.map(chemRow) : round(observations)) +
      (trials?.report() || "") +
      "<h2>Discussion</h2><p></p><h2>Conclusion</h2><p></p>";
    transfer({
      html,
      title: model?.title || page.title,
      insert: true,
      assignment: assigned,
      rules: { headings: "Objective\nMethod\nResults\nDiscussion\nConclusion" },
    }, assigned ? "/tools/academic-report-maker/?assignment=" + assigned + "&fromLab=1" : undefined);
  });
}
// A playback tick changes only the marker on an ordinary line chart.
// Keep the axes, text, SVG geometry and summary in the DOM between ticks.
let drawn;
function draw() {
  let f = current();
  const plot = $("#plot");
  if (data !== drawn || data.frames || data.visual) {
    plot.innerHTML = data.visual
      ? illustration(data, index, false)
      : chart(f.rows, data.labels, data.frames ? 0 : index, data.bars);
    $("#stats").innerHTML = (data.complexity ? "<small>Full run</small>" : "") + stats(data.stats) + (data.guidance
      ? '<p>' + e(data.guidance) + '</p>' + (data.equation ? '<small>' + e(data.equation) + '</small>' : "")
      : "");
    drawn = data;
  }
  if (!data.frames && !data.visual && !data.bars) {
    const point = plot.querySelector("polyline").points.getItem(index);
    for (const dot of plot.querySelectorAll(".chart-cursor circle")) {
      dot.cx.baseVal.value = point.x;
      dot.cy.baseVal.value = point.y;
    }
  }
  if (home) return;
  trials?.showStep(params,index);
  $("#progress").value = index;
  $("#frame").textContent = f.label
    ? index + 1 + " / " + data.frames.length + " · " + f.label
    : data.labels
        .map((l, i) => l + " " + fmt(f.rows[index][i]))
        .join("   ·   ");
  const counts = Object.entries(f.metrics || {});
  if (counts.length)
    $("#frame").textContent += " · So far " + counts.map(([k,v]) => k + " " + v).join(" · ");
  if (data.frames || index === 0 || !$("#series table"))
    $("#series").innerHTML = table(data.labels, round(f.rows));
}
function stop() {
  clearInterval(timer);
  timer = null;
  $("#play").setAttribute("aria-label", "Play");
  $("#play").innerHTML = '<i data-i="Play"></i>';
  icons($("#play"));
}
function calculate() {
  stop();
  index = home ? 39 : 0;
  data = null;
  try {
    params = model.params.map((p, i) => {
      let input = $("#p" + i);
      if (
        !input.checkValidity() ||
        (typeof p.val === "number" && input.value === "")
      )
        throw Error("Use a value in range for " + p.name);
      return typeof p.val === "number" ? +input.value : input.value;
    });
    data = model.run(...params);
    if (!home) {
      $("#progress").max = (data.frames || data.rows).length - 1;
      $("#series").innerHTML = "";
    }
    draw();
  } catch (x) {
    $("#plot").textContent = x.message;
    $("#stats").textContent = "";
    data = null;
    if (!home)
      for (let id of ["frame", "series"])
        $("#" + id).textContent = "";
  }
  updateComparison(data, params?.[0]);
}
async function lab() {
  model = models[slug];
  const book = !home && query.has("notebook")
    ? await loadNotebook(query.get("notebook"), model) : null;
  if (book) assigned = book.body.notebook.assignment;
  let initial = [];
  try {
    initial = book?.body.notebook.params ?? (JSON.parse(query.get("v") || "[]") || []);
    if (!Array.isArray(initial)) initial = [];
  } catch {}
  let controls = model.params.map(
    ({ name, val, min, max, step, choices }, i) => {
      let value = typeof initial[i] === typeof val ? initial[i] : val;
      if (typeof value === "string" && value.length > 350) value = val;
      if (choices) {
        return (
          "<label>" +
          e(name) +
          '<select id="p' +
          i +
          '">' +
          choices
            .map(
              (name, j) =>
                '<option value="' +
                j +
                '"' +
                (+value === j ? " selected" : "") +
                ">" +
                e(name) +
                "</option>",
            )
            .join("") +
          "</select></label>"
        );
      }
      if (typeof val === "string")
        return `<label>${e(name)}<input id="p${i}" maxlength="350" value="${e(value)}"></label>`;
      let attrs = `min="${min}" max="${max}" step="${step}" value="${e(value)}"`;
      return `<div><label for="p${i}">${e(home ? ["Speed", "Angle"][i] || name : name)} ${home ? '<output id="o' + i + '"></output>' : ""}</label>${home ? "" : '<input required id="p' + i + '" type="number" ' + attrs + ">"}<input aria-label="${e(name)} slider" type="range" id="${home ? "p" : "s"}${i}" ${attrs}></div>`;
    },
  );
  let play = icon("Play", "Play", "play", "icon primary");
  const plot = '<div class="plot" id="plot"></div>';
  if (home)
    app.innerHTML =
      '<div class="bar"><span class="row"><i data-i="Orbit"></i>Projectile motion</span><a href="/simulations/projectile-motion/" class="chip">Open lab <i data-i="ArrowUpRight"></i></a></div>' +
      plot +
      '<div class="actions">' +
      controls.slice(0, 2).join("") +
      play +
      "</div><div hidden>" +
      controls[2] +
      '</div><div id="stats"></div>';
  else
    app.innerHTML = `<div class="labgrid"><div class="stack panel"><div class="bar"><h2>Inputs</h2>${icon("RotateCcw", "Reset", "reset")}</div>${controls.join("")}<div class="actions"><button id="config">Save setup</button><button id="link">Copy link</button></div><small id="saved"></small></div>
 <div class="panel stack" id="stage"><div class="bar"><span class="chip">Simulated data</span>${icon("Maximize", "Presentation mode")}</div>${plot}<div id="frame"></div><div class="row">${play}${icon("StepForward", "Step", "step")}<input type="range" aria-label="Step" min="0" id="progress" class="grow"><select id="speed" class="small" aria-label="Speed"><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select></div><div id="stats"></div>${actions}<details><summary>Observation table</summary><button id="record">Record current step</button><div id="recorded"></div><h3>Current data</h3><div id="series"></div></details></div></div>`;
  model.params.forEach((p, i) => {
    let input = $("#p" + i),
      slider = $("#s" + i);
    function sync() {
      if (home) $("#o" + i).textContent = input.value + [" m/s", "°", ""][i];
      else if (slider) slider.value = input.value;
    }
    sync();
    input.oninput = () => {
      sync();
      calculate();
    };
    if (slider)
      slider.oninput = () => {
        input.value = slider.value;
        calculate();
      };
  });
  if (!home && model.category === "Computer science") {
    const cost = document.createElement("div");
    cost.id = "algorithmCost";
    $("#stage").append(cost);
  }
  calculate();
  function advance() {
    let max = (data.frames || data.rows).length - 1;
    index = index >= max ? 0 : index + 1;
    draw();
    if (index === max) stop();
  }
  on("#play", () => {
    if (!data) return;
    if (timer) return stop();
    $("#play").setAttribute("aria-label", "Pause");
    $("#play").innerHTML = '<i data-i="Pause"></i>';
    icons($("#play"));
    timer = setInterval(
      advance,
      (data.frames ? 650 : 40) / Number($("#speed")?.value || 1),
    );
  });
  if (home) return;
  on("#step", () => {
    if (data) {
      stop();
      advance();
    }
  });
  on(
    "#progress",
    (ev) => {
      if (data) {
        stop();
        index = +ev.target.value;
        draw();
      }
    },
    "input",
  );
  on("#reset", () => {
    model.params.forEach((p, i) => {
      $("#p" + i).value = p.val;
      if ($("#s" + i)) $("#s" + i).value = p.val;
    });
    calculate();
  });
  const stage = $("#stage"),
    expand = $("#Maximize");
  const presenter = document.createElement("dialog");
  presenter.className = "presentation";
  presenter.setAttribute("aria-label", model.title);
  const anchor = document.createComment("Presentation position");
  stage.before(anchor);
  function mode(expanded) {
    const label = expanded ? "Exit presentation mode" : "Presentation mode";
    expand.setAttribute("aria-pressed", String(expanded));
    expand.setAttribute("aria-label", label);
    expand.title = label;
  }
  mode(false);
  document.addEventListener("fullscreenchange", () =>
    mode(document.fullscreenElement === stage),
  );
  presenter.addEventListener("close", () => {
    anchor.after(stage);
    presenter.remove();
    mode(false);
    expand.focus();
  });
  on(expand, async () => {
    if (presenter.open) return presenter.close();
    if (document.fullscreenElement === stage) return document.exitFullscreen();
    try {
      if (document.fullscreenEnabled && stage.requestFullscreen) {
        await stage.requestFullscreen();
        return;
      }
    } catch {}
    // Browsers that disallow arbitrary element fullscreen still support
    // a labelled modal with native focus containment and Escape.
    document.body.append(presenter);
    presenter.append(stage);
    presenter.showModal();
    mode(true);
    expand.focus();
  });
  if (assigned) {
    $("#send").textContent = "Add to assignment report";
    const back = document.createElement("a");
    back.href = "/classes/#assignment-" + assigned;
    back.textContent = "Back to assignment";
    $("#saved").after(back);
  }
  const restore = (values, step) => {
    values.forEach((value,i) => {
      $("#p"+i).value = value;
      if ($("#s"+i)) $("#s"+i).value = value;
    });
    calculate();
    if (!data) throw Error("Check these inputs against the current model.");
    index = Math.min(Math.max(0, step), (data.frames || data.rows).length - 1);
    draw();
  };
  trials = notebook(slug, model, assigned, restore, book, () => {
    stop();
    current();
    return { params: [...params], index };
  });
  if (book) {
    if (data) restore(initial, book.body.notebook.index);
    $("#recorded").closest("details").open = true;
  }
  on("#record", () => {
    stop();
    trials.record(data, current(), params, index);
  });
  function url() {
    current();
    return (
      location.pathname + "?v=" + encodeURIComponent(JSON.stringify(params))
    );
  }
  on("#config", async () => {
    let path = url();
    if (user)
      await files("create", {
        title: model.title,
        kind: "simulation",
        body: { path },
      });
    else if (!write(slug, path))
      throw Error("Device storage unavailable. Copy the link to keep these settings.");
    $("#saved").innerHTML = '<a href="' + e(path) + '">Reopen saved setup</a>';
    toast(user ? "Saved to workspace" : "Saved on this device");
  });
  const savedPath = !user ? read(slug) : null;
  if (savedPath?.startsWith(location.pathname + "?"))
    $("#saved").innerHTML =
      '<a href="' + e(savedPath) + '">Reopen saved setup</a>';
  on("#link", async () => {
    const full = location.origin + url();
    try {
      await navigator.clipboard.writeText(full);
      toast("Link copied");
    } catch {
      const box = document.createElement("input");
      box.readOnly = true;
      box.value = full;
      box.setAttribute("aria-label", "Simulation link to copy");
      $("#saved").replaceChildren(box);
      box.select();
      toast("Copy the selected link.");
    }
  });
  exportsUI();
}
export async function start() {
  if (slug) return lab();
  if (page.type === "elements") {
    const { periodic } = await import("./periodic.js");
    return periodic();
  }
  let chem = page.type === "chem",
    fn = page.mode === "function";
  app.innerHTML =
    '<div class="labgrid"><div class="panel stack" id="values">' +
    (chem
      ? field(
          "formula",
          "Chemical " + (page.mode === "mass" ? "formula" : "equation"),
          page.mode === "mass" ? "Ca(OH)2" : "Fe + O2 -> Fe2O3",
          "text", 'maxlength="1500" aria-describedby="chemHelp"',
        ) +
          '<small id="chemHelp">Enter neutral formulas with matched brackets. Subscripts and hydrates such as CuSO₄·5H₂O are supported. ' +
          (page.mode === "mass" ? 'Use the middle dot for water of hydration.' : 'Use → or -> and omit coefficients. Ion charges and non-unique solutions are unsupported.') +
          '</small>'
      : fn
        ? field("expr", "f(x)", "sin(x)") +
          field("a", "From", 0, "number") +
          field("b", "To", 6.28, "number")
        : graphFields()) +
    '<button id="run" class="primary">Calculate</button></div><div class="panel stack"><div id="result" aria-live="polite"></div>' +
    actions +
    "</div></div>";
  let val = (k) => $("[name=" + k + "]").value;
  let revision = 0;
  function invalidate() {
    revision++;
    data = null;
    $("#result").textContent =
      chem ? "Calculate again to refresh the result and downloads." : "Calculate again to update the graph and downloads.";
    all("#send,#csv,#svg,#png").forEach((button) => (button.disabled = true));
  }
  const getGraph =
    !chem && !fn ? graphControls($("#values"), invalidate, run) : null;
  if (!getGraph) $("#values").addEventListener("input", invalidate);
  async function run() {
    invalidate();
    const id = revision;
    $("#result").textContent = "Calculating…";
    try {
      if (chem) {
        let r = await api("chem", { formula: val("formula"), mode: page.mode });
        if (id !== revision) return;
        const mass = page.mode === "mass";
        const method = mass
          ? "Multiply each atom count by its tabulated mass and sum the contributions. Divide each contribution by the total and multiply by 100 for mass percent. Values use the periodictable dataset."
          : "Compare the atom counts with every coefficient set to one. Solve one conservation equation per element, then reduce the positive coefficients to the smallest whole-number ratio. Equal counts do not establish reaction feasibility.";
        const column = mass ? 2 : 1;
        data = {
          input: r.formula, method, rows: r.rows, labels: r.labels,
          plotRows: r.rows.map(row => [row[0], row[column]]),
          plotLabels: [r.labels[0],r.labels[column]],
          bars: true,
          stats: { Result: r.result },
        };
        $("#result").innerHTML =
          "<h2>" + e(r.result) + "</h2><p>" + e(method) + "</p>" +
          table(r.labels, r.rows.map(chemRow)) +
          chart(data.plotRows, data.plotLabels, 0, true);
        return;
      }
      if (fn) {
        const { sample } = await import("./plot.js");
        if (id !== revision) return;
        data = sample(val("expr"), Number(val("a")), Number(val("b")));
      } else data = getGraph();
      $("#result").innerHTML =
        chart(data.rows, data.labels) +
        stats(data.stats) +
        "<details><summary>Data table</summary>" +
        table(data.labels, round(data.rows)) +
        "</details>";
    } catch (x) {
      if (id !== revision) return;
      data = null;
      $("#result").textContent = x.message;
    } finally {
      if (id === revision && data)
        all("#send,#csv,#svg,#png").forEach(
          (button) => (button.disabled = false),
        );
    }
  }
  on("#run", run);
  exportsUI();
  await run();
}
