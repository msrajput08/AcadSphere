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
    ]),
  ),
);
await build({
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
