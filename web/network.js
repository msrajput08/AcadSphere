// Fixed terminals. The reduced conductance matrix is positive definite
// when every resistor belongs to the grounded connected component.
export function solveNetwork(volts, text) {
  if (
    typeof text !== "string" ||
    text.length > 350 ||
    !Number.isFinite(volts) ||
    volts < 1 ||
    volts > 24
  )
    throw Error("Use 1–24 V and at most 350 characters.");
  const edges = text.split(",").map((token) => {
    const m =
      /^\s*([0-9])\s*-\s*([0-9])\s*:\s*(\d{1,6}(?:\.\d{1,2})?)\s*$/.exec(token);
    if (!m || m[1] === m[2] || +m[3] < 1 || +m[3] > 100000)
      throw Error(
        "Use distinct nodes 0–9 and 1–100000 Ω, e.g. 1-2:100,2-0:200.",
      );
    return m.slice(1).map(Number);
  });
  if (edges.length > 16) throw Error("Use at most 16 resistors.");
  const reached = new Set([0]),
    nodes = [...new Set(edges.flatMap(([a, b]) => [a, b]))].sort();
  for (let n = 0; n < nodes.length; n++)
    for (const [a, b] of edges)
      if (reached.has(a) || reached.has(b)) {
        reached.add(a);
        reached.add(b);
      }
  if (!reached.has(1) || nodes.some((n) => !reached.has(n)))
    throw Error(
      "Connect every node to the circuit, including supply 1 and ground 0.",
    );
  const unknown = nodes.slice(2),
    size = unknown.length;
  // Solve a unit supply once. Every voltage and current scales linearly.
  const a = unknown.map(() => Array(size + 1).fill(0));
  for (const [p, q, r] of edges)
    for (const [u, v] of [
      [p, q],
      [q, p],
    ]) {
      const i = unknown.indexOf(u),
        j = unknown.indexOf(v);
      if (i < 0) continue;
      a[i][i] += 1 / r;
      if (v === 1) a[i][size] += 1 / r;
      if (j >= 0) a[i][j] -= 1 / r;
    }
  for (let i = 0; i < size; i++) {
    let pivot = i;
    for (let j = i + 1; j < size; j++)
      if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
    [a[i], a[pivot]] = [a[pivot], a[i]];
    const d = a[i][i];
    if (Math.abs(d) < 1e-13) throw Error("No unique voltage solution.");
    for (let j = i; j <= size; j++) a[i][j] /= d;
    for (let k = 0; k < size; k++)
      if (k !== i) {
        const factor = a[k][i];
        for (let j = i; j <= size; j++) a[k][j] -= factor * a[i][j];
      }
  }
  const potential = { 0: 0, 1: 1 };
  unknown.forEach((n, i) => (potential[n] = a[i][size]));
  const currents = edges.map(([u, v, r]) => (potential[u] - potential[v]) / r);
  const conductance = edges.reduce(
    (sum, [u, v], i) =>
      sum + ((u === 1 ? 1 : 0) - (v === 1 ? 1 : 0)) * currents[i],
    0,
  );
  const rows = Array.from({ length: 41 }, (_, i) => {
    const v = volts * (1 - i / 40);
    return [
      v,
      1000 * v * conductance,
      ...nodes.map((n) => potential[n] * v),
      ...currents.map((x) => x * 1000 * v),
    ];
  });
  const fmt = (x) => Number(x.toPrecision(5));
  return {
    visual: "nodal",
    edges,
    nodes,
    rows,
    labels: [
      "Supply (V)",
      "Total (mA)",
      ...nodes.map((n) => "V" + n + " (V)"),
      ...edges.map(
        ([u, v], i) => "R" + (i + 1) + " · " + u + "→" + v + " (mA)",
      ),
    ],
    stats: {
      Equivalent: fmt(1 / conductance) + " Ω",
      "At full supply": fmt(rows[0][1]) + " mA",
      Power: fmt(volts ** 2 * conductance) + " W",
    },
  };
}
