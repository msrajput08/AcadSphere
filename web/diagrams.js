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
  const [u, v] = d.frames ? d.frames[i].rows[0] : d.rows[i];
  if (d.visual === "kepler") {
    const scale = 115 / d.axis;
    const focus = 153 + 115 * d.eccentricity;
    const point = row => [focus + scale * row[2], 143 - scale * row[3]];
    const [x,y] = point(d.rows[i]);
    alt = "Planet at year " + fmt(u) + ", distance " + fmt(v) + " AU, speed " +
      fmt(d.rows[i][6]) + " AU per year. Two equal-time orbital sectors have the same area.";
    for (const start of [0,120]) {
      const arc = d.rows.slice(start, start + 21).map(row => point(row).join(",")).join(" ");
      s += '<polygon points="' + focus + ',143 ' + arc + '" fill="' + accent +
        '" fill-opacity="0.19" stroke="' + accent + '" stroke-width="1"/>';
    }
    s += '<ellipse cx="153" cy="143" rx="115" ry="' +
      115 * Math.sqrt(1 - d.eccentricity ** 2) + '" fill="none" stroke="' + ink + '" stroke-width="1.6"/>';
    s += line(focus,143,x,y,accent,1.8) + dot(focus,143,6,"#d98a0b",ink) + dot(x,y,5,accent);
    s += label(304,43,"One orbit","start",17) +
      label(304,72,fmt(u) + " years","start",15) +
      label(304,95,fmt(v) + " AU from star","start",15) +
      label(304,118,fmt(d.rows[i][6]) + " AU/yr","start",15) +
      line(304,139,532,139,grid) +
      label(304,166,"Equal time, equal area","start",15) +
      label(304,189,"Each shaded sector takes","start") +
      label(304,208,"1/12 of the orbital period.","start") +
      dot(310,245,5,"#d98a0b",ink) + label(323,250,"Star","start") +
      dot(409,245,5,accent) + label(422,250,"Planet","start");
  }
  if (d.visual === "nbody") {
    const count = d.bodies.length, extent = Math.max(1, ...d.rows.flatMap(row => row.slice(1, 1+2*count).map(Math.abs)));
    const x = v => 280 + 118*v/extent, y = v => 144 - 118*v/extent;
    const colors = ["#0a7561","#c04c2c","#4868d6","#a46a03","#9a4eaa","#0085ad","#687407","#ae4370"];
    s += line(150,144,410,144,grid) + line(280,12,280,276,grid);
    alt = "Step " + i + ", time " + fmt(u) + " years. ";
    for (let j=0;j<count;j++) {
      const k=1+2*j, color=colors[j], row=d.rows[i];
      for(let step=1;step<=i;step++) {
        const a=d.rows[step-1], b=d.rows[step];
        s += line(x(a[k]),y(a[k+1]),x(b[k]),y(b[k+1]),color,1.3);
      }
      s += dot(x(row[k]), y(row[k+1]), 4+Math.sqrt(d.bodies[j]), color);
      s += label(15, 23+j*22, "Body "+(j+1), "start", 13, color);
      alt += "Body "+(j+1)+" ("+fmt(row[k])+", "+fmt(row[k+1])+") AU. ";
    }
    s += label(480, 23, fmt(u)+" yr") + label(480, 46, "±"+fmt(extent)+" AU");
  }
  if (d.visual === "collision") {
    const [t, x, y, a, b, _, energy] = d.rows[i],
      position = (value) => 280 + (value * 205) / d.spread;
    const height = (value) => 188 - (value * 54) / d.spread;
    alt =
      "At " +
      fmt(t) +
      " seconds the first body is at " +
      fmt(x) +
      " metres, the target at " +
      fmt(y) +
      " metres. Kinetic energy " +
      fmt(energy) +
      " joules.";
    s +=
      label(280, 19, fmt(t) + " s · " + fmt(energy) + " J") +
      line(44, 65, 516, 65, grid, 2) +
      line(280, 36, 280, 244, grid, 1) +
      dot(position(x) - 13, 65, 13, accent) +
      label(position(x) - 13, 69, "1", "middle", 12, paper) +
      dot(position(y) + 13, 65, 13, ink) +
      label(position(y) + 13, 69, "2", "middle", 12, paper) +
      label(48, 105, "1 · " + fmt(a) + " m/s", "start", 13, accent) +
      label(512, 105, "2 · " + fmt(b) + " m/s", "end") +
      line(48, 188, 512, 188, grid) +
      label(41, 139, fmt(d.spread), "end", 11) +
      label(41, 245, fmt(-d.spread), "end", 11) +
      label(280, 121, "Position (m)", "middle", 12);
    for (const c of [1, 2]) {
      const path = d.rows
        .map((r) => 48 + 232 * r[0] + "," + height(r[c]))
        .join(" ");
      s +=
        '<polyline fill="none" stroke="' +
        (c === 1 ? accent : ink) +
        '" stroke-width="2.5" ' +
        (c === 2 ? 'stroke-dasharray="6 4"' : "") +
        ' points="' +
        path +
        '"/>';
    }
    s +=
      line(48 + 232 * t, 132, 48 + 232 * t, 245, ink, 1) +
      label(48, 266, "0 s") +
      label(280, 266, "1 s · contact") +
      label(512, 266, "2 s");
  }
  if (d.visual === "punnett") {
    const n = d.left.length,
      w = 348 / n,
      h = 208 / n;
    alt =
      "Outcome " +
      (i + 1) +
      " of " +
      d.rows.length +
      ": " +
      u +
      ". Cell probability " +
      d.rows[i].at(-1) +
      " percent. Parent 1 on rows and parent 2 on columns.";
    s +=
      label(280, 16, "Parent 2 · columns") +
      label(18, 34, "Parent 1", "start", 12);
    for (let j = 0; j < n; j++) {
      s +=
        label(106 + w * (j + 0.5), 39, d.top[j], "middle", 14) +
        label(87, 47 + h * (j + 0.5) + 5, d.left[j], "end", 14);
    }
    d.rows.forEach(([gene], j) => {
      const x = 106 + w * (j % n),
        y = 47 + h * Math.floor(j / n);
      s +=
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        (w - 3) +
        '" height="' +
        (h - 3) +
        '" rx="5" stroke="' +
        (j === i ? accent : grid) +
        '" fill="' +
        (j === i ? accent : paper) +
        '"/>' +
        label(
          x + w / 2,
          y + h / 2 + 4,
          gene,
          "middle",
          16,
          j === i ? paper : ink,
        );
    });
    s += label(
      280,
      278,
      "Outcome " +
        (i + 1) +
        " of " +
        d.rows.length +
        " · " +
        d.rows[i].at(-1) +
        "% per cell",
    );
  }
  if (d.visual === "lens") {
    const { f, u: distance, v: image } = d.lens,
      outgoing = d.rows[i][0],
      xScale = 230 / Math.max(d.rows.at(-1)[0], Math.abs(f)),
      height = 78 / Math.max(1, Math.abs(image || 0) / distance),
      x = (n) => 280 + xScale * n,
      y = (n) => 145 - height * n,
      obj = x(-distance);
    alt =
      d.stats.Image +
      ". " +
      (image === null
        ? "Parallel rays at focus."
        : "Image distance " + fmt(image) + " cm. ") +
      "Ray position " +
      fmt(outgoing) +
      " cm.";
    s +=
      label(
        280,
        18,
        (f > 0 ? "Converging" : "Diverging") + " lens · " + d.stats.Image,
      ) +
      line(14, 145, 546, 145, grid, 1.5) +
      line(280, 36, 280, 256, ink, 2) +
      dot(x(f), 145, 4, accent) +
      dot(x(-f), 145, 4, accent) +
      line(obj, 145, obj, y(1), ink, 3) +
      dot(obj, y(1), 4, ink);
    // Clip rays at the edge of the view. The vertical scale magnifies small heights.
    s +=
      '<clipPath id="rayView"><rect x="10" y="32" width="540" height="222"/></clipPath><g clip-path="url(#rayView)">';
    for (const [h, c] of [
      [1, accent],
      [0, "#b86a19"],
    ]) {
      s +=
        line(obj, y(1), 280, y(h), c, 2) +
        line(
          280,
          y(h),
          x(outgoing),
          y(h === 1 ? 1 - outgoing / f : -outgoing / distance),
          c,
          2,
        );
      if (image !== null && image < 0)
        s +=
          '<g stroke-dasharray="5 4">' +
          line(280, y(h), x(image), y(-image / distance), c, 1.5) +
          "</g>";
    }
    if (image !== null)
      s +=
        line(x(image), 145, x(image), y(-image / distance), accent, 3) +
        dot(x(image), y(-image / distance), 4, accent);
    s +=
      "</g>" +
      label(
        280,
        275,
        "Object " +
          fmt(distance) +
          " cm · f = " +
          fmt(f) +
          " cm · " +
          (image === null ? "No finite image" : "v = " + fmt(image) + " cm"),
      );
  }
  if (d.visual === "carts") {
    const [, left, right, v1, v2, f1, f2] = d.rows[i];
    const last = d.rows.at(-1),
      scale = 174 / Math.max(1, Math.abs(last[1]), last[2]);
    const x = 235 + scale * left,
      y = 325 + scale * right;
    alt =
      "Time " +
      fmt(u) +
      " s. Forces " +
      fmt(f1) +
      " and " +
      fmt(f2) +
      " N. Velocities " +
      fmt(v1) +
      " and " +
      fmt(v2) +
      " m/s.";
    s =
      label(
        280,
        30,
        f2
          ? "Pushing · equal and opposite forces"
          : "Coasting · zero net force on each cart",
      ) + line(12, 183, 548, 183, ink, 2);
    for (const [pos, mass, force, velocity, color] of [
      [x, d.m, f1, v1, ink],
      [y, d.n, f2, v2, accent],
    ]) {
      s +=
        '<rect x="' +
        (pos - 34) +
        '" y="123" width="68" height="42" rx="6" fill="' +
        color +
        '"/>' +
        label(pos, 149, mass + " kg", "middle", 14, paper) +
        dot(pos - 18, 174, 9, color) +
        dot(pos + 18, 174, 9, color) +
        label(pos, 215, fmt(velocity) + " m/s") +
        label(pos, 82, fmt(force) + " N");
      if (force) {
        const dir = Math.sign(force),
          end = pos + dir * (14 + 1.6 * Math.abs(force));
        s +=
          line(pos, 99, end, 99, color, 3) +
          line(end, 99, end - dir * 8, 92, color, 3) +
          line(end, 99, end - dir * 8, 106, color, 3);
      }
    }
    s += label(280, 265, "Elapsed time  " + fmt(u) + " s");
  }
  if (d.visual === "binary") {
    const scale =
      103 / Math.max(...d.rows.flatMap((r) => r.slice(2).map(Math.abs)));
    const xx = (x) => 280 + x * scale,
      yy = (y) => 139 - y * scale;
    alt =
      "At " +
      fmt(u) +
      " years, separation " +
      fmt(v) +
      " AU. The cross marks the centre of mass.";
    s = line(273, 139, 287, 139, ink, 1.6) + line(280, 132, 280, 146, ink, 1.6);
    for (const k of [2, 4]) {
      const color = k === 2 ? ink : accent;
      s +=
        '<polyline stroke="' +
        color +
        '" fill="none" stroke-width="1.6" points="' +
        d.rows.map((r) => xx(r[k]) + "," + yy(r[k + 1])).join(" ") +
        '"/>';
      const x = xx(d.rows[i][k]),
        y = yy(d.rows[i][k + 1]);
      s +=
        dot(x, y, k === 2 ? 9 : 7, color) +
        label(x, y - 14, k === 2 ? "A" : "B");
    }
    s += label(
      280,
      272,
      "Year " +
        fmt(u) +
        "   ·   Separation " +
        fmt(v) +
        " AU   ·   + Centre of mass",
    );
  }
  if (d.visual === "spherical") {
    const [x, f, image, mag] = d.rows[i],
      finite = Number.isFinite(image);
    const scale = 224 / Math.max(x, Math.abs(f), finite ? Math.abs(image) : 0);
    const xm = 280,
      xo = xm - x * scale,
      xi = finite ? xm - image * scale : 0,
      h = 85 / Math.max(1, finite ? Math.abs(mag) : 1);
    const arrow = (x, y, c) =>
      line(x, 145, x, y, c, 3) +
      line(x, y, x - 5, y + Math.sign(145 - y) * 7, c, 2) +
      line(x, y, x + 5, y + Math.sign(145 - y) * 7, c, 2);
    alt =
      "Object " +
      fmt(x) +
      " cm. " +
      (finite
        ? "Image " + fmt(image) + " cm. Magnification " + fmt(mag)
        : "No finite image.");
    s =
      label(280, 22, f > 0 ? "Concave mirror" : "Convex mirror") +
      line(17, 145, 543, 145, grid) +
      line(xm, 42, xm, 248, ink, 3) +
      dot(xm - f * scale, 145, 4, ink) +
      label(xm - f * scale, 163, "F") +
      arrow(xo, 145 - h, ink);
    if (finite) {
      s +=
        line(xo, 145 - h, xm, 145 - h, accent) +
        line(xo, 145 - h, xm, 145, accent);
      // In virtual cases distinguish backward extensions from reflected light.
      if (image < 0) {
        s +=
          line(xm, 145 - h, xm - (xi - xm), 145 - 2 * h + mag * h, accent) +
          line(xm, 145, xm - (xi - xm), 145 + mag * h, accent) +
          '<g stroke-dasharray="4 3">';
      }
      s +=
        line(xm, 145, xi, 145 - mag * h, accent) +
        line(xm, 145 - h, xi, 145 - mag * h, accent);
      if (image < 0) s += "</g>";
      s += arrow(xi, 145 - mag * h, accent);
    }
    s += label(280, 272, alt);
  }
  if (["binary-tree", "binary-search-tree", "binary-heap"].includes(d.visual)) {
    const steps = d.frames[i],
      traversal = d.visual === "binary-tree",
      nodes = traversal ? d.input.map((x, j) => [j, x]) : steps.rows;
    const keys = nodes.map(([key]) =>
      d.visual === "binary-search-tree"
        ? key
        : "R" +
          (key + 1).toString(2).slice(1).replace(/0/g, "L").replace(/1/g, "R"),
    );
    let order = [];
    function inorder(k) {
      if (!keys.includes(k)) return;
      inorder(k + "L");
      order.push(k);
      inorder(k + "R");
    }
    inorder("R");
    const depth = Math.max(...keys.map((x) => x.length)),
      r = Math.min(19, 480 / keys.length, 115 / Math.min(depth, 8));
    const coords = keys.map((k) => [
      280 +
        (order.indexOf(k) - (order.length - 1) / 2) *
          Math.min(79, 506 / order.length),
      35 + Math.min(63, 203 / Math.max(1, depth - 1)) * (k.length - 1),
    ]);
    for (let j = 1; j < nodes.length; j++) {
      const parent = keys.indexOf(keys[j].slice(0, -1));
      s += line(...coords[parent], ...coords[j], grid, 2.4);
    }
    const active = traversal ? steps.active : nodes.length - 1;
    nodes.forEach(([, value], j) => {
      let [x, y] = coords[j],
        here = j === active;
      if (here) s += dot(x, y, r + 4, paper, accent);
      const visited =
        traversal && d.frames.slice(0, i).some((f) => f.active === j);
      s +=
        dot(
          x,
          y,
          r,
          here ? accent : visited ? grid : paper,
          here ? accent : ink,
        ) +
        label(
          x,
          y + r * 0.29,
          value,
          "middle",
          Math.min(14, ((r * 1.44) / Math.max(1, String(value).length)) * 1.45),
          here ? paper : ink,
        );
    });
    const detail = traversal
      ? "Preorder visit " + (i + 1) + " · array index " + active
      : d.visual === "binary-heap"
        ? "Maximum at root · " + nodes[0][1]
        : "Insert " +
          nodes[active][1] +
          " · depth " +
          (keys[active].length - 1);
    alt = "Step " + (i + 1) + ". " + detail + ". " + steps.label;
    s += label(280, 277, detail, "middle", 14);
  }
  if (["linked-list", "queue", "stack"].includes(d.visual)) {
    const f = d.frames[i],
      nodes = f.rows,
      n = nodes.length;
    alt =
      "Step " +
      (i + 1) +
      ". " +
      f.label +
      ". " +
      nodes.map((x) => x[1]).join(", ");
    let rowCount = Math.ceil(n / 6),
      y0 = 136 - 30 * (rowCount - 1);
    for (let j = 0; j < n; j++) {
      let row = Math.floor(j / 6),
        col = j % 6,
        x = 65 + 86 * (row % 2 ? 5 - col : col),
        y = y0 + row * 60;
      const active = d.visual === "queue" ? j === 0 : j === n - 1;
      s +=
        '<rect x="' +
        (x - 30) +
        '" y="' +
        (y - 18) +
        '" width="60" height="36" rx="6" fill="' +
        (active ? accent : paper) +
        '" stroke="' +
        ink +
        '"/>' +
        label(x, y + 5, nodes[j][1], "middle", 14, active ? paper : ink);
      if (j < n - 1)
        s += label(
          x + (col === 5 ? 0 : row % 2 ? -43 : 43),
          y + (col === 5 ? 35 : 6),
          col === 5 ? "↓" : row % 2 ? "←" : "→",
          "middle",
          18,
        );
    }
    s += label(
      280,
      278,
      d.visual === "queue"
        ? "Front · " + nodes[0][1]
        : d.visual === "stack"
          ? "Top · " + nodes.at(-1)[1]
          : "Tail · " + nodes.at(-1)[1] + " → null",
    );
  }

  if (d.visual === "mirror") {
    const r = (u * Math.PI) / 180,
      w = 152 * Math.sin(r),
      h = 152 * Math.cos(r);
    alt =
      "Plane mirror. Both rays make " + fmt(u) + " degrees with the normal.";
    s +=
      line(55, 218, 505, 218, ink, 4) +
      line(280, 218, 280, 26, grid, 2) +
      label(282, 18, "Normal");
    for (const sign of [-1, 1]) {
      const x = 280 + sign * w,
        y = 218 - h;
      s += line(280, 218, x, y, accent, 3);
      const dx = sign * w,
        dy = -h,
        t = sign === 1 ? 0.65 : 0.45;
      for (const a of [-1, 1])
        s += line(
          280 + t * dx,
          218 + t * dy,
          280 + (t - sign * 0.09) * dx + a * 0.045 * dy,
          218 + (t - sign * 0.09) * dy - a * 0.045 * dx,
          accent,
          3,
        );
    }
    s +=
      label(130, 248, "Incident · " + fmt(u) + "°") +
      label(430, 248, "Reflected · " + fmt(v) + "°");
  }
  if (d.visual === "ions") {
    let [, net, p, n] = d.rows[i];
    alt = p + " cations and " + n + " anions, net charge " + net;
    for (let j = 0; j < p + n; j++) {
      let cx = 280 + 80 * (j - (p + n - 1) / 2);
      s +=
        dot(cx, 130, 32, j < p ? accent : ink) +
        label(cx, 136, j < p ? "+" + d.a : "−" + d.b, "middle", 18, paper);
    }
    if (!i) s += label(280, 122, "Step to add the first ion");
    s += label(280, 233, "Net charge · " + net + " e");
  }
  if (d.visual === "cell") {
    let [, , part, role] = d.rows[i];
    alt = part + ". " + role;
    const fill = (j) => (j === i ? accent : grid);
    const boxes = d.plant;
    if (boxes)
      s +=
        '<rect x="79" y="14" width="402" height="203" rx="28" stroke="' +
        fill(4) +
        '" stroke-width="9" fill="none"/>';
    s +=
      '<rect x="90" y="24" width="380" height="184" rx="' +
      (boxes ? 22 : 91) +
      '" stroke="' +
      fill(1) +
      '" stroke-width="6" fill="' +
      (i === 3 ? grid : paper) +
      '"/>';
    if (boxes)
      s +=
        '<rect x="252" y="49" width="189" height="126" rx="25" fill="' +
        fill(6) +
        '"/>';
    s += dot(183, 110, 40, fill(0), ink) + dot(180, 112, 12, ink);
    s +=
      '<ellipse cx="250" cy="176" rx="35" ry="13" fill="' +
      fill(2) +
      '" stroke="' +
      ink +
      '"/><path d="M222 176l8 -6 8 12 8 -12 8 12 9 -12 8 6" stroke="' +
      ink +
      '" fill="none"/>';
    if (boxes)
      s +=
        '<ellipse cx="223" cy="48" rx="29" ry="12" stroke="' +
        ink +
        '" fill="' +
        fill(5) +
        '"/>';
    const [x, y] = [
      [183, 110],
      [280, 24],
      [250, 176],
      [305, 191],
      [455, 15],
      [223, 48],
      [350, 120],
    ][i];
    s +=
      line(x, y, 474, 221, ink, 1.5) +
      dot(x, y, 5, accent, ink) +
      label(280, 242, part, "middle", 16) +
      label(280, 269, role);
  }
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
  if (d.visual === "shells") {
    const counts = d.shells.map(() => 0);
    for (const [key, n] of d.rows.slice(0, i + 1)) counts[+key[0] - 1] += n;
    alt =
      "Z " +
      d.z +
      ". Through " +
      u +
      ", shell populations " +
      counts.join(", ") +
      ".";
    s +=
      dot(178, 143, 19, accent) +
      label(178, 147, "+" + d.z, "middle", 12, paper);
    counts.forEach((n, j) => {
      const radius = 35 + 16 * j;
      s += dot(178, 143, radius, "none", grid);
      for (let t = 0; t < n; t++) {
        const a = (2 * Math.PI * t) / n + j;
        s += dot(
          178 + radius * Math.cos(a),
          143 + radius * Math.sin(a),
          4.6,
          j === +u[0] - 1 ? "#df762a" : accent,
        );
      }
      s +=
        label(364, 62 + j * 27, "Shell " + (j + 1), "start") +
        label(494, 62 + j * 27, n + " / " + d.shells[j], "end");
    });
    s +=
      label(364, 32, "Through " + u, "start", 17) +
      label(364, 268, d.rows[i][3] + " of " + d.z + " counted", "start");
  }
  if (d.visual === "bonds") {
    alt =
      d.stats.Material +
      " · " +
      u +
      " units, " +
      d.rows[i][2] +
      " shared pairs and " +
      d.rows[i][3] +
      " pooled electrons.";
    for (let n = 0; n < u; n++) {
      const x = 98 + (n % 3) * 182,
        y = 86 + 105 * Math.floor(n / 3);
      if (d.metal) {
        s +=
          dot(x, y, 24, accent) +
          label(x, y + 5, d.symbol + " " + d.k + "+", "middle", 14, paper);
      } else {
        for (const offset of [-54, 54])
          s +=
            dot(x + offset, y, 23, accent) +
            label(x + offset, y + 5, d.symbol, "middle", 16, paper);
        for (let k = 0; k < d.k; k++) {
          const lineY = y + (k - (d.k - 1) / 2) * 15;
          s +=
            line(x - 30, lineY, x + 30, lineY, ink, 1.5) +
            dot(x - 6, lineY, 5, "#df762a") +
            dot(x + 6, lineY, 5, "#df762a");
        }
      }
    }
    if (d.metal) {
      const sites = [
        [56, 40],
        [230, 64],
        [424, 37],
        [174, 114],
        [344, 141],
        [515, 115],
        [52, 147],
        [223, 198],
        [388, 215],
        [136, 224],
        [315, 55],
        [460, 135],
        [135, 132],
        [400, 94],
        [287, 157],
        [33, 187],
        [521, 206],
        [205, 31],
      ];
      for (const pos of sites.slice(0, d.rows[i][3]))
        s += dot(...pos, 6, "#df762a");
    }
    s += label(
      280,
      266,
      d.metal
        ? "Common pool · " + d.rows[i][3] + " valence electrons"
        : "Shared pairs · " + d.rows[i][2],
    );
  }
  if (d.visual === "nodal") {
    const row = d.rows[i],
      pos = {};
    d.nodes.forEach((n, j) => {
      const angle = (2 * Math.PI * j) / d.nodes.length;
      pos[n] = [166 + 120 * Math.cos(angle), 141 + 104 * Math.sin(angle)];
    });
    alt =
      "At " +
      fmt(u) +
      " V, source current " +
      fmt(v) +
      " mA. " +
      d.nodes
        .map((n, j) => "Node " + n + " at " + fmt(row[2 + j]) + " V")
        .join(". ") +
      ".";
    s += label(326, 18, "Branch · Ω · mA", "start", 13);
    for (const [j, [a, b, r]] of d.edges.entries()) {
      const ma = row[2 + d.nodes.length + j],
        y = 36 + j * 15;
      s += line(...pos[a], ...pos[b], accent, 2);
      s +=
        label(326, y, a + "→" + b, "start", 12) +
        label(433, y, r, "end", 12) +
        label(541, y, fmt(ma), "end", 12);
    }
    for (const [j, n] of d.nodes.entries()) {
      const [x, y] = pos[n];
      s +=
        dot(x, y, 19, paper, accent) +
        label(x, y - 2, n, "middle", 13) +
        label(x, y + 10, fmt(row[2 + j]) + "V", "middle", 9);
    }
    s += label(166, 281, "Total · " + fmt(v) + " mA");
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
