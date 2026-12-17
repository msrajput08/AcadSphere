// Finite, planar softened Newtonian gravity in AU, years and solar masses.
const G = 4 * Math.PI ** 2;
const SOFTENING = 0.15;
const fmt = (n) => Number(n.toPrecision(5)).toString();
export function nbody(input, duration) {
  const groups = typeof input === "string" && input.length <= 350
    ? input.trim().split(";") : [];
  if (groups.length < 2 || groups.length > 8 ||
      !Number.isFinite(duration) || duration < 0.5 || duration > 10)
    throw Error("Enter 2–8 bodies and a duration from 0.5 to 10 years.");
  const bodies = groups.map((group) => {
    const fields = group.split(",").map((x) => x.trim());
    if (fields.length !== 5 || fields.some((x) => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x)))
      throw Error("Each body needs mass,x,y,vx,vy separated by commas.");
    const [mass, x, y, vx, vy] = fields.map(Number);
    if (mass < 0.01 || mass > 8 || Math.max(Math.abs(x), Math.abs(y)) > 20 ||
        Math.max(Math.abs(vx), Math.abs(vy)) > 30 ||
        ![mass,x,y,vx,vy].every(Number.isFinite))
      throw Error("Mass must be 0.01–8, positions within ±20 AU and velocities within ±30 AU/yr.");
    return {mass, x, y, vx, vy, ax: 0, ay: 0};
  });
  function accelerations() {
    for (const b of bodies) b.ax = b.ay = 0;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j], dx = b.x - a.x, dy = b.y - a.y;
        const factor = G / (dx * dx + dy * dy + SOFTENING ** 2) ** 1.5;
        a.ax += factor * b.mass * dx;
        a.ay += factor * b.mass * dy;
        b.ax -= factor * a.mass * dx;
        b.ay -= factor * a.mass * dy;
      }
    }
  }
  function invariants() {
    let energy = 0, angular = 0, px = 0, py = 0, scale = 0;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      const kinetic = a.mass * (a.vx ** 2 + a.vy ** 2) / 2;
      energy += kinetic;
      scale += kinetic;
      angular += a.mass * (a.x * a.vy - a.y * a.vx);
      px += a.mass * a.vx;
      py += a.mass * a.vy;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const potential = G * a.mass * b.mass /
          Math.hypot(b.x-a.x, b.y-a.y, SOFTENING);
        energy -= potential;
        scale += potential;
      }
    }
    return {energy, angular, px, py, scale};
  }
  const frames = 180, steps = Math.ceil(duration / frames / 0.0005);
  const h = duration / frames / steps, rows = [];
  accelerations();
  const initial = invariants();
  let drift = 0, momentum = 0, angular = 0;
  for (let frame = 0; frame <= frames; frame++) {
    if (frame) for (let step = 0; step < steps; step++) {
      for (const b of bodies) {
        b.vx += b.ax * h / 2;
        b.vy += b.ay * h / 2;
        b.x += b.vx * h;
        b.y += b.vy * h;
      }
      accelerations();
      for (const b of bodies) {
        b.vx += b.ax * h / 2;
        b.vy += b.ay * h / 2;
      }
    }
    const now = invariants();
    drift = Math.max(drift, Math.abs(now.energy-initial.energy)/initial.scale);
    momentum = Math.max(momentum, Math.hypot(now.px-initial.px, now.py-initial.py));
    angular = Math.max(angular, Math.abs(now.angular-initial.angular));
    rows.push([frame * duration / frames, ...bodies.flatMap(b => [b.x,b.y]), now.energy, now.angular, now.px, now.py]);
  }
  return {
    visual: "nbody",
    bodies: bodies.map(b => b.mass),
    rows,
    labels: ["Time (yr)", ...bodies.flatMap((_,i)=>[`Body ${i+1} x (AU)`,`Body ${i+1} y (AU)`]), "Energy (M☉ AU²/yr²)", "Angular momentum (M☉ AU²/yr)", "Px (M☉ AU/yr)", "Py (M☉ AU/yr)"],
    stats: {
      Bodies: bodies.length,
      "Max sampled scaled energy error": fmt(100*drift) + "%",
      "Max momentum change": fmt(momentum),
      "Max angular momentum change": fmt(angular),
      "Accuracy": drift > 0.001 ? "Caution: avoid close encounters; inspect conservation before interpreting results" : "Small sampled energy error; not an orbit accuracy guarantee",
      "Softening": SOFTENING + " AU",
      "Integration step": fmt(h) + " yr",
    },
  };
}
