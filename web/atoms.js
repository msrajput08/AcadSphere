const order = "1s 2s 2p 3s 3p 4s 3d 4p 5s 4d 5p 6s 4f 5d 6p 7s 5f 6d 7p".split(
  " ",
);
const capacity = { s: 2, p: 6, d: 10, f: 14 };
// Relative to simple diagonal filling. Tabulated neutral ground states
// through No. Lr uses the 7p assignment. Later elements are a model only.
const shifts = {
  24: ["4s", "3d"],
  29: ["4s", "3d"],
  41: ["5s", "4d"],
  42: ["5s", "4d"],
  44: ["5s", "4d"],
  45: ["5s", "4d"],
  46: ["5s", "4d", 2],
  47: ["5s", "4d"],
  57: ["4f", "5d"],
  58: ["4f", "5d"],
  64: ["4f", "5d"],
  78: ["6s", "5d"],
  79: ["6s", "5d"],
  89: ["5f", "6d"],
  90: ["5f", "6d", 2],
  91: ["5f", "6d"],
  92: ["5f", "6d"],
  93: ["5f", "6d"],
  96: ["5f", "6d"],
  103: ["6d", "7p"],
};
export function structure(z) {
  if (!Number.isInteger(z) || z < 1 || z > 118)
    throw Error("Use an atomic number from 1 to 118.");
  const shells = Array(7).fill(0),
    counts = {};
  let left = z;
  for (const key of order) {
    const n = Math.min(capacity[key[1]], left);
    counts[key] = n;
    left -= n;
  }
  if (shifts[z]) {
    const [source, target, n = 1] = shifts[z];
    counts[source] -= n;
    counts[target] += n;
  }
  const rows = [],
    terms = [];
  let total = 0;
  for (const key of order) {
    const n = counts[key];
    if (!n) continue;
    shells[Number(key[0]) - 1] += n;
    total += n;
    terms.push(key + String(n).replace(/\d/g, (i) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[i]));
    rows.push([key, n, capacity[key[1]], total, z - total]);
  }
  return {
    visual: "shells",
    rows,
    z,
    shells: shells.filter(Boolean),
    labels: ["Subshell", "Electrons", "Capacity", "Counted", "Remaining"],
    stats: {
      "Shell populations": shells.filter(Boolean).join(" · "),
      Configuration: terms.join(" "),
      Basis:
        z > 103
          ? "Diagonal filling estimate only"
          : z === 103
            ? "7p assignment"
            : "Neutral atom",
    },
  };
}

const bonds = [
  ["H₂", "H", 1, "shared"],
  ["O₂", "O", 2, "shared"],
  ["N₂", "N", 3, "shared"],
  ["Na", "Na", 1, "pooled"],
  ["Mg", "Mg", 2, "pooled"],
  ["Al", "Al", 3, "pooled"],
];
export const choices = bonds.map(
  ([name, , , mode]) =>
    name + " · " + (mode === "shared" ? "covalent" : "metallic"),
);
export function bonding(index, count) {
  if (
    !Number.isInteger(index) ||
    !bonds[index] ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 6
  )
    throw Error("Choose a material and 1–6 units.");
  const [name, symbol, k, mode] = bonds[index],
    metal = mode === "pooled";
  const rows = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return [
      n,
      metal ? n : 2 * n,
      metal ? 0 : k * n,
      metal ? k * n : 0,
      metal ? k * n : 2 * k * n,
    ];
  });
  return {
    visual: "bonds",
    rows,
    metal,
    symbol,
    k,
    labels: [
      "Units",
      "Atoms",
      "Shared pairs",
      "Pool electrons",
      "Electrons shown",
    ],
    stats: {
      Material: name,
      Model: metal ? "Delocalized valence electrons" : "Localized shared pairs",
      [metal ? "Electrons contributed per atom" : "Bond order"]: k,
    },
  };
}
