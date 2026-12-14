import { fmt } from "./models.js";
const plotColor = "#147360";
export function renderChart(
  { home, slug, page, e },
  rows,
  labels,
  step = 0,
  bars = false,
  exporting = false,
) {
  let w = 560,
    h = home ? 234 : 288,
    l = 52,
    r = 537,
    t = 32,
    b = h - 43,
    ink = exporting ? "#384c47" : "var(--soft)",
    green = exporting ? plotColor : "var(--accent)",
    grid = exporting ? "#d4e1dc" : "var(--grid)";
  let xx = rows.map((a, i) => (bars ? i + 0.5 : a[0])),
    yy = rows.map((a) => a[1]);
  let x0 = bars ? 0 : Math.min(...xx),
    x1 = bars ? rows.length : Math.max(...xx),
    y0 = Math.min(0, ...yy),
    y1 = Math.max(0, ...yy);
  if (y0 === y1) y1++;
  if (x0 === x1) x1++;
  let x = (i) => l + ((r - l) * (xx[i] - x0)) / (x1 - x0),
    y = (z) => b - ((b - t) * (z - y0)) / (y1 - y0),
    str = "";
  const line = (x1, y1, x2, y2, color = grid, attrs = "") =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" ${attrs}/>`;
  const text = (x, y, s, anchor = "middle", color = ink, size = 12) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${e(s)}</text>`;
  for (let i = 0; i <= 8; i++) {
    let px = l + ((r - l) * i) / 8;
    str += line(px, t, px, b);
    if (i % 2 === 0 && !bars)
      str += text(px, b + 17, +(x0 + ((x1 - x0) * i) / 8).toPrecision(3));
  }
  for (let i = 0; i <= 4; i++) {
    let py = b - ((b - t) * i) / 4;
    str += line(l, py, r, py);
    str += text(
      l - 8,
      py + 4,
      +(y0 + ((y1 - y0) * i) / 4).toPrecision(3),
      "end",
    );
  }
  str +=
    text(l, 17, labels[1].slice(0, 34), "start") +
    text((l + r) / 2, h - 4, labels[0].slice(0, 48)) +
    line(l, t, l, b, ink) +
    line(l, y(0), r, y(0), ink);
  if (bars) {
    let width = ((r - l) / rows.length) * 0.68;
    rows.forEach(([label, v], i) => {
      str +=
        `<rect rx="2" x="${x(i) - width / 2}" y="${Math.min(y(0), y(v))}" width="${width}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" fill="${green}"/>` +
        text(x(i), b + 16, String(label).slice(0, 4), "middle", ink, 11);
    });
  } else {
    let path = rows.map((v, i) => x(i) + "," + y(v[1])).join(" ");
    if (slug === "projectile-motion" || page.mode === "function")
      str += `<polygon points="${l},${y(0)} ${path} ${r},${y(0)}" fill="${green}" opacity=".06"/>`;
    str += `<polyline points="${path}" fill="none" stroke="${green}" stroke-width="2.8" stroke-linejoin="round"/>`;
    if (slug === "projectile-motion") {
      let mid = (l + r) / 2;
      str +=
        line(mid, t, mid, b, green, 'stroke-dasharray="4 4"') +
        `<circle cx="${mid}" cy="${t}" r="4" fill="${green}"/>` +
        text(mid, t - 11, "Peak · " + fmt(y1) + " m", "middle", green, 13) +
        line(l, b, l + 68, b, ink) +
        `<circle cx="${r}" cy="${b}" r="4" fill="${green}"/>`;
    }
    if (page.type === "graph" && rows.length < 50)
      str += rows
        .map(
          (a, i) =>
            `<circle cx="${x(i)}" cy="${y(a[1])}" r="4" fill="${green}"/>`,
        )
        .join("");
    str += `<g class="chart-cursor"><circle cx="${x(step)}" cy="${y(yy[step])}" r="13" fill="#ed8845" opacity=".22"/><circle cx="${x(step)}" cy="${y(yy[step])}" r="7" fill="#e87532" stroke="white" stroke-width="2"/></g>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${e(labels.join(" versus "))}" font-family="Arial,sans-serif">${exporting ? '<rect width="100%" height="100%" fill="white"/>' : ""}${str}</svg>`;
}
