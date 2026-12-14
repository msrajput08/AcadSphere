import { build } from "esbuild";
import fs from "node:fs";
import { models, fmt } from "./web/models.js";
fs.rmSync("static/dist", { recursive: true, force: true });
fs.mkdirSync("static/dist", { recursive: true });
function example(model) {
  const inputs = model.params
    .map((p) => p.name + " = " + (p.choices?.[p.val] ?? p.val))
    .join(", ");
  const trial = model.run(...model.params.map((x) => x.val));
  const stats = Object.entries(trial.stats || {}).map(
    ([name, value]) => name + " " + value,
  );
  if (trial.frames)
    return (
      inputs +
      ". The final step is “" +
      trial.frames.at(-1).label +
      "”. " +
      stats.join(" · ") +
      "."
    );
  const selected = trial.rows[0];
  const row = trial.labels
    .map((name, j) => name + " " + fmt(selected[j]))
    .join(" · ");
  return (
    inputs +
    ". " +
    (stats.length ? stats.join(" · ") : "First row — " + row) +
    "."
  );
}
function practice(model) {
  const control = model.params[0];
  const trial = model.run(...model.params.map((p) => p.val));
  let input;
  if (control.choices) input = "Compare " + control.choices.join(", ") + ".";
  else if (typeof control.val === "string")
    input = "Start with “" + control.val + "” and change one entry at a time.";
  else
    input =
      "Use values from " +
      control.min +
      " to " +
      control.max +
      " in steps of " +
      control.step +
      ".";
  const reading = trial.frames
    ? "Pause after each operation and compare the intermediate states."
    : "Record two rows and compare " +
      trial.labels.slice(0, 2).join(" and ") +
      ".";
  return [
    "How can I explore " + control.name + "?",
    input +
      " " +
      reading +
      " Keep the simulated label and the settings with your results.",
  ];
}
fs.writeFileSync(
  "static/dist/labs.json",
  JSON.stringify(
    Object.entries(models).map(([slug, m]) => [
      slug,
      m.title,
      m.category,
      m.note,
      m.formula,
      example(m),
      practice(m),
    ]),
  ),
);
const { metafile } = await build({
  metafile: true,
  entryPoints: ["web/app.js", "web/app.css"],
  bundle: true,
  format: "esm",
  splitting: true,
  outdir: "static/dist",
  target: "es2022",
  minify: true,
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file", ".csl": "text" },
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
  logLevel: "info",
});

// Preload only static imports. Avoid loading the editor, math engine or
// citation styles for a visitor who just wants to try a simulation.
const preload = {};
for (const [file, info] of Object.entries(metafile.outputs)) {
  if (!info.entryPoint?.endsWith(".js")) continue;
  const modules = new Set();
  function walk(path) {
    if (modules.has(path)) return;
    modules.add(path);
    for (const child of metafile.outputs[path].imports)
      if (child.kind === "import-statement" && !child.external)
        walk(child.path);
  }
  walk(file);
  preload[info.entryPoint.slice(4, -3)] = [...modules].map((x) => "/" + x);
}
fs.writeFileSync("static/dist/preload.json", JSON.stringify(preload));

// Build a zero-request school edition from the same models as the hosted labs.
import { createHash } from "node:crypto";
const offline = await build({
  entryPoints: ["web/classroom.js"],
  bundle: true,
  format: "iife",
  write: false,
  minify: true,
  target: "es2022",
  metafile: true,
});
if (Object.keys(offline.metafile.inputs).some((path) => path.includes("node_modules/")))
  throw Error("Review offline redistribution before adding external dependencies");
const code = offline.outputFiles[0].text;
if (/<\/script/i.test(code)) throw Error("Unsafe inline bundle");
const hash = createHash("sha256").update(code).digest("base64");
fs.writeFileSync("classroom.html", fs.readFileSync("web/classroom.html", "utf8")
  .replace("__HASH__", hash).replace("__SCRIPT__", () => code));
