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
];
add(
  "molecular-geometry",
  "Chemistry",
  "VSEPR Molecular Geometry Visualizer",
  "Rotate four ideal bond arrangements without lone pairs on the central atom. Compare a projected angle with the true angle between adjacent bonds.",
  "Count bonding regions around the central atom. Multiple bonds count as one region. All displayed bonds have the same model length.",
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
    const [name, code, example, angle, points] = geometries[choice];
    return {
      visual: "molecule",
      points,
      tilt,
      labels: ["Rotation (°)", "Adjacent angle (°)", "Bonding regions"],
      rows: sweep((z) => [360 * z, angle, points.length], 73),
      stats: { Shape: name, Example: example, "Adjacent angle": angle + "°" },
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
  "Connect up to four parallel branches with up to four resistors in series per branch. Step the ideal DC supply and compare branch currents and total power.",
  "Enter resistance in ohms, using + for series and commas for parallel branches. Rₑq = 1/Σ(1/Rbranch), Ibranch = V/Rbranch.",
  [
    setting("Supply (V)", 12, 1, 24, 0.5),
    { name: "Resistors (Ω) · e.g. 100+100, 200", val: "100+100, 200" },
  ],
  (volts, text) => {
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
