// SVG for idealized teaching models. All dynamic coordinates and labels here are numerical.
const fmt = (x) => Number(x.toPrecision(4)).toString();
export function illustration(d, i, exporting) {
  const ink = exporting ? "#263e39" : "var(--ink)",
    accent = exporting ? "#08624c" : "var(--accent)",
    grid = exporting ? "#c5d9d3" : "var(--grid)",
    paper = exporting ? "#fff" : "var(--panel)";
  const line = (x, y, u, v, c = ink, width = 1) =>
    '<line x1="' +
    x +
    '" y1="' +
    y +
    '" x2="' +
    u +
    '" y2="' +
    v +
    '" stroke="' +
    c +
    '" stroke-width="' +
    width +
    '"/>';
  const label = (x, y, v, anchor = "middle", size = 13, color = ink) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    color +
    '" text-anchor="' +
    anchor +
    '">' +
    v +
    "</text>";
  const dot = (x, y, r, c, stroke = paper) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    r +
    '" fill="' +
    c +
    '" stroke="' +
    stroke +
    '" stroke-width="2"/>';
  let s = "",
    alt = "";
  const [u, v] = d.rows[i];
  if (d.visual === "argand") {
    const radius = Math.hypot(u, v),
      scale = 99 / (radius || 1),
      x = 280 + u * scale,
      y = 144 - v * scale;
    alt = "Complex plane, real " + fmt(u) + ", imaginary " + fmt(v);
    s += dot(280, 144, radius * scale, "none", grid);
    s +=
      line(70, 144, 490, 144) +
      line(280, 26, 280, 262) +
      label(495, 137, "Real", "end") +
      label(280, 18, "Imaginary");
    s +=
      line(x, 144, x, y, grid, 2) +
      line(280, 144, x, y, accent, 3) +
      dot(x, y, 7, "#df762a");
    s += label(280, 283, "(" + fmt(u) + ", " + fmt(v) + ")");
  }
  if (d.visual === "hr") {
    const x = (t) => 58 + (475 * Math.log(40000 / t)) / Math.log(16),
      y = (l) => 233 - 16 * Math.log10(l * 1e6);
    alt =
      "Constant radius track. " +
      fmt(u) +
      " kelvin and " +
      fmt(v) +
      " solar luminosities.";
    for (const k of [40000, 20000, 10000, 5000, 2500]) {
      s += line(x(k), 9, x(k), 234, grid) + label(x(k), 252, String(k));
    }
    for (const n of [-6, -4, -2, 0, 2, 4, 6]) {
      const py = y(10 ** n);
      s += line(58, py, 534, py, grid) + label(49, py + 5, String(n), "end");
    }
    s +=
      label(58, 19, "log₁₀ (L / L☉)", "start") +
      label(290, 280, "Temperature (K) · hotter at left");
    const R = d.rows[i][2],
      curve = (t) => y(R ** 2 * (t / 5772) ** 4);
    s += line(x(40000), curve(40000), x(2500), curve(2500), accent, 3);
    s +=
      dot(x(5772), y(1), 9, paper, ink) +
      label(x(5772) + 13, y(1) - 9, "Sun", "start");
    s += dot(x(u), y(v), 7, "#df762a");
  }
  if (d.visual === "molecule") {
    const a = (u * Math.PI) / 180,
      b = (d.tilt * Math.PI) / 180;
    const project = ([x, y, z]) => {
      const unit = 98 / Math.hypot(x, y, z);
      const dx = x * Math.cos(a) + z * Math.sin(a),
        dz = z * Math.cos(a) - x * Math.sin(a);
      return [
        280 + unit * dx,
        138 + unit * (y * Math.cos(b) - dz * Math.sin(b)),
        unit * (dz * Math.cos(b) + y * Math.sin(b)),
      ];
    };
    const dots = d.points.map(project).sort((a, b) => a[2] - b[2]);
    alt =
      d.stats.Shape +
      " arrangement with " +
      dots.length +
      " bonding regions, rotation " +
      u +
      " degrees.";
    const bond = ([x, y, z]) =>
      line(280, 138, x, y, accent, 6) + dot(x, y, 15 + z / 24, "#df762a");
    for (const q of dots.filter((x) => x[2] < 0)) s += bond(q);
    s += dot(280, 138, 21, accent);
    for (const q of dots.filter((x) => x[2] >= 0)) s += bond(q);
    s += label(
      280,
      280,
      d.stats.Shape + " · " + v + "° between adjacent bonds",
    );
  }
  if (d.visual === "network") {
    const spacing = 230 / d.branches.length;
    alt =
      "Parallel network at " +
      fmt(u) +
      " volts with " +
      fmt(v) +
      " milliamperes total.";
    s +=
      label(65, 20, "+ " + fmt(u) + " V", "middle", 14) +
      label(409, 20, "0 V") +
      "";
    s += line(65, 30, 65, 260, accent, 2) + line(409, 30, 409, 260, accent, 2);
    d.branches.forEach((branch, idx) => {
      let y = 30 + spacing * (idx + 0.5);
      s +=
        line(65, y, 409, y, accent, 2) +
        dot(65, y, 5, accent) +
        dot(409, y, 5, accent);
      s +=
        label(48, y + 4, "B" + (idx + 1), "end") +
        label(422, y + 4, fmt(d.rows[i][idx + 2]) + " mA", "start");
      branch.forEach((ohms, j) => {
        const center = 65 + (344 * (j + 0.5)) / branch.length;
        s +=
          '<rect x="' +
          (center - 35) +
          '" y="' +
          (y - 12) +
          '" width="70" height="24" stroke="' +
          ink +
          '" fill="' +
          paper +
          '" stroke-width="1.5"/>';
        s += label(center, y + 4, fmt(ohms) + " Ω", "middle", 12);
      });
    });
    s += label(235, 280, "Total current · " + fmt(v) + " mA");
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' +
    alt +
    '" viewBox="0 0 560 288" width="560" height="288" font-family="Arial,sans-serif"><rect width="560" height="288" fill="' +
    paper +
    '"/>' +
    s +
    "</svg>"
  );
}
