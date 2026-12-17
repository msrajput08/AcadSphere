import { solveNetwork } from "./network.js";
import { nbody } from "./nbody.js";
// Small, bounded models. All output rows are also available in text and CSV.
const setting = (name, val, min, max, step = 1) => ({
  name,
  val,
  min,
  max,
  step,
});
const fmt = (x) => Number(x.toPrecision(5)).toString();
const sweep = (fn, count = 101) =>
  Array.from({ length: count }, (_, i) => fn(i / (count - 1)));
const extra = {};
function add(slug, category, title, note, formula, params, run) {
  extra[slug] = { title, category, note, formula, params, run };
}
add(
  "constant-acceleration",
  "Physics",
  "Uniform and Accelerated Motion Simulator",
  "Compare position and velocity for constant acceleration on one axis. Set acceleration to zero for uniform motion or make it negative to explore reversal.",
  "x = x₀ + v₀t + at²/2, v = v₀ + at",
  [
    setting("Initial position (m)", 0, -30, 30),
    setting("Initial velocity (m/s)", 5, -30, 30),
    setting("Acceleration (m/s²)", -1, -10, 10, 0.1),
    setting("Duration (s)", 10, 1, 30),
  ],
  (x, v, a, t) => ({
    labels: ["Time (s)", "Position (m)", "Velocity (m/s)"],
    rows: sweep((z) => [
      z * t,
      x + v * z * t + (a * (z * t) ** 2) / 2,
      v + a * z * t,
    ]),
    stats: {
      Displacement: fmt(v * t + (a * t * t) / 2) + " m",
      "Final velocity": fmt(v + a * t) + " m/s",
      Reversal:
        a && -v / a > 0 && -v / a < t ? fmt(-v / a) + " s" : "None in interval",
    },
  }),
);
add(
  "chemical-equilibrium",
  "Chemistry",
  "Reversible Reaction Equilibrium Simulator",
  "Explore an ideal closed A ⇌ B system with two first-order steps. Compare equilibrium concentrations with equal forward and reverse rates.",
  "A(t) = Aeq + (A₀ − Aeq) exp[−(kf + kr)t], Aeq = (A₀ + B₀)kr/(kf + kr)",
  [
    setting("Initial A (mol/L)", 1, 0, 5, 0.1),
    setting("Initial B (mol/L)", 0, 0, 5, 0.1),
    setting("Forward k (s⁻¹)", 0.3, 0.01, 1, 0.01),
    setting("Reverse k (s⁻¹)", 0.1, 0.01, 1, 0.01),
  ],
  (a, b, k, r) => {
    if (!a && !b) throw Error("Enter a nonzero initial concentration.");
    const s = k + r,
      eq = ((a + b) * r) / s;
    return {
      labels: ["Time (s)", "A (mol/L)", "B (mol/L)", "Net A → B (mol/L/s)"],
      rows: sweep((z) => {
        const t = (z * 6) / s;
        const y = eq + (a - eq) * Math.exp(-s * t);
        return [t, y, a + b - y, k * y - r * (a + b - y)];
      }),
      stats: {
        "Equilibrium A": fmt(eq) + " M",
        "Equilibrium B": fmt(a + b - eq) + " M",
        "Ratio B/A": fmt(k / r),
      },
    };
  },
);
add(
  "complex-plane",
  "Mathematics",
  "Complex Number Visualization",
  "Plot a complex number on the Argand plane and rotate it about zero. Follow the real and imaginary coordinates while its modulus stays constant.",
  "z′ = z(cos θ + i sin θ)",
  [
    setting("Real part", 3, -10, 10, 0.1),
    setting("Imaginary part", 4, -10, 10, 0.1),
    setting("Rotation (°)", 90, -360, 360),
  ],
  (x, y, deg) => {
    const radius = Math.hypot(x, y),
      rows = sweep((z) => {
        let a = (z * deg * Math.PI) / 180;
        return [
          x * Math.cos(a) - y * Math.sin(a),
          x * Math.sin(a) + y * Math.cos(a),
          z * deg,
        ];
      });
    return {
      visual: "argand",
      labels: ["Real", "Imaginary", "Rotation (°)"],
      rows,
      stats: {
        Modulus: fmt(radius),
        "Final real": fmt(rows.at(-1)[0]),
        "Final imaginary": fmt(rows.at(-1)[1]),
      },
    };
  },
);
add(
  "function-transformations",
  "Mathematics",
  "Quadratic Function Transformations",
  "Translate, stretch or reflect a parabola. Compare the transformed curve with y = x² at the same x using the observation table.",
  "y = a(x − h)² + k",
  [
    setting("Scale a", 1, -5, 5, 0.1),
    setting("Horizontal shift h", 2, -4, 4, 0.1),
    setting("Vertical shift k", -3, -10, 10, 0.1),
  ],
  (a, h, k) => ({
    labels: ["x", "Transformed y", "Original x²"],
    rows: sweep((z) => {
      let x = 12 * z - 6;
      return [x, a * (x - h) ** 2 + k, x * x];
    }, 241),
    stats: {
      Vertex: a ? "(" + h + ", " + k + ")" : "Constant",
      Opening: a > 0 ? "Up" : a < 0 ? "Down" : "None",
      "y-intercept": fmt(a * h * h + k),
    },
  }),
);
add(
  "isothermal-expansion",
  "Physics",
  "Isothermal Ideal Gas Expansion",
  "Change the volume of an ideal gas at fixed temperature. Examine pressure and signed work done by the gas during a reversible expansion or compression.",
  "P = nRT/V, W = nRT ln(V/V₀). 1 kPa·L = 1 J.",
  [
    setting("Amount (mol)", 1, 0.1, 3, 0.1),
    setting("Temperature (K)", 300, 150, 600),
    setting("Initial volume (L)", 10, 1, 50),
    setting("Final volume (L)", 20, 1, 50),
  ],
  (n, t, v, w) => {
    const energy = n * t * 8.314462618;
    return {
      labels: ["Volume (L)", "Pressure (kPa)", "Work (J)"],
      rows: sweep((z) => {
        let x = v + z * (w - v);
        return [x, energy / x, energy * Math.log(x / v)];
      }),
      stats: {
        "Work by gas": fmt(energy * Math.log(w / v)) + " J",
        "Final pressure": fmt(energy / w) + " kPa",
        ΔU: "0 J",
      },
    };
  },
);
add(
  "hr-diagram",
  "Astronomy",
  "Hertzsprung–Russell Diagram Explorer",
  "Position an ideal star by temperature and luminosity. Compare a constant-radius track with the Sun. Hotter temperatures appear on the left.",
  "L/L☉ = (R/R☉)² (T/5772 K)⁴. Log axes show an ideal constant-radius track, not observed populations.",
  [
    setting("Temperature (K)", 5772, 2500, 40000),
    setting("Radius (solar)", 1, 0.01, 30, 0.01),
  ],
  (t, r) => {
    const lum = (k) => r * r * (k / 5772) ** 4;
    return {
      visual: "hr",
      labels: ["Temperature (K)", "Luminosity (solar)", "Radius (solar)"],
      rows: sweep((z) => {
        const k = t * (2500 / t) ** z;
        return [k, lum(k), r];
      }),
      stats: {
        "Start luminosity": fmt(lum(t)) + " L☉",
        Radius: r + " R☉",
        "Start temperature": t + " K",
      },
    };
  },
);
const cone = (angle, n) => {
  const radians = (angle * Math.PI) / 180,
    k =
      (Math.cos(radians) - Math.cos((2 * Math.PI) / n)) /
      (1 - Math.cos((2 * Math.PI) / n));
  return Array.from({ length: n }, (_, i) => [
    Math.sqrt(1 - k) * Math.cos((2 * Math.PI * i) / n),
    Math.sqrt(k),
    Math.sqrt(1 - k) * Math.sin((2 * Math.PI * i) / n),
  ]);
};
const geometries = [
  [
    "Linear",
    "AX₂",
    "CO₂",
    180,
    [
      [1, 0, 0],
      [-1, 0, 0],
    ],
  ],
  [
    "Trigonal planar",
    "AX₃",
    "BF₃",
    120,
    [
      [1, 0, 0],
      [-0.5, Math.sqrt(0.75), 0],
      [-0.5, -Math.sqrt(0.75), 0],
    ],
  ],
  [
    "Tetrahedral",
    "AX₄",
    "CH₄",
    109.47,
    [
      [1, 1, 1],
      [-1, -1, 1],
      [-1, 1, -1],
      [1, -1, -1],
    ],
  ],
  [
    "Octahedral",
    "AX₆",
    "SF₆",
    90,
    [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ],
  ],
  ["Bent", "AX₂E₂", "H₂O", 104.5, cone(104.5, 2), 2],
  ["Trigonal pyramidal", "AX₃E", "NH₃", 107, cone(107, 3), 1],
  [
    "Square planar",
    "AX₄E₂",
    "XeF₄",
    90,
    [
      [1, 0, 0],
      [0, 1, 0],
      [-1, 0, 0],
      [0, -1, 0],
    ],
    2,
  ],
  [
    "Trigonal bipyramidal",
    "AX₅",
    "PCl₅",
    90,
    [
      [0, 0, 1],
      [1, 0, 0],
      [-0.5, Math.sqrt(0.75), 0],
      [-0.5, -Math.sqrt(0.75), 0],
      [0, 0, -1],
    ],
    0,
  ],
];
add(
  "molecular-geometry",
  "Chemistry",
  "VSEPR Molecular Geometry Visualizer",
  "Rotate eight molecular shapes. Compare water, ammonia and methane to see how lone pairs change bond angles in a tetrahedral electron arrangement.",
  "Each multiple bond counts as one region. E counts central lone pairs. Equal lengths simplify the projection. Water and ammonia use approximate angles. Other examples use ideal angles. The reported angle is for a selected adjacent pair, with 120° between equatorial bonds in PCl₅.",
  [
    {
      name: "Geometry",
      val: 2,
      choices: geometries.map(
        ([name, code, example]) => name + " · " + code + " · " + example,
      ),
    },
    setting("Tilt (°)", 22, -60, 60),
  ],
  (choice, tilt) => {
    if (
      !Number.isInteger(choice) ||
      !geometries[choice] ||
      !Number.isFinite(tilt) ||
      Math.abs(tilt) > 60
    )
      throw Error("Choose a shape and a tilt from −60° to 60°.");
    const [name, code, example, angle, points, pairs = 0] = geometries[choice];
    return {
      visual: "molecule",
      points,
      tilt,
      labels: ["Rotation (°)", "Adjacent angle (°)", "Bonding regions"],
      rows: sweep((z) => [360 * z, angle, points.length], 73),
      stats: {
        Shape: name,
        Example: example,
        "Lone pairs": pairs,
        "Adjacent angle": angle + "°",
      },
    };
  },
);
function truthTable(text) {
  const expr = text.toUpperCase().replace(/\s+/g, "");
  if (!expr || expr.length > 60 || /[^ABC01&|^!()]/.test(expr))
    throw Error("Use A, B, C, 0, 1, !, &, ^, | and parentheses.");
  const vars = ["A", "B", "C"].filter((x) => expr.includes(x));
  const rows = [];
  for (let n = 0; n < 2 ** vars.length; n++) {
    const bits = vars.map((v, i) => (n >> (vars.length - i - 1)) & 1);
    let pos = 0;
    function atom() {
      const x = expr[pos++];
      if (x === "!") return 1 - atom();
      if (x === "(") {
        const val = parse(0);
        if (expr[pos++] !== ")") throw Error("Close the parenthesis.");
        return val;
      }
      if (x === "0" || x === "1") return +x;
      if (vars.includes(x)) return bits[vars.indexOf(x)];
      throw Error("Enter a variable or expression after the operator.");
    }
    function parse(level) {
      if (level === 3) return atom();
      let v = parse(level + 1),
        op = "|^&"[level];
      while (expr[pos] === op) {
        pos++;
        let w = parse(level + 1);
        v = op === "&" ? v & w : op === "^" ? v ^ w : v | w;
      }
      return v;
    }
    const v = parse(0);
    if (pos !== expr.length)
      throw Error("Check for a missing operator or extra parenthesis.");
    rows.push([bits.join("") || "–", v, ...bits]);
  }
  return {
    bars: true,
    labels: ["Input bits", "Output", ...vars],
    rows,
    stats: {
      Inputs: vars.join(", ") || "Constant",
      "High outputs": rows.filter((a) => a[1]).length,
      Combinations: rows.length,
    },
  };
}
add(
  "boolean-truth-table",
  "Electronics",
  "Boolean Expression Truth Table Generator",
  "Enter an expression in up to three inputs. Compare AND, XOR and OR, then step through every input combination and inspect the output.",
  "Use ! for NOT, & for AND, ^ for XOR and | for OR, in descending precedence. Try (A & B) | !C.",
  [{ name: "Expression in A, B and C", val: "(A & B) | !C" }],
  truthTable,
);
export { extra };

add(
  "dc-circuit-builder",
  "Electronics",
  "DC Resistor Circuit Builder",
  "Build series, parallel and bridge circuits. Compare node voltages and signed currents as you vary one ideal DC supply across fixed resistors.",
  "Use + for series and commas for parallel. Or enter up to 16 edges as node-node:ohms, e.g. 1-2:100,2-0:100,1-3:100,3-0:100,2-3:50. Node 1 is positive, 0 is ground. At each internal node Σ(Vᵢ−Vⱼ)/Rᵢⱼ = 0. Negative current flows against the listed direction. Crossings connect only at numbered nodes.",
  [
    setting("Supply (V)", 12, 1, 24, 0.5),
    { name: "Resistors (Ω) · e.g. 100+100, 200", val: "100+100, 200" },
  ],
  (volts, text) => {
    if (
      !Number.isFinite(volts) ||
      volts < 1 ||
      volts > 24 ||
      typeof text !== "string" ||
      text.length > 350
    )
      throw Error("Use 1–24 V and a resistance list.");
    if (text.includes(":")) return solveNetwork(volts, text);
    const branches = text
      .split(",")
      .map((x) => x.split("+").map((y) => y.trim()));
    if (
      branches.length > 4 ||
      branches.some(
        (row) =>
          row.length > 4 ||
          row.some(
            (x) => !/^\d{1,6}(\.\d{1,2})?$/.test(x) || +x < 1 || +x > 100000,
          ),
      )
    )
      throw Error(
        "Use up to four branches with 1–4 values each, from 1 to 100000 Ω.",
      );
    const totals = branches.map((row) =>
        row.reduce((s, x) => s + Number(x), 0),
      ),
      eq = 1 / totals.reduce((s, x) => s + 1 / x, 0);
    return {
      visual: "network",
      branches: branches.map((a) => a.map(Number)),
      labels: [
        "Supply (V)",
        "Total (mA)",
        ...totals.map((_, i) => "Branch " + (i + 1) + " (mA)"),
      ],
      rows: sweep((z) => {
        const v = (1 - z) * volts;
        return [v, (v * 1000) / eq, ...totals.map((x) => (v * 1000) / x)];
      }, 41),
      stats: {
        Equivalent: fmt(eq) + " Ω",
        "At full supply": fmt((1000 * volts) / eq) + " mA",
        "Total power": fmt(volts ** 2 / eq) + " W",
      },
    };
  },
);

add(
  "linear-equation",
  "Mathematics",
  "Linear Equation Grapher",
  "Change the slope and intercept and locate the root. A horizontal line has every x as a root if its intercept is zero, otherwise none.",
  "y = mx + b",
  [setting("Slope", 2, -10, 10, 0.5), setting("Intercept", 3, -10, 10, 0.5)],
  (m, b) => ({
    labels: ["x", "y"],
    rows: sweep((z) => [20 * z - 10, m * (20 * z - 10) + b]),
    stats: {
      Root: m ? fmt(-b / m) : b ? "No root" : "All real numbers",
      "y-intercept": b,
    },
  }),
);
add(
  "coordinate-geometry",
  "Mathematics",
  "Distance and Midpoint Calculator",
  "Follow a point from A to B along the straight segment. Compare the distance at the midpoint with the full Euclidean length.",
  "P(t) = A + t(B − A), 0 ≤ t ≤ 1",
  ["x₁", "y₁", "x₂", "y₂"].map((s, i) => setting(s, [0, 0, 3, 4][i], -20, 20)),
  (a, b, c, d) => ({
    labels: ["x", "y", "Fraction of path"],
    rows: sweep((t) => [a + t * (c - a), b + t * (d - b), t]),
    stats: {
      Length: fmt(Math.hypot(c - a, d - b)),
      Midpoint: "(" + (a + c) / 2 + ", " + (b + d) / 2 + ")",
      Slope: a === c ? "Undefined" : fmt((d - b) / (c - a)),
    },
  }),
);
add(
  "polynomial-grapher",
  "Mathematics",
  "Cubic Polynomial Grapher",
  "Adjust four coefficients and inspect y and its slope in the table. Setting a to zero reduces the degree. The fixed window shows x from −4 to 4.",
  "y = ax³ + bx² + cx + d",
  ["a", "b", "c", "d"].map((k, i) => setting(k, [1, 0, -3, 1][i], -6, 6, 0.5)),
  (a, b, c, d) => ({
    labels: ["x", "y", "dy/dx"],
    rows: sweep((t) => {
      let x = t * 8 - 4;
      return [x, ((a * x + b) * x + c) * x + d, 3 * a * x * x + 2 * b * x + c];
    }),
    stats: { "Slope at zero": c, "y-intercept": d },
  }),
);
add(
  "definite-integral",
  "Mathematics",
  "Area Under a Curve and Definite Integral",
  "Compare accumulated signed area to total geometric area for a line crossing zero. Smaller strips improve the geometric estimate. The signed trapezoidal integral of a straight line is exact.",
  "ΔA = (f(xᵢ) + f(xᵢ₊₁)) Δx / 2",
  [
    setting("Zero crossing", 2, 0, 5, 0.1),
    setting("Upper bound", 5, 1, 10),
    setting("Strips", 40, 4, 120),
  ],
  (root, b, n) => {
    let h = b / n,
      s = 0,
      abs = 0;
    const rows = [[0, 0, 0, -root]];
    for (let i = 1; i <= n; i++) {
      let y = i * h - root;
      s += (y - h / 2) * h;
      abs += ((Math.abs(y) + Math.abs(y - h)) * h) / 2;
      rows.push([i * h, s, abs, y]);
    }
    return {
      labels: ["x", "Signed area", "Absolute area ≈", "f(x)"],
      rows,
      stats: { Integral: fmt(s), "Geometric area ≈": fmt(abs) },
    };
  },
);
add(
  "light-reflection",
  "Physics",
  "Law of Reflection Ray Diagram",
  "Measure the angles of incidence and reflection from the normal to a flat mirror. The outgoing normal component reverses while the tangential component stays fixed. Rays represent directions, not intensity.",
  "θᵣ = θᵢ",
  [setting("Initial angle (°)", 40, 0, 89)],
  (a) => ({
    visual: "mirror",
    labels: ["Incident (°)", "Reflected (°)"],
    rows: sweep((t) => [(a + t * 90) % 90, (a + t * 90) % 90], 91),
    stats: { "Initial reflection": a + "°" },
  }),
);
add(
  "binary-adder",
  "Electronics",
  "Full Adder Truth Table Simulator",
  "Step through all eight input combinations of a one-bit full adder. A carry occurs when at least two inputs are high. Sum is the least significant bit.",
  "A + B + Cᵢₙ = S + 2Cₒᵤₜ",
  [setting("Starting input (binary value in decimal)", 3, 0, 7)],
  (k) => ({
    labels: ["Input", "Sum bit", "Carry out", "A", "B", "Carry in"],
    bars: true,
    rows: Array.from({ length: 8 }, (_, j) => {
      let i = (k + j) % 8,
        a = i >> 2,
        b = (i >> 1) & 1,
        c = i & 1,
        n = a + b + c;
      return [i, n % 2, n >> 1, a, b, c];
    }),
    stats: { "Input order": "A, B, carry in", Rows: 8 },
  }),
);
add(
  "stellar-classification",
  "Astronomy",
  "Stellar Spectral Class Calculator",
  "Estimate a main-sequence spectral class from temperature and compare the peak wavelength. Class boundaries are approximate. Actual classification uses absorption spectra and the blackbody calculation omits spectral lines.",
  "λ peak (nm) ≈ 2,897,772 / T (K)",
  [setting("Temperature (K)", 5772, 2500, 45000, 1)],
  (T) => {
    let group = (x) =>
      x >= 30000
        ? "O"
        : x >= 10000
          ? "B"
          : x >= 7500
            ? "A"
            : x >= 6000
              ? "F"
              : x >= 5200
                ? "G"
                : x >= 3700
                  ? "K"
                  : "M";
    return {
      labels: ["Temperature (K)", "Peak (nm)", "Approx. class"],
      rows: sweep((t) => {
        let k = 2500 + t * (T - 2500);
        return [k, 2897772 / k, group(k)];
      }),
      stats: {
        "At selected temperature": group(T),
        "Peak wavelength": fmt(2897772 / T) + " nm",
      },
    };
  },
);
add(
  "cell-structure",
  "Biology",
  "Plant and Animal Cell Diagram",
  "Explore a simplified eukaryotic cell. Select a photosynthetic leaf cell to see a cell wall, chloroplast and large central vacuole. Positions and sizes are schematic and organelle counts are illustrative.",
  "Each step highlights one structure and its main role.",
  [{ name: "Cell type", val: 0, choices: ["Animal cell", "Leaf cell"] }],
  (k) => {
    const items = [
      ["Nucleus", "Houses most cellular DNA"],
      ["Membrane", "Controls exchange with surroundings"],
      ["Mitochondrion", "Site of aerobic ATP production"],
      ["Cytoplasm", "Contains organelles and cytosol"],
    ];
    if (k)
      items.push(
        ["Cell wall", "Provides structural support"],
        ["Chloroplast", "Captures light for photosynthesis"],
        ["Central vacuole", "Stores water and maintains turgor"],
      );
    return {
      visual: "cell",
      plant: !!k,
      labels: ["Step", "Structures highlighted", "Structure", "Role"],
      rows: items.map(([part, role], i) => [i + 1, 1, part, role]),
      stats: {
        Model: k ? "Leaf cell" : "Animal cell",
        Structures: items.length,
      },
    };
  },
);
add(
  "ionic-bond",
  "Chemistry",
  "Ionic Bond and Charge Balance Visualizer",
  "Build a neutral formula unit from monatomic ion charges. The ratio reduces to the smallest integers. This bookkeeping model does not predict stability, structure or bond energy.",
  "n₊ z₊ + n₋ z₋ = 0",
  [
    setting("Cation charge", 2, 1, 3),
    setting("Anion charge magnitude", 1, 1, 3),
  ],
  (a, b) => {
    let gcd = (a, b) => (b ? gcd(b, a % b) : a),
      d = gcd(a, b),
      p = b / d,
      n = a / d;
    return {
      visual: "ions",
      a,
      b,
      labels: ["Ions added", "Net charge (e)", "Cations", "Anions"],
      rows: Array.from({ length: p + n + 1 }, (_, i) => [
        i,
        Math.min(i, p) * a - Math.max(0, i - p) * b,
        Math.min(i, p),
        Math.max(0, i - p),
      ]),
      stats: { "Cations : anions": p + " : " + n },
    };
  },
);

// One inertial frame and one force pair. The masses start at rest.
// A finite push followed by coasting separates impulse from velocity.
add(
  "newtons-laws",
  "Physics",
  "Newton’s Laws • Two-Cart Force Simulator",
  "Apply equal and opposite forces between two carts, then let them coast. Compare accelerations during the push and constant velocities after release. No drag or other horizontal forces.",
  "F₁ = −F₂, a = F/m, v = Ftₚ/m after a push lasting tₚ",
  [
    setting("Left cart (kg)", 2, 0.5, 10, 0.5),
    setting("Right cart (kg)", 4, 0.5, 10, 0.5),
    setting("Push magnitude (N)", 4, 0, 20, 0.5),
    setting("Push duration (s)", 2, 0.5, 5, 0.5),
  ],
  (m, n, F, duration) => {
    const rows = sweep((q) => {
      const time = 2 * q * duration,
        pushed = Math.min(time, duration),
        force = time < duration ? F : 0;
      const impulse = F * pushed,
        travel = impulse * (time - pushed / 2);
      return [
        time,
        -travel / m,
        travel / n,
        -impulse / m,
        impulse / n,
        -force,
        force,
      ];
    });
    return {
      rows,
      visual: "carts",
      m,
      n,
      labels: [
        "Time (s)",
        "Left Δx (m)",
        "Right Δx (m)",
        "Left v (m/s)",
        "Right v (m/s)",
        "Left F (N)",
        "Right F (N)",
      ],
      stats: {
        "Left a during push": fmt(-F / m) + " m/s²",
        "Right a during push": fmt(F / n) + " m/s²",
        "Total momentum": "0 kg·m/s",
      },
    };
  },
);

add(
  "binary-star-orbit",
  "Astronomy",
  "Binary Star Orbit Simulator",
  "Follow two ideal point masses around their shared centre of mass in equal time steps. Increase eccentricity to see the stars move fastest near closest approach. For a custom system select Many-body, then enter 2–8 rows as mass,x,y,vx,vy separated by semicolons (solar masses, AU, AU/year). The first four controls apply only to the analytic two-star mode. Many-body uses softened planar gravity; collisions and relativistic effects are omitted.",
  "P² = a³/(m₁ + m₂) in solar units. Solve E − e sin(E) = 2πt/P for the eccentric anomaly E. In Many-body mode, aᵢ = Σ Gmⱼ(rⱼ − rᵢ)/(‖rⱼ − rᵢ‖² + ε²)³⁄² using velocity Verlet, ε = 0.15 AU.",
  [
    setting("First star (solar masses)", 1, 0.1, 8, 0.1),
    setting("Second star (solar masses)", 0.5, 0.1, 8, 0.1),
    setting("Relative semi-major axis (AU)", 3, 0.5, 20, 0.5),
    setting("Eccentricity", 0.45, 0, 0.85, 0.05),
    { name: "Orbit model", val: 0, choices: ["Analytic binary", "Many-body"] },
    { name: "Many-body initial states (mass,x,y,vx,vy)", val: "1,-1,0,0,-2.2;1,1,0,0,2.2;0.05,0,3,-5,0" },
    setting("Many-body duration (yr)", 4, 0.5, 10, 0.5),
  ],
  (m, n, a, e, mode = 0, states, duration) => {
    if (mode === 1) return nbody(states, duration);
    const period = Math.sqrt(a ** 3 / (m + n));
    const rows = sweep((q) => {
      const M = q * 2 * Math.PI;
      let lo = 0,
        hi = 2 * Math.PI;
      for (let j = 0; j < 50; j++) {
        const E = (lo + hi) / 2;
        if (E - e * Math.sin(E) < M) lo = E;
        else hi = E;
      }
      const E = (lo + hi) / 2,
        x = (a * (Math.cos(E) - e)) / (m + n),
        y = (a * Math.sqrt(1 - e * e) * Math.sin(E)) / (m + n);
      return [
        q * period,
        a * (1 - e * Math.cos(E)),
        -n * x,
        -n * y,
        m * x,
        m * y,
      ];
    }, 181);
    return {
      rows,
      visual: "binary",
      labels: [
        "Time (yr)",
        "Separation (AU)",
        "x₁ (AU)",
        "y₁ (AU)",
        "x₂ (AU)",
        "y₂ (AU)",
      ],
      stats: {
        Period: fmt(period) + " yr",
        Periapsis: fmt(a * (1 - e)) + " AU",
        Apoapsis: fmt(a * (1 + e)) + " AU",
      },
    };
  },
);

add(
  "spherical-mirror",
  "Physics",
  "Concave and Convex Mirror Simulator",
  "Compare real and virtual images in a paraxial spherical mirror. Sweep the object distance towards the chosen value. A negative image distance lies behind the mirror. The focal plane has no finite image.",
  "dᵢ = f dₒ/(dₒ − f), magnification = −dᵢ/dₒ. Convex mirrors have negative focal length.",
  [
    { name: "Mirror", val: 0, choices: ["Concave", "Convex"] },
    setting("Focal length magnitude (cm)", 10, 2, 40),
    setting("Object distance (cm)", 30, 1, 100),
  ],
  (kind, F, dist) => {
    const f = kind ? -F : F;
    const rows = sweep((q) => {
      const x = dist * (2 - q);
      if (Math.abs(x - f) < 1e-9) return [x, f, "Infinity", "No finite image"];
      const image = (f * x) / (x - f);
      return [x, f, image, -image / x];
    });
    const [, , image, scale] = rows.at(-1);
    return {
      rows,
      visual: "spherical",
      labels: [
        "Object distance (cm)",
        "Focus (cm)",
        "Image distance (cm)",
        "Magnification",
      ],
      stats: {
        "Final image":
          typeof image === "string"
            ? "At infinity"
            : image < 0
              ? "Virtual, upright"
              : "Real, inverted",
        "Final magnification":
          typeof scale === "number" ? fmt(scale) : "Undefined",
      },
    };
  },
);

import { structure, bonding, choices as materials } from "./atoms.js";
add(
  "atomic-structure",
  "Chemistry",
  "Atomic Structure and Electron Shell Simulator",
  "Explore neutral atoms from hydrogen to oganesson. Step through subshell populations and compare electron counts across shells. Beyond 103, use estimates only.",
  "Subshell capacity is 2(2ℓ + 1). Count the occupied subshells in diagonal order, including ground-state exceptions. Rings show shell totals, not trajectories or a physical filling sequence. For Z above 103, diagonal filling omits relativistic corrections.",
  [setting("Atomic number", 29, 1, 118, 1)],
  structure,
);
add(
  "chemical-bonding",
  "Chemistry",
  "Covalent and Metallic Bonding Simulator",
  "Compare shared electron pairs in hydrogen, oxygen and nitrogen with pooled valence electrons in sodium, magnesium and aluminium. Change the sample size.",
  "A covalent bond of order b has 2b bonding electrons per molecule. In the metal model each core contributes its valence count to one common pool. A unit is a molecule or a metal atom. Core electrons, lone pairs, spin and energy bands are omitted.",
  [
    { name: "Material", val: 2, choices: materials },
    setting("Number of units", 4, 1, 6, 1),
  ],
  bonding,
);
