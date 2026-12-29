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
// Independent quadrature of the elliptic integral, plus energy and phase checks.
for (const [l, degrees, g] of [
  [0.3, 1, 25],
  [2, 8, 9.81],
  [1, 90, 9.81],
  [10, 150, 1],
]) {
  const { rows } = run("pendulum", l, degrees, g);
  let integral = 0;
  for (let i = 0; i < 4000; i++)
    integral +=
      1 /
      Math.sqrt(
        1 -
          (Math.sin((degrees * Math.PI) / 360) *
            Math.sin(((i + 0.5) * Math.PI) / 8000)) **
            2,
      );
  close(rows[120][0], (4 * Math.sqrt(l / g) * integral * Math.PI) / 8000, 1e-9);
  for (let j = 0; j <= 240; j += 30)
    close(rows[j][1], degrees * Math.cos((j * Math.PI) / 60), 0.00001);
  for (const row of rows) close(row[3], rows[0][3], 1e-6);
}
for (let z = 1; z <= 36; z++) {
  const r = run("electron-configuration", z).rows;
  assert.equal(
    r.reduce((n, item) => n + item[1], 0),
    z,
  );
  if ([24, 29].includes(z))
    assert.deepEqual(
      r.slice(5, 7).map((x) => x[1]),
      [1, z - 19],
    );
}
for (const [n, q] of [
  [1, 0],
  [1, 1],
  [10, 0.5],
  [100, 0.37],
  [100, 0.99],
]) {
  const { rows } = run("binomial-distribution", n, q);
  close(
    rows.reduce((t, [, p]) => t + p, 0),
    1,
  );
  close(
    rows.reduce((t, [x, p]) => t + x * p, 0),
    n * q,
  );
  close(
    rows.reduce((t, [x, p]) => t + (x - n * q) ** 2 * p, 0),
    n * q * (1 - q),
  );
}
for (const [f, u, k, v] of [
  [10, 20, 0, 20],
  [10, 10, 0, null],
  [10, 10, 1, -5],
  [10, 5, 0, -10],
  [50, 49.9, 0, -24950],
]) {
  const d = run("thin-lens-ray-diagram", f, u, k);
  if (v === null) assert.equal(d.lens.v, null);
  else close(d.lens.v, v, 1e-6);
  for (const i of [0, 60, 120])
    assert.doesNotMatch(illustration(d, i, true), /NaN|undefined|Infinity/);
}
for (const [m, r, h] of [
  [1, 6371, 6371],
  [20, 50000, 100000],
  [0.1, 1200, 1],
]) {
  const d = run("gravitational-field", m, r, h);
  for (const [x, a, b, v] of d.rows) {
    close((a * (r + x) * 1000) / -b, 1);
    close(v ** 2 / -b, 1);
  }
  if (m === 1) {
    close(d.rows[0][1], 9.82025, 1e-5);
    close(d.rows.at(-1)[1] / d.rows[0][1], 0.25);
  }
}
assert.throws(() => run("gravitational-field", 0, 1, 1));
assert.throws(() => run("thin-lens-ray-diagram", 1, 0, 1));
assert.throws(() => run("binomial-distribution", 1, 1.1));
assert.throws(() => run("electron-configuration", 37));
assert.throws(() => run("pendulum", 1, 180, 9.8));
for (const [expr, a, b, area] of [
  ["sin(x)", 0, Math.PI, 2],
  ["cos(x)", -Math.PI, Math.PI, 0],
  ["exp(x)", 0, 1, Math.E - 1],
  ["log(x)", 1, Math.E, 1],
]) {
  const result = sample(expr, a, b);
  close(result.stats["Signed area ≈"], area, 0.0001);
}
console.log(
  "PASS pendulum quadrature, shell totals, discrete moments, signed lens images, potential and plot integrals",
);

{
  const bridge = "1-2:100,2-0:100,1-3:100,3-0:100,2-3:50";
  const r = run("dc-circuit-builder", 12, bridge);
  close(r.rows[0][1], 120);
  close(r.rows[0].at(-1), 0);
  close(r.rows[0][4], 6);
  close(run("dc-circuit-builder", 12, "1-0:100,0-1:100").rows[0][1], 240);
  for (const input of [
    bridge,
    bridge.replace("3-0:100", "3-0:350"),
    "0-2:1,1-2:100000,2-9:23.5,9-1:10000",
    "1-3:33,3-4:65,4-0:9,4-1:1,3-0:3,3-4:11",
  ]) {
    const net = run("dc-circuit-builder", 12, input);
    for (const [source, current, ...rest] of net.rows) {
      const potentials = Object.fromEntries(
        net.nodes.map((n, j) => [n, rest[j]]),
      );
      const balances = Array(10).fill(0);
      let energy = 0;
      net.edges.forEach(([a, b, resistance], j) => {
        const ma = rest[net.nodes.length + j];
        close(ma, (1000 * (potentials[a] - potentials[b])) / resistance, 1e-8);
        balances[a] += ma;
        balances[b] -= ma;
        energy += (ma / 1000) ** 2 * resistance;
      });
      balances.forEach((ma, j) =>
        close(ma, j === 0 ? -current : j === 1 ? current : 0, 1e-8),
      );
      close(energy, (source * current) / 1000, 1e-9);
    }
  }
  for (const bad of [
    "1-2:2",
    "0-1:3,3-4:2",
    "1-1:34,1-0:2",
    "1-0:0",
    "1-0:1e6",
    "1-0:1,3-0:-4",
    Array(17).fill("1-0:3").join(","),
  ])
    assert.throws(() => run("dc-circuit-builder", 12, bad));
  for (const v of [0, 25, NaN, Infinity])
    assert.throws(() => run("dc-circuit-builder", v, bridge));
  for (const [j, angle, pairs] of [
    [4, 104.5, 2],
    [5, 107, 1],
    [6, 90, 2],
    [7, 90, 0],
  ]) {
    const d = run("molecular-geometry", j, -60),
      [x, y] = d.points;
    close(
      (Math.acos(x.reduce((s, a, k) => s + a * y[k], 0)) * 180) / Math.PI,
      angle,
    );
    assert.equal(d.stats["Lone pairs"], pairs);
  }
  assert.throws(() => run("molecular-geometry", 8, 30));
  assert.throws(() => run("molecular-geometry", 0, 61));
  for (let z = 1; z <= 118; z++) {
    const d = run("atomic-structure", z);
    assert.equal(
      d.shells.reduce((s, v) => s + v, 0),
      z,
    );
    for (const [label, n, max, total, remaining] of d.rows) {
      assert.ok(n > 0 && n <= max && Number.isInteger(n), label);
      assert.equal(total + remaining, z);
    }
    assert.equal(d.rows.at(-1)[4], 0);
  }
  for (const [z, expected] of [
    [24, [2, 8, 13, 1]],
    [29, [2, 8, 18, 1]],
    [46, [2, 8, 18, 18]],
    [58, [2, 8, 18, 19, 9, 2]],
    [79, [2, 8, 18, 32, 18, 1]],
    [92, [2, 8, 18, 32, 21, 9, 2]],
    [118, [2, 8, 18, 32, 32, 18, 8]],
  ])
    assert.deepEqual(run("atomic-structure", z).shells, expected);
  for (const bad of [0, -1, 4.5, 119, NaN])
    assert.throws(() => run("atomic-structure", bad));
  for (let j = 0; j < 6; j++) {
    const d = run("chemical-bonding", j, 6);
    for (const [n, atoms, pairs, pool, shown] of d.rows) {
      assert.equal(atoms, n * (j < 3 ? 2 : 1));
      assert.equal(shown, 2 * pairs + pool);
      assert.equal(shown, atoms * (1 + (j % 3)));
      assert.equal(j < 3 ? pool : pairs, 0);
    }
  }
  assert.throws(() => run("chemical-bonding", 7, 1));
  assert.throws(() => run("chemical-bonding", 0, 7));
  console.log(
    "PASS 164 Kirchhoff and power balances, 118 electron totals, 7 reference configurations, 36 bond inventories and 4 more calculated angles",
  );
}

// Independent identities at and between the reference points. Distinguish
// dimensional checks and conservation laws from the finite-value sweep.
{
  const rows = (key, ...args) => run(key, ...args).rows;
  const end = (key, ...args) => rows(key, ...args).at(-1)[1];
  const first = rows("projectile-motion").at(-1);
  close(first[0], (24 ** 2 * Math.sin((84 * Math.PI) / 180)) / 9.81);
  close(first[1], 0);
  close(end("newtons-second-law", 2, -4, 10, 10), 0);
  close(end("spring-mass", 1, Math.PI ** 2, 2), 2);
  for (const [, y] of rows("interference", 4, 1, 180)) close(y, 0);
  const standing = rows("standing-wave", 2, 2, 0);
  close(standing[30][1], 2);
  close(standing[60][1], 0);
  close(end("doppler", 300, 98), 420);
  const crit = rows("refraction", 2, 1).at(-1);
  close(crit[0], 30);
  close(crit[1], 90, 2e-6);
  close(end("thin-lens", 5, 30), 6);
  close(end("resistor-network", 12, 6, 12, 0), 2 / 3);
  close(end("resistor-network", 12, 6, 12, 1), 3);
  close(end("magnetic-field", 5), 1);
  assert.equal(end("logic-gates", 1), 1);
  close(end("ideal-gas", 300, 1), 124.71693927);
  close(end("ph", 10), 2);
  close(end("reaction-rate", 0.5, 0), 1 - Math.exp(-15));
  close(end("stoichiometry", 2, 5, 2), 5);
  close(end("quadratic", 1, 2, 0), 35);
  close(rows("normal-distribution")[60][1], 1 / Math.sqrt(2 * Math.PI));
  close(end("differential-equation", 0, 2), 2);
  assert.deepEqual(rows("vectors", 3, 4).at(-1), [3, 4]);
  close(rows("population-growth")[0][1], 10);
  close(end("stellar-luminosity", 2, 5772), 4);
  close(rows("sine-limit")[0][1], 1, 1e-7);
  close(end("derivative", 1, 2), 6);
  close(end("cell-surface-area", 10), 0.3);
  assert.deepEqual(rows("algorithm-complexity").at(-1), [16, 256, 64, 65536]);
  const H = (x, y) =>
    0.01 * x - 0.5 * Math.log(x) + 0.03 * y - 0.6 * Math.log(y);
  for (const [x0, y0] of [
    [50, 20],
    [80, 2],
    [10, 30],
    [40, 8],
  ]) {
    for (const [x, y] of rows("ecosystem", x0, y0)) {
      assert.ok(x > 0 && y > 0);
      close(H(x, y), H(x0, y0), 0.000003);
      if (x0 === 50) {
        close(x, 50);
        close(y, 20);
      }
    }
  }
  for (const [name, position] of [
    ["linear-search", 0],
    ["binary-search", 2],
  ]) {
    assert.equal(
      run(name, "7,2,3", 7).frames.at(-1).label,
      "Found at index " + position,
    );
    assert.equal(run(name, "7,2,3", -1).frames.at(-1).label, "Not found");
  }
  assert.equal(run("hash-table", "1,8,-6").frames.at(-1).rows[1][1], 3);
  const graph = "0 1 8, 0 2 1, 2 3 1, 3 1 1, 4 0 1";
  for (const [name, result] of [
    ["bfs", [0, 1, 1, 2, -1]],
    ["dfs", [0, 3, 1, 2, -1]],
    ["dijkstra", [0, 3, 1, 2, -1]],
  ]) {
    assert.deepEqual(
      run(name, graph)
        .frames.at(-1)
        .rows.map((r) => r[1]),
      result,
    );
    assert.throws(() => run(name, "0 1 0"));
  }
  for (const row of rows("kinetic-energy", 10, 0))
    assert.ok(row.every((v) => v === 0));
  close(end("kinetic-energy", 2, 8) / end("kinetic-energy", 2, 4), 4);
  assert.throws(() => run("kinetic-energy", 0, 1));
  let collisions = 0;
  for (const m of [0.1, 2, 20])
    for (const n of [0.1, 2, 20])
      for (const u of [0, 8, 40])
        for (const w of [0, 2, 40])
          for (const e of [0, 0.5, 1]) {
            const trace = rows("collisions", m, n, u, w, e),
              incoming = m * u - n * w;
            const [, , , a, b] = trace.at(-1);
            close(b - a, e * (u + w));
            close(trace[60][1], 0);
            close(trace[60][2], 0);
            for (const [t, x, y, v1, v2, P, K] of trace) {
              close(P, incoming);
              close(m * v1 + n * v2, incoming);
              close(m * x + n * y, incoming * (t - 1));
              const expected =
                (m * u * u + n * w * w) / 2 -
                (t < 1
                  ? 0
                  : ((((1 - e * e) * m * n) / (m + n)) * (u + w) ** 2) / 2);
              close(K, expected);
            }
            collisions++;
          }
  assert.throws(() => run("collisions", 1, 1, 3, 2, 1.1));
  assert.throws(() => run("collisions", 1, 1, 3, NaN));
  let crosses = 0;
  for (const x of [0, 1, 2])
    for (const y of [0, 1, 2])
      for (const u of [0, 1, 2])
        for (const v of [0, 1, 2]) {
          const cross = run("punnett-square", x, y, 1, u, v);
          const a = (1 - x / 2) * (1 - y / 2),
            b = (1 - u / 2) * (1 - v / 2);
          assert.equal(cross.rows.length, 16);
          assert.equal(
            cross.rows.reduce((s, r) => s + r.at(-1), 0),
            100,
          );
          assert.deepEqual(
            Object.values(cross.stats).map(parseFloat),
            [(1 - a) * (1 - b), (1 - a) * b, a * (1 - b), a * b].map(
              (x) => 100 * x,
            ),
          );
          crosses++;
        }
  assert.throws(() => run("punnett-square", 1, 0.5));
  console.log(
    "PASS",
    collisions,
    "collision traces and",
    crosses,
    "independent two-trait grids, resting energy, phase invariant, optics, algorithm and analytical controls",
  );
}

 // Independent softened circular solution and multi-body conservation checks.
{
  const omega = Math.sqrt(4 * Math.PI ** 2 * 2 / (4 + 0.15 ** 2) ** 1.5);
  const period = 2 * Math.PI / omega;
  const simulate = (states, time) =>
    run("binary-star-orbit", 1, 1, 2, 0, 1, states, time);
  const circular = simulate(`1,-1,0,0,${-omega};1,1,0,0,${omega}`, period);
  const last = circular.rows.at(-1);
  close(last[1], -1, 1e-4);
  close(last[2], 0, 1e-4);
  for (const row of circular.rows) {
    close(row[1]+row[3], 0, 1e-10);
    close(row[2]+row[4], 0, 1e-10);
    close(Math.hypot(row[1]-row[3],row[2]-row[4]),2,1e-4);
  }
  const states = models["binary-star-orbit"].params[5].val;
  const system = simulate(states, 4);
  const [energy, angular, px, py] = system.rows[0].slice(-4);
  for (const row of system.rows) {
    assert.ok(row.every(Number.isFinite));
    assert.equal(row.length, system.labels.length);
    close(row.at(-3), angular, 1e-9);
    close(row.at(-2), px, 1e-9);
    close(row.at(-1), py, 1e-9);
    assert.ok(Math.abs(row.at(-4)-energy) < 0.01);
  }
  for (const i of [0,90,180]) {
    const svg = illustration(system, i, true);
    assert.match(svg, /Body 3/);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
  const eight = simulate(Array.from({length:8}, (_,i)=>`0.1,${i},0,0,0`).join(";"),0.5);
  assert.equal(eight.bodies.length,8);
  assert.ok(eight.rows.every(row=>row.every(Number.isFinite)));
  const coincident = simulate("1,0,0,0,0;1,0,0,0,0",0.5);
  assert.equal(coincident.rows.at(-1)[1],0);
  for (const bad of ["", "1,0,0,0,0", "1,,0,0,0;1,2,0,0,0",
    "0,0,0,0,0;1,2,0,0,0", "1,0,0,0,0;1,2,0,0,NaN",
    "1,0,0,0,0;1,21,0,0,0", "1,0,0,0,0;1,2,0,31,0"])
    assert.throws(()=>simulate(bad,1));
  assert.throws(()=>simulate(states,11));
  console.log("PASS many-body circular solution, conservation, eight-body and input bounds");
}

{
  const { position, matchElements } = await import("../web/element-grid.js");
  const elements = JSON.parse((await import("node:fs")).readFileSync("web/elements.json", "utf8"));
  const grid = elements.map(([n])=>position(n));
  assert.equal(new Set(grid.map(({row,column})=>row+"/"+column)).size,118);
  assert.deepEqual(Array.from({length:7},(_,i)=>grid.filter(x=>x.period===i+1).length),[2,8,8,18,18,32,32]);
  for(const [n,group,period] of [[1,1,1],[2,18,1],[8,16,2],[26,8,4],[57,undefined,6],[72,4,6],[103,undefined,7],[118,18,7]]) {
    assert.deepEqual([position(n).group,position(n).period],[group,period]);
  }
  for(const invalid of [null,-1,0,1.5,119]) assert.throws(()=>position(invalid));
  for(const [query,n] of [["118",118],[" 8 ",8],["O",8],["iron",26],["Na",11],["zzx",undefined]])
    assert.equal(matchElements(elements,query)[0]?.[0],n);
  console.log("PASS all 118 periodic positions, period counts, selected groups and exact symbol matches");
}

{
  const lessons = Object.keys(models).filter((name) => run(name).complexity);
  assert.equal(lessons.length, 20);
  for (const slug of lessons) {
    const trace = run(slug);
    assert.match(trace.complexity.summary, /Time O\(.+Space O\(.+Worst case/);
    for (const [metric, last] of Object.entries(trace.frames.at(-1).metrics)) {
      assert.equal(last, trace.stats[metric]);
      assert.ok(trace.frames.every((frame,i) =>
        frame.metrics[metric] >= (trace.frames[i-1]?.metrics[metric] ?? 0)));
    }
  }
  for (let n = 1; n <= 24; n++) {
    const a = Array.from({length:n}, (_,i)=>i);
    const pairs = n*(n-1)/2;
    for (const slug of ["bubble-sort","selection-sort","quick-sort"]) {
      assert.equal(run(slug,a.join(",")).stats.Comparisons,pairs);
    }
    assert.equal(run("insertion-sort",a.join(",")).stats.Comparisons,n-1);
    assert.equal(run("binary-search",a.join(","),-1).stats.Probes <= Math.ceil(Math.log2(n+1)),true);
    const reverse = a.reverse().join(",");
    assert.equal(run("insertion-sort",reverse).stats.Writes,2*pairs);
    assert.equal(run("bubble-sort",reverse).stats.Writes,2*pairs);
    assert.equal(run("selection-sort",reverse).stats.Writes,2*Math.floor(n/2));
  }
  assert.equal(run("merge-sort","4,3,2,1").stats.Comparisons,4);
  assert.equal(run("merge-sort","4,3,2,1").stats.Writes,8);
  // Compare minimum-cost paths against independent repeated relaxation.
  let seed = 143;
  const next = (n) => (seed = (seed*48271)%2147483647)%n;
  for (let trial = 0; trial < 100; trial++) {
    const edges = Array.from({length:40},()=>[next(12),next(12),1+next(12)]);
    const n = 1+Math.max(...edges.flatMap(([u,v])=>[u,v]));
    for (const slug of ["bfs","dijkstra"]) {
      const dist = Array(n).fill(Infinity);
      dist[0] = 0;
      for(let pass=1; pass<n; pass++)
        for(const [u,v,w] of edges) dist[v] = Math.min(dist[v], dist[u]+(slug==="bfs"?1:w));
      const trace = run(slug,edges.map(row=>row.join(" ")).join(","));
      assert.deepEqual(trace.frames.at(-1).rows.map(r=>r[1]),dist.map(x=>isFinite(x)?x:-1));
      assert.equal(trace.stats["Edges checked"],edges.filter(([u])=>isFinite(dist[u])).length);
    }
  }
  console.log("PASS 20 complexity guides, exact operation counts and 200 independent path comparisons");
}
