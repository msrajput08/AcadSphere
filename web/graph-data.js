// Parse whole cells, never coerce a blank observation to zero.
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function number(raw) {
  const s = String(raw ?? "").trim();
  if (!decimal.test(s)) return NaN;
  const n = Number(s);
  return Math.abs(n) <= 1e12 ? n : NaN;
}

export function inspectColumns(rows) {
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (width < 2 || width > 50) throw Error("Choose a table with 2–50 columns.");
  const candidates = Array.from({ length: width }, (_, i) => i).filter((i) =>
    Number.isFinite(number(rows[1]?.[i])),
  );
  const [x, y] = candidates.length >= 2 ? candidates : [0, 1];
  // Only propose a header when both selected cells look textual.
  const header = [x, y].every(
    (i) => /\p{L}/u.test(rows[0][i] ?? "") && !decimal.test(rows[0][i].trim()),
  );
  return { width, x, y, header };
}

export function series(rows, x = 0, y = 1, header = false) {
  if (x === y) throw Error("Select different columns for each axis.");
  const start = header ? 1 : 0;
  if (rows.length - start < 2 || rows.length - start > 1000)
    throw Error("Provide 2–1000 pairs of observations.");
  return rows.slice(start).map((row, i) =>
    [x, y].map((col) => {
      const value = number(row[col]);
      if (!Number.isFinite(value))
        throw Error(
          "Row " +
            (i + start + 1) +
            ", column " +
            (col + 1) +
            " needs a number between −10¹² and 10¹².",
        );
      return value;
    }),
  );
}

export function graphData(pairs, x, y) {
  const labels = [x.trim(), y.trim()];
  if (labels.some((s) => !s)) throw Error("Give both axes a label.");
  if (labels[0].length > 48 || labels[1].length > 34)
    throw Error("Use up to 48 characters horizontally and 34 vertically.");
  const lines = pairs.replace(/\s+$/, "").split(/\r?\n/);
  const cells = lines.map((r, i) => {
    const parts = r.split(",");
    if (parts.length !== 2)
      throw Error(
        "Row " + (i + 1) + " needs exactly two values separated by a comma.",
      );
    return parts;
  });
  return { rows: series(cells), labels };
}
