import { models } from "../web/models.js";
import { sample } from "../web/plot.js";
import assert from "node:assert/strict";
const run = (slug, ...args) =>
  models[slug].run(
    ...(args.length ? args : models[slug].params.map((p) => p.val)),
  );
for (let [slug, m] of Object.entries(models)) {
  const r = run(slug);
  assert.ok(r.rows.length > 0);
  for (let row of r.rows) {
    assert.equal(row.length, r.labels.length);
    assert.ok(Number.isFinite(row[1]), slug);
  }
  if (slug.endsWith("-sort"))
    for (let input of ["4, -2, 4, 0, 18", "1", "4,3,2,1", "0,1,2"]) {
      assert.deepEqual(
        run(slug, input)
          .frames.at(-1)
          .rows.map((x) => x[1]),
        input
          .split(",")
          .map(Number)
          .sort((a, b) => a - b),
      );
    }
}
assert.equal(run("dijkstra").frames.at(-1).rows[3][1], 4);
assert.equal(run("fibonacci").frames.at(-1).rows.at(-1)[1], 34);
assert.equal(run("punnett-square").stats["Dominant phenotype"], "75%");
assert.equal(run("ohms-law").stats.Current, "2 A");
assert.equal(run("orbital-motion").rows.at(-1)[1], 1);
assert.equal(run("molarity").rows.at(-1)[1], 0.25);
assert.equal(run("free-fall", 5, 10).rows.at(-1)[1], 0);
assert.ok(
  Math.abs(run("rc-circuit").rows[24][1] - 12 * (1 - Math.exp(-1))) < 1e-8,
);
assert.ok(Math.abs(run("moon-phases").rows[60][1] - 100) < 1e-8);
assert.ok(Math.abs(sample("x^2", 0, 1).stats["Signed area ≈"] - 1 / 3) < 1e-4);
assert.throws(() => sample("x=5", 0, 1));
assert.throws(() => sample("1/x", -1, 1));
console.log(
  "PASS",
  Object.keys(models).length,
  "default models plus analytical and algorithm fixtures",
);
assert.equal(
  run("electron-configuration", 18).rows.reduce((n, a) => n + a[1], 0),
  18,
);
assert.equal(run("dna-base-pairing", "ACGT").stats["GC content"], "50%");
assert.equal(run("matrix-transformation", 1, 2, 3, 4).stats.Determinant, "-2");
assert.equal(run("descriptive-statistics", "1,2,3").stats["Sample SD"], "1");
assert.equal(run("solar-system").rows[2][1], 1);
