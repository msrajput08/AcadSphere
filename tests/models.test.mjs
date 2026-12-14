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
const close = (actual, expected, tol = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) < tol,
    String(actual) + " != " + expected,
  );
const circuit = run("dc-circuit-builder", 12, "100+100,200");
assert.deepEqual(circuit.rows[0], [12, 120, 60, 60]);
for (const [volts, total, first, second] of circuit.rows) {
  close(total, first + second);
  close(total, 10 * volts);
}
for (const bad of ["", "1++2", "-50", "100, 0", "NaN", "10,10,10,10,10"])
  assert.throws(() => run("dc-circuit-builder", 5, bad));
assert.deepEqual(
  run("boolean-truth-table", "A ^ B").rows.map((r) => r[1]),
  [0, 1, 1, 0],
);
assert.deepEqual(
  run("boolean-truth-table", "A | B & C").rows.map((r) => r[1]),
  [0, 0, 0, 1, 1, 1, 1, 1],
);
assert.throws(() => run("boolean-truth-table", "A && B"));
assert.throws(() => run("boolean-truth-table", "A | (B"));
for (let i = 0; i < 4; i++) {
  const d = run("molecular-geometry", i, 30);
  const [a, b] = d.points;
  const dot = a.reduce((sum, x, j) => sum + x * b[j], 0);
  const measured =
    (Math.acos(dot / (Math.hypot(...a) * Math.hypot(...b))) * 180) / Math.PI;
  if (i !== 3) close(measured, d.rows[0][1], 0.01);
  else close(d.rows[0][1], 90);
}
close(run("hr-diagram").rows[0][1], 1);
close(run("hr-diagram", 11544, 2).rows[0][1], 64);
for (const [x, y] of run("complex-plane").rows) close(Math.hypot(x, y), 5);
close(run("complex-plane").rows.at(-1)[0], -4);
close(run("constant-acceleration").rows.at(-1)[1], 0);
close(run("function-transformations").rows[160][1], -3);
const reaction = run("chemical-equilibrium");
for (const [, a, b] of reaction.rows) close(a + b, 1);
close(reaction.rows.at(-1)[1], 0.25, 0.002);
assert.throws(() => run("chemical-equilibrium", 0, 0, 1, 1));
const gas = run("isothermal-expansion");
close(gas.rows.at(-1)[1] * 2, gas.rows[0][1]);
close(gas.rows.at(-1)[2], 300 * 8.314462618 * Math.log(2));
console.log(
  "PASS network currents, truth tables, molecular angles, stellar scaling, rotation, kinematics, transformations, equilibrium and gas work",
);

// Exercise the actual bounds declared by the controls, including mixed enums.
let boundaries = 0,
  invalid = 0;
for (const [slug, m] of Object.entries(models)) {
  const defaults = m.params.map((q) => q.val),
    cases = [defaults];
  m.params.forEach((q, i) => {
    if (typeof q.val === "string") return;
    for (const value of q.choices?.map((_, j) => j) ?? [q.min, q.max]) {
      const args = defaults.slice();
      args[i] = value;
      cases.push(args);
    }
  });
  for (const key of ["min", "max"])
    cases.push(m.params.map((p) => p[key] ?? p.val));
  for (const args of cases) {
    if (slug === "chemical-equilibrium" && args[0] === 0 && args[1] === 0) {
      assert.throws(() => m.run(...args), /nonzero initial concentration/);
      invalid++;
      continue;
    }
    const d = m.run(...args);
    for (const frame of d.frames ?? [d]) {
      assert.ok(frame.rows.length, slug);
      for (const row of frame.rows) {
        assert.equal(row.length, d.labels.length, slug);
        assert.ok(
          row.every(
            (x) => x != null && (typeof x !== "number" || Number.isFinite(x)),
          ),
          slug,
        );
      }
    }
    assert.ok(
      Object.values(d.stats ?? {}).every(
        (x) => !/NaN|Infinity|undefined/.test(String(x)),
      ),
      slug,
    );
    boundaries++;
  }
}
console.log(
  "PASS",
  boundaries,
  "finite control cases,",
  invalid,
  "expected rejections",
);
assert.equal(
  run("stellar-classification", 5772).stats["At selected temperature"],
  "G",
);
assert.equal(
  run("stellar-classification", 30000).stats["At selected temperature"],
  "O",
);
assert.equal(run("linear-equation", 0, 0).stats.Root, "All real numbers");
assert.equal(run("linear-equation", 0, 2).stats.Root, "No root");
assert.equal(run("coordinate-geometry").stats.Length, "5");
assert.deepEqual(run("polynomial-grapher").rows[50], [0, 1, -3]);
close(run("definite-integral", 2, 5, 50).rows.at(-1)[1], 2.5);
close(run("definite-integral", 2, 5, 50).rows.at(-1)[2], 6.5);
for (const [a, b] of run("light-reflection").rows) close(a, b);
for (const [i, s, c] of run("binary-adder").rows)
  assert.equal(s + 2 * c, [...i.toString(2)].filter((b) => b === "1").length);
assert.equal(run("cell-structure", 0).rows.length, 4);
assert.equal(run("cell-structure", 1).rows[5][2], "Chloroplast");
for (let i = 1; i < 4; i++)
  for (let j = 1; j < 4; j++)
    assert.equal(run("ionic-bond", i, j).rows.at(-1)[1], 0);
const last = (...params) =>
  run(...params)
    .frames.at(-1)
    .rows.map((row) => row[1]);
assert.deepEqual(last("array-insertion", "2,3,4,5", 7), [2, 3, 7, 4, 5]);
assert.deepEqual(last("binary-tree", "1,2,3,4,5,6,7"), [1, 2, 4, 5, 3, 6, 7]);
assert.deepEqual(last("recursive-sum", "1,2,3,-5"), [1]);
assert.throws(() => run("recursive-sum", "1,,2"));
console.log(
  "PASS new diagram, structure, arithmetic and conservation fixtures",
);
import { illustration } from "../web/diagrams.js";
for (const kind of [
  "binary-tree",
  "binary-search-tree",
  "binary-heap",
  "linked-list",
  "queue",
  "stack",
]) {
  for (const values of [
    "1",
    "-5,3,2,2",
    Array.from({ length: 24 }, (_, i) => i).join(","),
  ]) {
    const sim = run(kind, values);
    for (let i = 0; i < sim.frames.length; i++) {
      let svg = illustration(sim, i, true);
      assert.ok(!/NaN|undefined|Infinity/.test(svg));
      assert.match(svg, /aria-label="Step/);
    }
  }
}
for (const [t, x, y, v1, v2, f1, f2] of run("newtons-laws").rows) {
  close(f1 + f2, 0);
  close(2 * v1 + 4 * v2, 0);
  close(2 * x + 4 * y, 0);
  if (t >= 2) {
    close(v1, -4);
    close(v2, 2);
    close(f1, 0);
  }
}
for (const e of [0, 0.45, 0.85]) {
  const sim = run("binary-star-orbit", 1, 3, 4, e);
  close(sim.rows.at(-1)[0], 4);
  close(sim.rows[0][1], 4 * (1 - e));
  close(sim.rows[90][1], 4 * (1 + e));
  for (const [, r, x1, y1, x2, y2] of sim.rows) {
    close(x1 + 3 * x2, 0);
    close(y1 + 3 * y2, 0);
    close(Math.hypot(x1 - x2, y1 - y2), r);
  }
}
for (const [kind, dist, expected] of [
  [0, 20, 20],
  [1, 10, -5],
  [0, 5, -10],
  [0, 10, "Infinity"],
])
  assert.equal(
    run("spherical-mirror", kind, 10, dist).rows.at(-1)[2],
    expected,
  );
for (const key of ["binary-star-orbit", "newtons-laws", "spherical-mirror"]) {
  const d = run(key);
  for (const i of d.rows.keys())
    assert.doesNotMatch(illustration(d, i, true), /NaN|undefined|Infinity/);
}
console.log(
  "PASS Newton force pairs and coasting, binary orbital invariants, real and virtual mirrors",
);
