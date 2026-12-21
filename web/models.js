import { extra } from "./extensions.js";
import { projectile, ohmsLaw } from "../public/core.mjs";
import { algorithms } from "./algorithms.js";
export const models = {};
const { PI: pi, sin, cos, sqrt, exp, log, asin, abs, pow } = Math;
export const fmt = (x) =>
  typeof x === "number" ? Number(x.toPrecision(5)).toString() : x;
const p = (name, val, min, max, step = 0.1) => ({ name, val, min, max, step });
const g = p("Gravity (m/s²)", 9.81, 1, 25, 0.01),
  t = p("Duration (s)", 10, 1, 40),
  m = p("Mass (kg)", 2, 0.1, 20),
  v = p("Speed (m/s)", 8, 0, 40),
  f = p("Frequency (Hz)", 1, 0.1, 4),
  a = p("Amplitude (m)", 2, 0.1, 6);
function add(slug, title, params, formula, note, run) {
  models[slug] = { title, category, params, formula, note, run };
}
const points = (lo, hi, fn, n = 121) =>
  Array.from({ length: n }, (_, i) => {
    const x = lo + ((hi - lo) * i) / (n - 1);
    return [x, fn(x)];
  });
let category = "Physics";
add(
  "projectile-motion",
  "Projectile Motion Simulator",
  [
    p("Launch speed (m/s)", 24, 1, 60, 0.5),
    p("Launch angle (°)", 42, 1, 89, 1),
    g,
  ],
  "y = x tan θ − gx² / (2v² cos² θ)",
  "Find the angle that maximizes horizontal range. Launch and landing are level. Air resistance and spin are ignored.",
  (s, b, g) => {
    const r = projectile(s, b, g, 121);
    return {
      rows: r.points.map((q) => [q.x, q.y, q.t]),
      labels: ["Distance (m)", "Height (m)", "Time (s)"],
      stats: {
        Range: fmt(r.range) + " m",
        "Max height": fmt(r.height) + " m",
        "Flight time": fmt(r.duration) + " s",
      },
    };
  },
);
function curve(
  id,
  title,
  params,
  formula,
  note,
  y,
  end,
  fn,
  stats = () => ({}),
  x = "Time (s)",
  start = 0,
) {
  add(id, title, params, formula, note, (...u) => {
    let rows = points(start, end(...u), (x) => fn(x, ...u));
    if (rows.some((r) => !r.every(Number.isFinite)))
      throw Error("Outside the model domain. Adjust the parameters.");
    return {
      rows,
      labels: [x, y],
      stats: { ...stats(...u), "Final value": fmt(rows.at(-1)[1]) },
    };
  });
}
curve(
  "free-fall",
  "Free Fall Simulator",
  [p("Drop height (m)", 50, 1, 200), g],
  "y = h − gt²/2",
  "Drop an object from rest in a vacuum. The trace stops at ground level.",
  "Height (m)",
  (h, g) => sqrt((2 * h) / g),
  (x, h, g) => h - (g * x * x) / 2,
  (h, g) => ({ "Impact speed": fmt(sqrt(2 * g * h)) + " m/s" }),
);
curve(
  "newtons-second-law",
  "Force & Acceleration Simulator",
  [m, p("Net force (N)", 6, -25, 25), v, t],
  "s = vt + Ft²/(2m)",
  "Compare constant force with zero force for uniform motion along one line.",
  "Position (m)",
  (...u) => u[3],
  (x, m, F, v) => v * x + (F * x * x) / (2 * m),
  (m, F) => ({ Acceleration: fmt(F / m) + " m/s²" }),
);
add(
  "pendulum",
  "Simple Pendulum Simulator",
  [p("Length (m)", 2, 0.3, 10), p("Initial angle (°)", 8, 1, 150, 1), g],
  "θ″ = −(g/L) sin θ, T = 2π√(L/g) / AGM(1, cos(θ₀/2))",
  "An ideal rigid rod swings from rest without damping. Compare the full period with the small-angle estimate as the release angle increases. The arithmetic–geometric mean gives the period. Each point integrates the nonlinear equation and reports mechanical energy per unit mass.",
  (length, degree, gravity) => {
    if (!(
      length >= 0.3 &&
      length <= 10 &&
      degree >= 1 &&
      degree <= 150 &&
      gravity >= 1 &&
      gravity <= 25
    ))
      throw Error("Check length, angle and gravity.");
    let theta = (degree * pi) / 180,
      velocity = 0,
      a = 1,
      b = cos(theta / 2);
    for (let i = 0; i < 10; i++) [a, b] = [(a + b) / 2, sqrt(a * b)];
    const small = 2 * pi * sqrt(length / gravity),
      period = small / a,
      dt = period / 1920;
    const accel = (x) => (-gravity * sin(x)) / length;
    const rows = [];
    for (let i = 0; i <= 240; i++) {
      rows.push([
        (period * i) / 120,
        (theta * 180) / pi,
        velocity,
        gravity * length * (1 - cos(theta)) + 0.5 * (velocity * length) ** 2,
      ]);
      for (let j = 0; j < 16; j++) {
        const k1 = accel(theta),
          v2 = velocity + (dt * k1) / 2,
          k2 = accel(theta + (dt * velocity) / 2),
          v3 = velocity + (dt * k2) / 2,
          k3 = accel(theta + (dt * v2) / 2),
          v4 = velocity + dt * k3,
          k4 = accel(theta + dt * v3);
        theta += (dt * (velocity + 2 * v2 + 2 * v3 + v4)) / 6;
        velocity += (dt * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
      }
    }
    return {
      rows,
      labels: [
        "Time (s)",
        "Angle (°)",
        "Angular velocity (rad/s)",
        "Specific energy (J/kg)",
      ],
      stats: {
        Period: fmt(period) + " s",
        "Small-angle estimate": fmt(small) + " s",
        "Period increase": fmt(100 * (period / small - 1)) + "%",
      },
    };
  },
);
curve(
  "spring-mass",
  "Spring Mass & Simple Harmonic Motion",
  [m, p("Stiffness (N/m)", 12, 1, 30), a],
  "x = A cos(t√(k/m))",
  "Release an ideal linear spring from rest. Increasing mass lengthens the period.",
  "Displacement (m)",
  () => 6,
  (x, m, k, A) => A * cos(x * sqrt(k / m)),
  (m, k) => ({ Period: fmt(2 * pi * sqrt(m / k)) + " s" }),
);
curve(
  "interference",
  "Wave Interference Simulator",
  [a, f, p("Phase offset (°)", 45, 0, 360, 1)],
  "y = A sin(ωt) + A sin(ωt + φ)",
  "Compare equal frequency waves at one point. At 180 degrees the two waves cancel.",
  "Displacement (m)",
  () => 3,
  (x, A, f, b) =>
    2 * A * cos((b * pi) / 360) * sin(2 * pi * f * x + (b * pi) / 360),
);
curve(
  "standing-wave",
  "Standing Wave Simulator",
  [a, p("Harmonic", 2, 1, 8, 1), p("Phase (°)", 0, 0, 360, 1)],
  "y = A sin(nπx/L) cos φ",
  "Locate stationary nodes on a string with two fixed ends. Distance is normalized.",
  "Displacement (m)",
  () => 1,
  (x, A, n, b) => A * sin(n * pi * x) * cos((b * pi) / 180),
  undefined,
  "x/L",
);
curve(
  "doppler",
  "Doppler Effect Calculator",
  [
    p("Frequency (Hz)", 440, 100, 1000, 1),
    p("Approach speed (m/s)", 50, 1, 300, 1),
  ],
  "f′ = f c/(c − v)",
  "A stationary listener hears a source approaching along a straight line in air at 343 m/s.",
  "Observed (Hz)",
  (_, v) => v,
  (x, f) => (343 * f) / (343 - x),
  undefined,
  "Speed (m/s)",
);
curve(
  "refraction",
  "Refraction & Reflection Angles",
  [p("Incident index", 1, 1, 2.5, 0.01), p("Second index", 1.5, 1, 2.5, 0.01)],
  "n₁ sin i = n₂ sin r, reflection angle = i",
  "Angles are from the normal. The curve ends at grazing incidence or the critical angle.",
  "Refracted (°)",
  (n, k) => (asin(Math.min(1, k / n)) * 180) / pi,
  (x, n, k) => (asin(Math.min(1, (n * sin((x * pi) / 180)) / k)) * 180) / pi,
  undefined,
  "Incident (°)",
);
curve(
  "thin-lens",
  "Thin Lens & Concave Mirror Calculator",
  [p("Focal length (cm)", 5, 1, 9), p("Object distance (cm)", 30, 11, 100)],
  "1/f = 1/u + 1/v",
  "Real images only, paraxial rays with a converging lens or spherical mirror.",
  "Image (cm)",
  (_, u) => u,
  (x, f) => (x * f) / (x - f),
  undefined,
  "Object (cm)",
  10,
);
add(
  "kinetic-energy",
  "Kinetic Energy & Momentum",
  [m, v],
  "K = mv²/2, p = mv",
  "Double the speed to compare quadratic energy and linear momentum for a classical particle. At rest both are zero.",
  (mass, speed) => {
    if (
      !Number.isFinite(mass) ||
      !Number.isFinite(speed) ||
      mass < 0.1 ||
      mass > 20 ||
      speed < 0 ||
      speed > 40
    )
      throw Error("Check mass and speed.");
    const rows = points(0, speed, (x) => (mass * x * x) / 2).map(([x, k]) => [
      x,
      k,
      mass * x,
    ]);
    return {
      rows,
      labels: ["Speed (m/s)", "Energy (J)", "Momentum (kg m/s)"],
      stats: {
        Momentum: fmt(mass * speed) + " kg m/s",
        "Final value": fmt(rows.at(-1)[1]),
      },
    };
  },
);
add(
  "collisions",
  "Elastic Collision Simulator",
  [
    m,
    p("Target mass (kg)", 1, 0.1, 20),
    v,
    p("Target approach speed (m/s)", 0, 0, 40),
    p("Restitution e", 1, 0, 1, 0.05),
  ],
  "m₁u₁ + m₂u₂ = m₁v₁ + m₂v₂, v₂ − v₁ = e(u₁ − u₂)",
  "Two bodies approach along a line and meet at 1 s. Positive points right. Set e to 1 for elastic contact or 0 for a joined pair. No external impulse. Lost kinetic energy becomes other forms of energy.",
  (m, n, u, left = 0, e = 1) => {
    if (
      ![m, n, u, left, e].every(Number.isFinite) ||
      m < 0.1 ||
      m > 20 ||
      n < 0.1 ||
      n > 20 ||
      u < 0 ||
      u > 40 ||
      left < 0 ||
      left > 40 ||
      e < 0 ||
      e > 1
    )
      throw Error("Check masses, speeds and restitution.");
    const momentum = m * u - n * left,
      opening = e * (u + left),
      a = (momentum - n * opening) / (m + n),
      b = (momentum + m * opening) / (m + n),
      energy = (x, y) => (m * x * x + n * y * y) / 2,
      loss = 0.5 * ((m * n) / (m + n)) * (1 - e * e) * (u + left) ** 2;
    const rows = Array.from({ length: 121 }, (_, i) => {
      const t = i / 60,
        x = t < 1 ? u : a,
        y = t < 1 ? -left : b;
      return [t, x * (t - 1), y * (t - 1), x, y, m * x + n * y, energy(x, y)];
    });
    return {
      visual: "collision",
      rows,
      labels: [
        "Time (s)",
        "First position (m)",
        "Target position (m)",
        "First velocity (m/s)",
        "Target velocity (m/s)",
        "Momentum (kg m/s)",
        "Kinetic energy (J)",
      ],
      stats: {
        "First after": fmt(a) + " m/s",
        "Target after": fmt(b) + " m/s",
        "Total momentum": fmt(momentum) + " kg m/s",
        "Kinetic energy lost": fmt(loss) + " J",
      },
      spread: Math.max(1, u, left, Math.abs(a), Math.abs(b)),
    };
  },
);
category = "Electronics";
const V = p("Supply (V)", 12, 1, 50),
  R = p("Resistance (Ω)", 6, 1, 120, 1),
  R2 = p("Second resistor (Ω)", 12, 1, 120, 1);
curve(
  "ohms-law",
  "Ohm’s Law Calculator",
  [V, R],
  "I = V/R, P = VI",
  "Explore a single ideal resistor at constant temperature. Doubling resistance halves the current.",
  "Current (A)",
  (V) => V,
  (x, V, R) => x / R,
  (V, R) => ({
    Power: fmt(ohmsLaw(V, R).power) + " W",
    Current: fmt(V / R) + " A",
  }),
  "Voltage (V)",
);
curve(
  "resistor-network",
  "Series & Parallel Circuit Builder",
  [V, R, R2, p("Parallel (0 = series)", 1, 0, 1, 1)],
  "Series R = R₁ + R₂, parallel R = R₁R₂/(R₁ + R₂)",
  "Toggle a two-resistor DC network. Both branches share voltage in parallel.",
  "Total current (A)",
  (V) => V,
  (x, V, R, S, b) => x / (b ? (R * S) / (R + S) : R + S),
  (V, R, S, b) => ({ Equivalent: fmt(b ? (R * S) / (R + S) : R + S) + " Ω" }),
  "Supply (V)",
);
curve(
  "rc-circuit",
  "RC Circuit Simulator",
  [V, R, p("Capacitance (mF)", 20, 1, 80)],
  "V꜀ = V(1 − exp(−t/RC))",
  "Charge an initially empty ideal capacitor. After one time constant voltage reaches about 63% of supply.",
  "Voltage (V)",
  (_, R, C) => (5 * R * C) / 1000,
  (x, V, R, C) => V * (1 - exp((-1000 * x) / R / C)),
  (_, R, C) => ({ "Time constant": fmt(R * C) + " ms" }),
);
curve(
  "magnetic-field",
  "Magnetic Field Around a Wire",
  [p("Current (A)", 5, 0, 20)],
  "B = μ₀ I/(2πr)",
  "Estimate field magnitude around an infinitely long straight wire in vacuum.",
  "Field (µT)",
  () => 1,
  (r, i) => (0.2 * i) / r,
  undefined,
  "Radius (m)",
  0.01,
);
add(
  "logic-gates",
  "Logic Gates & Truth Tables",
  [p("Gate number", 1, 1, 6, 1)],
  "1 AND · 2 OR · 3 XOR · 4 NAND · 5 NOR · 6 XNOR",
  "Compare the four binary input pairs. No timing or electrical behavior.",
  (n) => ({
    bars: true,
    labels: ["Input pair", "Output"],
    rows: [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ].map(([a, b]) => [
      "" + a + b,
      [a & b, a | b, a ^ b, 1 - (a & b), 1 - (a | b), 1 - (a ^ b)][n - 1],
    ]),
  }),
);
category = "Chemistry";
curve(
  "ideal-gas",
  "Ideal Gas Law Simulator",
  [p("Temperature (K)", 300, 100, 900, 1), p("Amount (mol)", 1, 0.1, 10)],
  "P = nRT/V",
  "Compare pressure at fixed temperature with volume in liters. No molecular interactions.",
  "Pressure (kPa)",
  () => 20,
  (x, T, n) => (8.314462618 * n * T) / x,
  undefined,
  "Volume (L)",
  1,
);
curve(
  "molarity",
  "Molarity Calculator",
  [p("Amount (mol)", 0.5, 0.01, 5, 0.01), p("Volume (L)", 2, 0.2, 10, 0.01)],
  "c = n/V",
  "Use final solution volume. This model makes no prediction about solubility.",
  "Molarity (mol/L)",
  (_, V) => V,
  (x, n) => n / x,
  undefined,
  "Volume (L)",
  0.1,
);
curve(
  "ph",
  "Strong Acid pH Calculator",
  [p("Acid concentration (mmol/L)", 10, 1, 100)],
  "pH ≈ −log₁₀(c / 1 M)",
  "For dilute monoprotic strong acids only. Activity and water autoionization are ignored.",
  "pH",
  (c) => c,
  (x) => -Math.log10(x / 1000),
  undefined,
  "mmol/L",
  0.001,
);
curve(
  "reaction-rate",
  "First Order Reaction & Equilibrium",
  [
    p("Forward rate (1/s)", 0.4, 0.01, 1, 0.01),
    p("Reverse rate (1/s)", 0.1, 0, 1, 0.01),
  ],
  "B = kf(1 − exp(−(kf+kr)t))/(kf+kr)",
  "Closed A ⇌ B system initially all A. Set the reverse rate to zero for irreversible decay of A.",
  "B fraction",
  () => 30,
  (x, k, r) => (k * (1 - exp(-(k + r) * x))) / (k + r),
  (k, r) => ({ Limit: fmt(k / (k + r)) }),
);
curve(
  "stoichiometry",
  "Stoichiometry Calculator",
  [
    p("Reactant coefficient", 2, 1, 20, 1),
    p("Product coefficient", 3, 1, 20, 1),
    p("Reactant (mol)", 1, 0.1, 10),
  ],
  "n₂ = n₁ν₂/ν₁",
  "Use coefficients from a balanced equation for a single limiting reactant at complete conversion.",
  "Product (mol)",
  (a, b, n) => n,
  (x, a, b) => (x * b) / a,
  undefined,
  "Reactant (mol)",
);
category = "Mathematics";
const A = p("Coefficient a", 1, -5, 5),
  B = p("Offset b", 0, -5, 5);
curve(
  "quadratic",
  "Quadratic & Linear Function Plotter",
  [A, p("Slope", 2, -5, 5), B],
  "y = ax² + mx + b",
  "Set a to zero for a line. Vary the offset to translate it vertically.",
  "y",
  () => 5,
  (x, a, m, b) => a * x * x + m * x + b,
  undefined,
  "x",
  -5,
);
curve(
  "normal-distribution",
  "Normal Distribution Plotter",
  [p("Mean", 0, -3, 3), p("Standard deviation", 1, 0.3, 2)],
  "φ(x) = exp(−(x−μ)²/2σ²)/(σ√(2π))",
  "This is probability density. Only an integral over an interval is probability.",
  "Density",
  () => 8,
  (x, u, s) => exp(-0.5 * ((x - u) / s) ** 2) / (s * sqrt(2 * pi)),
  undefined,
  "x",
  -8,
);
curve(
  "differential-equation",
  "Exponential Growth & Decay",
  [p("Rate k", 0.3, -1, 1), p("Initial value", 2, 0.1, 10)],
  "dy/dt = ky, y = y₀ exp(kt)",
  "Inspect the exact solution of a first-order constant coefficient equation.",
  "y",
  () => 6,
  (x, k, y) => y * exp(k * x),
);
curve(
  "vectors",
  "Vector & Complex Plane Plotter",
  [p("Real component", 3, 1, 10), p("Imaginary component", 4, -10, 10)],
  "z = a + bi, |z| = √(a²+b²)",
  "Trace the segment from zero to a complex number in the right half-plane.",
  "Imaginary",
  (a) => a,
  (x, a, b) => (x * b) / a,
  (a, b) => ({ Magnitude: fmt(Math.hypot(a, b)) }),
  "Real",
);
category = "Biology";
curve(
  "population-growth",
  "Logistic Population Growth",
  [p("Carrying capacity", 500, 100, 1000, 10), p("Rate per year", 0.5, 0.1, 1)],
  "N = K/(1 + (K/10 − 1) exp(−rt))",
  "Start with ten organisms in a constant environment with density-dependent growth.",
  "Population",
  () => 30,
  (x, k, r) => k / (1 + (k / 10 - 1) * exp(-r * x)),
  undefined,
  "Years",
);
add(
  "punnett-square",
  "Punnett Square Calculator",
  [
    p("Parent 1 copies of A", 1, 0, 2, 1),
    p("Parent 2 copies of A", 1, 0, 2, 1),
    {
      ...p("Inheritance model", 0, 0, 1, 1),
      choices: ["One trait", "Two independent traits"],
    },
    p("Parent 1 copies of B (two traits)", 1, 0, 2, 1),
    p("Parent 2 copies of B (two traits)", 1, 0, 2, 1),
  ],
  "P(A and B) = P(A) × P(B) for independent traits.",
  "Compare four or sixteen equally likely pairings per parent cross using the grid. Each cell is one possible outcome. Assume complete dominance and independent assortment for the two-trait model. No linkage or individual predictions.",
  (x, y, two = 0, b1 = 1, b2 = 1) => {
    if (
      ![x, y, b1, b2].every((q) => Number.isInteger(q) && q >= 0 && q <= 2) ||
      ![0, 1].includes(two)
    )
      throw Error("Use whole copy counts from 0 to 2.");
    const copies = (k, key) => [
      k >= 1 ? key : key.toLowerCase(),
      k === 2 ? key : key.toLowerCase(),
    ];
    const gametes = (a, b) =>
      copies(a, "A").flatMap((l) =>
        two ? copies(b, "B").map((r) => l + r) : [l],
      );
    const left = gametes(x, b1),
      top = gametes(y, b2);
    const rows = left.flatMap((g) =>
      top.map((h) => {
        const a = Number(g[0] === "A") + Number(h[0] === "A"),
          b = Number(g[1] === "B") + Number(h[1] === "B");
        const label =
          ["aa", "Aa", "AA"][a] + (two ? ["bb", "Bb", "BB"][b] : "");
        return [
          label,
          a,
          ...(two ? [b] : []),
          g,
          h,
          100 / (left.length * top.length),
        ];
      }),
    );
    const ratio = (a, b) =>
      (100 *
        rows.filter((r) => Boolean(r[1]) === a && (!two || Boolean(r[2]) === b))
          .length) /
        rows.length +
      "%";
    return {
      rows,
      visual: "punnett",
      left,
      top,
      bars: true,
      labels: [
        "Genotype",
        "A copies",
        ...(two ? ["B copies"] : []),
        "Parent 1 allele(s)",
        "Parent 2 allele(s)",
        "Cell probability (%)",
      ],
      stats: two
        ? {
            "Both dominant": ratio(true, true),
            "Only A dominant": ratio(true, false),
            "Only B dominant": ratio(false, true),
            "Both recessive": ratio(false, false),
          }
        : {
            "Dominant phenotype": ratio(true),
            "Recessive phenotype": ratio(false),
          },
    };
  },
);
category = "Astronomy";
add(
  "orbital-motion",
  "Kepler Orbit Calculator",
  [
    p("Star mass (solar)", 1, 0.1, 10),
    p("Semi-major axis (AU)", 1, 0.2, 40),
    {name:"View", val:0, choices:["Compare periods", "Trace one orbit"]},
    p("Eccentricity", 0.35, 0, 0.9, 0.01),
  ],
  "P² ≈ a³/M",
  "Compare two-body orbits with negligible planet mass. Use astronomical units, solar masses and years.",
  (mass, axis, view = 0, eccentricity = 0.35) => {
    if (![mass,axis,eccentricity].every(Number.isFinite) || mass < 0.1 || mass > 10 ||
        axis < 0.2 || axis > 40 || eccentricity < 0 || eccentricity > 0.9 || ![0,1].includes(view))
      throw Error("Check the mass, semi-major axis and eccentricity.");
    const period = sqrt(axis ** 3 / mass);
    const stats = {
      Period: fmt(period) + " yr",
      Periapsis: fmt(axis * (1 - eccentricity)) + " AU",
      Apoapsis: fmt(axis * (1 + eccentricity)) + " AU",
    };
    if (!view) return {
      rows: points(0.1, axis, x => sqrt(x ** 3 / mass)),
      labels: ["Axis (AU)", "Period (years)"],
      stats: {...stats, "Final value": fmt(period)},
      guidance: "Keep the axis fixed and change eccentricity. The closest and farthest distances change, but the period stays the same. Choose Trace one orbit to see why the speed varies.",
    };
    // Sample in equal time intervals. E is the eccentric anomaly, not the
    // planet's polar angle. A bracketed solve remains stable near periapsis.
    const b = axis * sqrt(1 - eccentricity ** 2);
    const rows = [];
    for (let step = 0; step <= 240; step++) {
      const mean = 2 * pi * step / 240;
      let left = 0, right = 2 * pi;
      for (let k = 0; k < 54; k++) {
        const mid = (left + right) / 2;
        if (mid - eccentricity * sin(mid) < mean) left = mid;
        else right = mid;
      }
      const E = (left + right) / 2;
      const x = axis * (cos(E) - eccentricity), y = b * sin(E);
      const rate = (2 * pi / period) / (1 - eccentricity * cos(E));
      const vx = -axis * sin(E) * rate, vy = b * cos(E) * rate;
      rows.push([period * step / 240, Math.hypot(x,y), x, y, vx, vy,
        Math.hypot(vx,vy), axis * b * (E - eccentricity * sin(E)) / 2]);
    }
    return {
      rows, visual: "kepler", axis, eccentricity,
      labels: ["Time (yr)", "Distance (AU)", "x (AU)", "y (AU)", "vx (AU/yr)", "vy (AU/yr)", "Speed (AU/yr)", "Swept area (AU²)"],
      stats: {...stats, "Maximum speed":fmt(rows[0][6]) + " AU/yr",
        "Minimum speed":fmt(rows[120][6]) + " AU/yr", "Area per sector":fmt(pi * axis * b / 12) + " AU²"},
      equation: "E − e sin E = 2πt/P. The star is at a focus. Distance r = a(1 − e cos E).",
      guidance: eccentricity === 0
        ? "The star is at the centre of this circular orbit. Speed is constant. Increase eccentricity to compare the two shaded sectors."
        : "Both shaded sectors take one twelfth of a period. Near the star, the planet travels faster and covers a longer arc in the same time. Compare the swept area at steps 21 and 141 with steps 1 and 121.",
    };
  },
);
// Two-control notebooks used the period comparison before the orbit view existed.
models["orbital-motion"].upgradeInputs = values => {
  if (Array.isArray(values) && values.length === 2) values.push(0, 0.35);
};
curve(
  "moon-phases",
  "Moon Phase Simulator",
  [p("Synodic month (days)", 29.53, 28, 31, 0.01)],
  "Illuminated fraction = (1 − cos(2πt/P))/2",
  "Follow one idealized month starting at new moon. Constant angular speed and no eclipses.",
  "Illuminated (%)",
  (P) => P,
  (x, P) => 50 * (1 - cos((2 * pi * x) / P)),
  undefined,
  "Days",
);
curve(
  "stellar-luminosity",
  "Stellar Luminosity Calculator",
  [p("Radius (solar)", 1, 0.1, 10), p("Temperature (K)", 5772, 2500, 30000, 1)],
  "L/L☉ = (R/R☉)²(T/5772 K)⁴",
  "Compare blackbody stars of fixed radius. This curve is not an observed stellar population.",
  "Solar luminosity",
  (_, T) => T,
  (x, R) => R * R * (x / 5772) ** 4,
  undefined,
  "Temperature (K)",
  2000,
);
Object.assign(models, algorithms);
category = "Mathematics";
add(
  "matrix-transformation",
  "2 × 2 Matrix Transformation",
  [p("a", 1, -4, 4), p("b", 0.5, -4, 4), p("c", 0, -4, 4), p("d", 1, -4, 4)],
  "T(x,y) = (ax + by, cx + dy)",
  "Trace the image of the unit square. The signed determinant encodes orientation and area. Axes scale independently.",
  (a, b, c, d) => ({
    labels: ["Transformed x", "Transformed y"],
    rows: [
      [0, 0],
      [a, c],
      [a + b, c + d],
      [b, d],
      [0, 0],
    ],
    stats: { Determinant: fmt(a * d - b * c), Area: fmt(abs(a * d - b * c)) },
  }),
);
add(
  "descriptive-statistics",
  "Descriptive Statistics Calculator",
  [
    {
      name: "Sample values, comma separated",
      val: "12, 16, 14, 19, 22, 20, 22",
    },
  ],
  "s² = Σ(x − x̄)²/(n − 1)",
  "Compare median, arithmetic mean and sample standard deviation. Values appear in input order.",
  (s) => {
    const a = s.split(",").map((x) => (x.trim() ? +x : NaN)),
      n = a.length;
    if (
      n < 2 ||
      n > 40 ||
      a.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e10)
    )
      throw Error("Enter 2–40 finite values.");
    const mean = a.reduce((x, y) => x + y, 0) / n,
      ordered = [...a].sort((x, y) => x - y);
    return {
      bars: true,
      labels: ["Index", "Value"],
      rows: a.map((x, i) => [i + 1, x]),
      stats: {
        Mean: fmt(mean),
        Median: fmt(
          (ordered[Math.floor(n / 2)] + ordered[Math.floor((n - 1) / 2)]) / 2,
        ),
        "Sample SD": fmt(
          sqrt(a.reduce((y, x) => y + (x - mean) ** 2, 0) / (n - 1)),
        ),
      },
    };
  },
);
curve(
  "sine-limit",
  "Sine Limit Visualizer",
  [p("Interval radius (rad)", 3, 0.1, 10)],
  "lim sin x / x = 1 as x → 0",
  "Narrow the interval to inspect the right-hand limit. The left side is symmetric. The function is undefined at zero.",
  "sin(x)/x",
  (a) => a,
  (x) => sin(x) / x,
  undefined,
  "x (rad)",
  0.0001,
);
curve(
  "derivative",
  "Derivative of a Quadratic",
  [A, p("Evaluation point", 2, -5, 5)],
  "f(x) = ax², secant slope = a(2x + h)",
  "As the step size h approaches zero from the right, the slope approaches the derivative shown at left.",
  "Secant slope",
  () => 2,
  (h, a, x) => a * (2 * x + h),
  (a, x) => ({ Derivative: fmt(2 * a * x) }),
  "h",
  0.00001,
);
category = "Chemistry";
add(
  "electron-configuration",
  "Electron Configuration Explorer",
  [p("Atomic number", 8, 1, 36, 1)],
  "1s² → 2s² → 2p⁶ → 3s² → 3p⁶ → 4s² → 3d¹⁰ → 4p⁶",
  "Compare neutral ground states from hydrogen through krypton. Chromium and copper have one electron in 4s and five or ten in 3d. The outer shell count alone cannot predict transition metal bonding.",
  (z) => {
    if (!Number.isInteger(z) || z < 1 || z > 36)
      throw Error("Use an atomic number from 1 to 36.");
    let n = z,
      rows = ["1s", "2s", "2p", "3s", "3p", "4s", "3d", "4p"].map((o, i) => {
        let m = Math.min(
          n,
          [2, 2, 6, 2, 6, z === 24 || z === 29 ? 1 : 2, 10, 6][i],
        );
        n -= m;
        return [o, m];
      });
    return {
      labels: ["Subshell", "Electrons"],
      rows,
      bars: true,
      stats: {
        Protons: z,
        Electrons: z,
        "Outer shell":
          z <= 2
            ? z
            : z <= 10
              ? z - 2
              : z <= 18
                ? z - 10
                : rows[5][1] + rows[7][1],
      },
    };
  },
);
category = "Biology";
add(
  "dna-base-pairing",
  "DNA Base Pairing Explorer",
  [{ name: "DNA strand from 5′ to 3′", val: "ATGCGTACC" }],
  "A pairs with T and G pairs with C.",
  "Read the complementary strand from 3′ to 5′. Bars count canonical hydrogen bonds per pair using an ideal double-stranded segment.",
  (s) => {
    s = s.trim().toUpperCase();
    if (!/^[ACGT]{1,24}$/.test(s))
      throw Error("Enter 1–24 letters A, C, G or T.");
    const a = { A: "T", T: "A", G: "C", C: "G" },
      b = [...s].map((x) => a[x]).join("");
    return {
      bars: true,
      rows: [...s].map((x) => [x + "–" + a[x], "GC".includes(x) ? 3 : 2]),
      labels: ["Base pair", "Hydrogen bonds"],
      stats: {
        "Complement (3′ → 5′)": b,
        "GC content":
          fmt(
            (100 * [...s].filter((x) => "GC".includes(x)).length) / s.length,
          ) + "%",
      },
    };
  },
);
curve(
  "cell-surface-area",
  "Cell Surface Area to Volume Ratio",
  [p("Maximum radius (µm)", 10, 2, 50)],
  "A/V = 3/r",
  "Model a spherical cell with a smooth membrane. Increasing radius reduces the available exchange area per unit volume.",
  "A/V (1/µm)",
  (r) => r,
  (x) => 3 / x,
  undefined,
  "Radius (µm)",
  1,
);
add(
  "ecosystem",
  "Predator and Prey Population Model",
  [p("Initial prey", 40, 10, 80, 1), p("Initial predators", 8, 2, 30, 1)],
  "dx/dt = 0.6x − 0.03xy, dy/dt = 0.01xy − 0.5y",
  "Trace the predator–prey phase plane over 20 time units using fourth-order Runge–Kutta steps. No carrying capacity or migration.",
  (x, y) => {
    const delta = ([x, y]) => [0.6 * x - 0.03 * x * y, 0.01 * x * y - 0.5 * y],
      add = (a, b, h) => a.map((x, i) => x + h * b[i]);
    let rows = [],
      a = [x, y];
    for (let i = 0; i <= 400; i++) {
      if (i % 2 === 0) rows.push([...a, i / 20]);
      const k = delta(a),
        l = delta(add(a, k, 0.025)),
        m = delta(add(a, l, 0.025)),
        n = delta(add(a, m, 0.05));
      a = add(
        a,
        k.map((x, j) => (x + 2 * l[j] + 2 * m[j] + n[j]) / 6),
        0.05,
      );
    }
    return { rows, labels: ["Prey", "Predators", "Time"] };
  },
);
category = "Astronomy";
add(
  "solar-system",
  "Solar System Orbital Periods",
  [p("Central mass (solar)", 1, 0.1, 3)],
  "P ≈ √(a³/M)",
  "Compare approximate orbital periods at the eight planetary semi-major axes. Vary the central mass with fixed axes, ignoring mutual perturbations.",
  (m) => ({
    bars: true,
    labels: ["Planet", "Period (yr)", "Axis (AU)"],
    rows: [0.387, 0.723, 1, 1.524, 5.203, 9.537, 19.191, 30.07].map((a, i) => [
      [
        "Mercury",
        "Venus",
        "Earth",
        "Mars",
        "Jupiter",
        "Saturn",
        "Uranus",
        "Neptune",
      ][i],
      sqrt(a ** 3 / m),
      a,
    ]),
  }),
);
category = "Computer science";
add(
  "algorithm-complexity",
  "Algorithm Complexity Comparison",
  [p("Largest input size", 16, 2, 32, 1)],
  "n, n log₂(n), n², 2ⁿ",
  "Compare illustrative growth functions. The first two columns define the plotted line. The remaining values are in the table. These are not measured times.",
  (n) => ({
    labels: ["Input size", "n²", "n log₂ n", "2ⁿ"],
    rows: Array.from({ length: n }, (_, i) => [
      i + 1,
      (i + 1) ** 2,
      (i + 1) * Math.log2(i + 1),
      2 ** (i + 1),
    ]),
  }),
);

category = "Mathematics";
add(
  "binomial-distribution",
  "Binomial Probability Calculator",
  [
    p("Independent trials", 12, 1, 100, 1),
    p("Success probability", 0.5, 0, 1, 0.01),
  ],
  "P(X=k) = C(n,k) pᵏ (1−p)ⁿ⁻ᵏ",
  "Each trial has the same two outcomes and constant success probability. Read the bar at k for exactly k successes or use the cumulative column for at most k. Sampling without replacement can violate independence.",
  (n, q) => {
    if (!Number.isInteger(n) || n < 1 || n > 100 || !(q >= 0 && q <= 1))
      throw Error("Check trials and probability.");
    let combinations = 1,
      total = 0;
    const rows = Array.from({ length: n + 1 }, (_, k) => {
      const mass = combinations * q ** k * (1 - q) ** (n - k);
      total += mass;
      combinations *= (n - k) / (k + 1);
      return [k, mass, Math.min(1, total)];
    });
    return {
      rows,
      bars: true,
      labels: ["Successes", "Probability", "Cumulative probability"],
      stats: { Mean: fmt(n * q), Variance: fmt(n * q * (1 - q)) },
    };
  },
);
category = "Physics";
add(
  "thin-lens-ray-diagram",
  "Converging and Diverging Lens Ray Diagram",
  [
    p("Focal length magnitude (cm)", 10, 1, 50),
    p("Object distance (cm)", 20, 1, 100),
    { ...p("Lens", 0, 0, 1, 1), choices: ["Converging", "Diverging"] },
  ],
  "1/v = 1/f − 1/u, m = −v/u",
  "An upright object is 1 cm tall. Positive v is a real image to the right. Negative v is a virtual image on the object side. Compare the parallel and central rays using a thin paraxial lens in air. At the front focal plane the emerging rays are parallel.",
  (f, u, k) => {
    if (!(f >= 1 && f <= 50 && u >= 1 && u <= 100 && [0, 1].includes(k)))
      throw Error("Check lens and object distances.");
    if (k) f = -f;
    const v = u === f ? null : (f * u) / (u - f),
      end = v === null ? 2 * u : Math.max(u, Math.abs(v) * 1.1);
    const rows = Array.from({ length: 121 }, (_, i) => {
      const x = (i * end) / 120;
      return [x, 1 - x / f, -x / u];
    });
    return {
      rows,
      labels: [
        "Distance past lens (cm)",
        "Parallel ray height (cm)",
        "Central ray height (cm)",
      ],
      stats: {
        "Image distance": v === null ? "At infinity" : fmt(v) + " cm",
        Magnification: v === null ? "Undefined" : fmt(-v / u),
        Image:
          v === null
            ? "Parallel rays"
            : v > 0
              ? "Real, inverted"
              : "Virtual, upright",
      },
      visual: "lens",
      lens: { f, u, v },
    };
  },
);
category = "Astronomy";
add(
  "gravitational-field",
  "Gravitational Field and Potential Calculator",
  [
    p("Mass (Earth masses)", 1, 0.1, 20),
    p("Radius (km)", 6371, 1000, 80000, 1),
    p("Altitude (km)", 500, 1, 100000, 1),
  ],
  "g = GM/r², Φ = −GM/r, v = √(GM/r)",
  "Use altitude above a spherical surface. The field column gives inward magnitude. Potential is zero at infinity. Doubling distance from the centre quarters the field. Circular speed ignores rotation, atmosphere and other bodies.",
  (mass, radius, altitude) => {
    if (!(
      mass >= 0.1 &&
      mass <= 20 &&
      radius >= 1000 &&
      radius <= 80000 &&
      altitude >= 1 &&
      altitude <= 100000
    ))
      throw Error("Check mass, radius and altitude.");
    const gm = 3.986004418e14 * mass;
    const rows = Array.from({ length: 121 }, (_, i) => {
      const h = (altitude * i) / 120,
        r = (radius + h) * 1000;
      return [h, gm / r ** 2, -gm / r, sqrt(gm / r)];
    });
    return {
      rows,
      labels: [
        "Altitude (km)",
        "Field (m/s²)",
        "Potential (J/kg)",
        "Circular speed (m/s)",
      ],
      stats: {
        "Surface field": fmt(rows[0][1]) + " m/s²",
        "Field at altitude": fmt(rows.at(-1)[1]) + " m/s²",
      },
    };
  },
);
Object.assign(models, extra);
