import { build } from "esbuild";
import fs from "node:fs";
import { models } from "./web/models.js";
fs.rmSync("static/dist", { recursive: true, force: true });
fs.mkdirSync("static/dist", { recursive: true });
fs.writeFileSync(
  "static/dist/labs.json",
  JSON.stringify(
    Object.entries(models).map(([slug, m]) => [
      slug,
      m.title,
      m.category,
      m.note,
      m.formula,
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
