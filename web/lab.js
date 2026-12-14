import { illustration } from "./diagrams.js";
import {
  $,
  all,
  app,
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
  convert,
} from "./ui.js";
import { models, fmt } from "./models.js";
const home = page.type === "home",
  slug = home ? "projectile-motion" : page.slug;
const plotColor = "#147360";
export function chart(rows, labels, step = 0, bars = false, exporting = false) {
  let w = 560,
    h = home ? 234 : 288,
    l = 52,
    r = 537,
    t = 32,
    b = h - 43,
    ink = exporting ? "#384c47" : "var(--soft)",
    green = exporting ? plotColor : "var(--accent)",
    grid = exporting ? "#d4e1dc" : "var(--grid)";
  let xx = rows.map((a, i) => (bars ? i + 0.5 : a[0])),
    yy = rows.map((a) => a[1]);
  let x0 = bars ? 0 : Math.min(...xx),
    x1 = bars ? rows.length : Math.max(...xx),
    y0 = Math.min(0, ...yy),
    y1 = Math.max(0, ...yy);
  if (y0 === y1) y1++;
  if (x0 === x1) x1++;
  let x = (i) => l + ((r - l) * (xx[i] - x0)) / (x1 - x0),
    y = (z) => b - ((b - t) * (z - y0)) / (y1 - y0),
    str = "";
  const line = (x1, y1, x2, y2, color = grid, attrs = "") =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" ${attrs}/>`;
  const text = (x, y, s, anchor = "middle", color = ink, size = 12) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${e(s)}</text>`;
  for (let i = 0; i <= 8; i++) {
    let px = l + ((r - l) * i) / 8;
    str += line(px, t, px, b);
    if (i % 2 === 0 && !bars)
      str += text(px, b + 17, +(x0 + ((x1 - x0) * i) / 8).toPrecision(3));
  }
  for (let i = 0; i <= 4; i++) {
    let py = b - ((b - t) * i) / 4;
    str += line(l, py, r, py);
    str += text(
      l - 8,
      py + 4,
      +(y0 + ((y1 - y0) * i) / 4).toPrecision(3),
      "end",
    );
  }
  str +=
    text(l, 17, labels[1].slice(0, 34), "start") +
    text((l + r) / 2, h - 4, labels[0].slice(0, 48)) +
    line(l, t, l, b, ink) +
    line(l, y(0), r, y(0), ink);
  if (bars) {
    let width = ((r - l) / rows.length) * 0.68;
    rows.forEach(([label, v], i) => {
      str +=
        `<rect rx="2" x="${x(i) - width / 2}" y="${Math.min(y(0), y(v))}" width="${width}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" fill="${green}"/>` +
        text(x(i), b + 16, String(label).slice(0, 4), "middle", ink, 11);
    });
  } else {
    let path = rows.map((v, i) => x(i) + "," + y(v[1])).join(" ");
    if (slug === "projectile-motion" || page.mode === "function")
      str += `<polygon points="${l},${y(0)} ${path} ${r},${y(0)}" fill="${green}" opacity=".06"/>`;
    str += `<polyline points="${path}" fill="none" stroke="${green}" stroke-width="2.8" stroke-linejoin="round"/>`;
    if (slug === "projectile-motion") {
      let mid = (l + r) / 2;
      str +=
        line(mid, t, mid, b, green, 'stroke-dasharray="4 4"') +
        `<circle cx="${mid}" cy="${t}" r="4" fill="${green}"/>` +
        text(mid, t - 11, "Peak · " + fmt(y1) + " m", "middle", green, 13) +
        line(l, b, l + 68, b, ink) +
        `<circle cx="${r}" cy="${b}" r="4" fill="${green}"/>`;
    }
    if (page.type === "graph" && rows.length < 50)
      str += rows
        .map(
          (a, i) =>
            `<circle cx="${x(i)}" cy="${y(a[1])}" r="4" fill="${green}"/>`,
        )
        .join("");
    str += `<g class="chart-cursor"><circle cx="${x(step)}" cy="${y(yy[step])}" r="13" fill="#ed8845" opacity=".22"/><circle cx="${x(step)}" cy="${y(yy[step])}" r="7" fill="#e87532" stroke="white" stroke-width="2"/></g>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${e(labels.join(" versus "))}" font-family="Arial,sans-serif">${exporting ? '<rect width="100%" height="100%" fill="white"/>' : ""}${str}</svg>`;
}
async function png(svg) {
  let image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  let canvas = document.createElement("canvas");
  canvas.width = 1120;
  canvas.height = 576;
  canvas.getContext("2d").drawImage(image, 0, 0, 1120, 576);
  return canvas.toDataURL();
}
let data,
  index = 0,
  timer,
  params,
  model;
const actions =
  '<div class="actions"><button class="primary" id="send">Add to report</button><button id="csv">CSV</button><button id="svg">SVG</button><button id="png">PNG</button></div>';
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
function current() {
  if (!data) throw Error("Correct the input first.");
  return data.frames?.[index] || data;
}
function exportChart() {
  if (!data) throw Error("Correct the inputs before exporting.");
  if (data.visual) return illustration(data, index, true);
  return chart(
    current().rows,
    data.labels,
    data.frames ? 0 : index,
    data.bars,
    true,
  );
}
function exportsUI() {
  on("#svg", () => download("figure.svg", exportChart(), "image/svg+xml"));
  on("#png", async () => {
    let a = document.createElement("a");
    a.href = await png(exportChart());
    a.download = "figure.png";
    a.click();
  });
  on("#csv", () =>
    csv(slug || "observations", [
      [slug ? "Simulated • " + model.title : page.title],
      ...(data.frames
        ? [
            ["Step", "Operation", ...data.labels],
            ...data.frames.flatMap((f, i) =>
              f.rows.map((r) => [i + 1, f.label, ...r]),
            ),
          ]
        : [data.labels, ...current().rows]),
    ]),
  );
  on("#send", async () => {
    if (model) stop();
    let rows = current().rows,
      observations = data.observations?.length
        ? data.observations
        : rows.length > 26
          ? rows.filter(
              (_, i) =>
                i % Math.ceil(rows.length / 20) === 0 || i === rows.length - 1,
            )
          : rows;
    let name = (slug ? "Simulated • " : "") + (model?.title || page.title);
    let src = await png(exportChart());
    let html =
      "<h1>" +
      e(name) +
      "</h1><h2>Objective</h2><p></p><h2>Method</h2><p>" +
      e(model?.formula || "User-provided inputs") +
      "</p><p>" +
      e(model?.note || "") +
      "</p><p>" +
      e(
        model
          ? model.params
              .map(
                (v, i) =>
                  v.name + " = " + (v.choices?.[params[i]] ?? params[i]),
              )
              .join(", ")
          : "",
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
      '"><p>Figure 1. ' +
      e(name) +
      "</p><p>" +
      e(current().label || "") +
      "</p><p>" +
      (observations.length === rows.length ? "Data" : "Selected observations") +
      "</p>" +
      table(data.labels, round(observations)) +
      "<h2>Discussion</h2><p></p><h2>Conclusion</h2><p></p>";
    transfer({
      html,
      title: model?.title || page.title,
      insert: true,
      rules: { headings: "Objective\nMethod\nResults\nDiscussion\nConclusion" },
    });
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
    $("#stats").innerHTML = stats(data.stats);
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
  $("#progress").value = index;
  $("#frame").textContent = f.label
    ? index + 1 + " / " + data.frames.length + " · " + f.label
    : data.labels
        .map((l, i) => l + " " + fmt(f.rows[index][i]))
        .join("   ·   ");
  if (data.frames || index === 0 || !$("#series table"))
    $("#series").innerHTML = table(data.labels, round(f.rows));
}
function stop() {
  clearInterval(timer);
  timer = null;
  $("#play").setAttribute("aria-label", "Play");
  $("#play").innerHTML = '<i data-i="Play"></i>';
  icons();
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
    data.observations = [];
    if (!home) {
      $("#progress").max = (data.frames || data.rows).length - 1;
      $("#recorded").innerHTML = "";
      $("#series").innerHTML = "";
    }
    draw();
  } catch (x) {
    $("#plot").textContent = x.message;
    $("#stats").textContent = "";
    data = null;
    if (!home)
      for (let id of ["frame", "series", "recorded"])
        $("#" + id).textContent = "";
  }
}
function lab() {
  model = models[slug];
  let initial = [];
  try {
    initial = JSON.parse(query.get("v") || "[]") || [];
    if (!Array.isArray(initial)) initial = [];
  } catch {}
  let controls = model.params.map(
    ({ name, val, min, max, step, choices }, i) => {
      let value = ["number", "string"].includes(typeof initial[i])
        ? initial[i]
        : val;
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
    icons();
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
  on("#Maximize", () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : $("#stage").requestFullscreen(),
  );
  on("#record", () => {
    let rows = current().rows;
    if (!data.frames) rows = [rows[index]];
    data.observations.push(...rows);
    $("#recorded").innerHTML = table(data.labels, round(data.observations));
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
    else localStorage[slug] = path;
    $("#saved").innerHTML = '<a href="' + e(path) + '">Reopen saved setup</a>';
    toast(user ? "Saved to workspace" : "Saved on this device");
  });
  if (!user && localStorage[slug]?.startsWith(location.pathname + "?"))
    $("#saved").innerHTML =
      '<a href="' + e(localStorage[slug]) + '">Reopen saved setup</a>';
  on("#link", async () => {
    await navigator.clipboard.writeText(location.origin + url());
    toast("Link copied");
  });
  exportsUI();
}
export async function start() {
  if (slug) return lab();
  if (page.type === "elements") {
    let elements = (await import("./elements.json")).default;
    app.innerHTML =
      '<div class="stack"><input id="find" type="search" aria-label="Find element" placeholder="Search elements"><div class="panel" id="atom" aria-live="polite"></div><div class="elements"></div></div>';
    function show([n, s, name, m]) {
      $("#atom").innerHTML =
        "<h2>" +
        e(s) +
        " · " +
        e(name) +
        "</h2>" +
        stats({
          "Atomic number": n,
          "Atomic mass (u)": m,
          Protons: n,
          "Electrons (neutral)": n,
        });
    }
    function filter() {
      let hits = elements.filter((a) =>
        a
          .slice(0, 3)
          .join(" ")
          .toLowerCase()
          .includes($("#find").value.toLowerCase()),
      );
      $("#app .elements").innerHTML = hits
        .map(
          ([n, s, name]) =>
            '<button data-n="' +
            n +
            '" title="' +
            e(name) +
            '">' +
            n +
            " " +
            s +
            "</button>",
        )
        .join("");
      all("[data-n]").forEach(
        (b) => (b.onclick = () => show(elements[b.dataset.n - 1])),
      );
      if (hits.length) show(hits[0]);
      else $("#atom").textContent = "No match.";
    }
    $("#find").oninput = filter;
    filter();
    return;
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
        )
      : fn
        ? field("expr", "f(x)", "sin(x)") +
          field("a", "From", 0, "number") +
          field("b", "To", 6.28, "number")
        : field("x", "Horizontal label", "Time (s)") +
          field("y", "Vertical label", "Temperature (°C)") +
          field(
            "pairs",
            "One x,y pair per line",
            "0,20\n1,25\n2,33\n3,35",
            "area",
          ) +
          field(
            "data",
            "Import two columns",
            "",
            "file",
            'accept=".csv,.xlsx"',
          )) +
    '<button id="run" class="primary">Calculate</button></div><div class="panel stack"><div id="result" aria-live="polite"></div>' +
    actions +
    "</div></div>";
  let val = (k) => $("[name=" + k + "]").value;
  on(
    "[name=data]",
    async (ev) => {
      let doc = new DOMParser().parseFromString(
        (await convert(ev.target.files[0])).html,
        "text/html",
      );
      $("[name=pairs]").value = [...doc.querySelectorAll("tr")]
        .map((r) =>
          [...r.cells]
            .slice(0, 2)
            .map((x) => x.textContent)
            .join(","),
        )
        .join("\n");
    },
    "change",
  );
  async function run() {
    data = null;
    $("#result").textContent = "Calculating…";
    try {
      if (chem) {
        let r = await api("chem", { formula: val("formula"), mode: page.mode });
        data = {
          rows: r.rows.map((a) => [a[0], a[2]]),
          labels: [r.labels[0], r.labels[2]],
          bars: true,
          stats: { Result: r.result },
        };
        $("#result").innerHTML =
          "<h2>" +
          e(r.result) +
          "</h2>" +
          table(r.labels, round(r.rows)) +
          chart(data.rows, data.labels, 0, true);
        return;
      }
      if (fn)
        data = (await import("./plot.js")).sample(
          val("expr"),
          Number(val("a")),
          Number(val("b")),
        );
      else {
        let rows = val("pairs")
          .trim()
          .split(/\n/)
          .map((r) =>
            r.split(",").map((s) => (s.trim() === "" ? NaN : Number(s))),
          );
        if (
          rows.length < 2 ||
          rows.length > 1000 ||
          rows.some(
            (a) =>
              a.length !== 2 ||
              a.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e12),
          )
        )
          throw Error(
            "Provide 2–1000 pairs of finite numbers without headers.",
          );
        data = { rows, labels: [val("x"), val("y")] };
      }
      $("#result").innerHTML =
        chart(data.rows, data.labels) +
        stats(data.stats) +
        "<details><summary>Data table</summary>" +
        table(data.labels, round(data.rows)) +
        "</details>";
    } catch (x) {
      $("#result").textContent = x.message;
    }
  }
  on("#run", run);
  exportsUI();
  await run();
}
