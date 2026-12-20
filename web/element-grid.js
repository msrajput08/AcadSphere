// Conventional short layout with two detached series. Keep their group open
// instead of assigning all 30 elements to group 3.
export function position(n) {
  if (!Number.isInteger(n) || n < 1 || n > 118)
    throw Error("Unknown atomic number.");
  const starts = [1, 3, 11, 19, 37, 55, 87];
  const period = starts.filter((start) => start <= n).length;
  const slot = n - starts[period - 1] + 1;
  if (period >= 6 && slot >= 3 && slot <= 17)
    return {
      period,
      row: period + 2,
      column: slot,
      series: period === 6 ? "Lanthanoid" : "Actinoid",
    };
  const group =
    period === 1
      ? slot === 1
        ? 1
        : 18
      : slot <= 2
        ? slot
        : period < 4
          ? slot + 10
          : period >= 6
            ? slot - 14
            : slot;
  return { period, group, column: group, row: period };
}

export function matchElements(elements, search) {
  const q = search.trim().toLowerCase();
  if (!q) return elements;
  if (/^\d+$/.test(q)) return elements.filter(([n]) => n === Number(q));
  const matches = elements.filter(([, symbol, name]) =>
    [symbol, name].some((value) => value.toLowerCase().includes(q)),
  );
  return matches.sort(
    (a, b) =>
      Number(b[1].toLowerCase() === q) - Number(a[1].toLowerCase() === q),
  );
}
