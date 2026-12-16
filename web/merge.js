// JSONB and JavaScript can return the same object with different key order.
// Array order still matters for sources and slides.
export function sameRecord(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameRecord(a[k], b[k]))
  );
}

// Merge independent fields. Never guess when a deletion competes with an edit.
export function mergeMetadata(base, local, remote) {
  const equal = sameRecord;
  const object = (v) => v && typeof v === "object" && !Array.isArray(v);
  function merge(before, ours, theirs, path) {
    if (equal(before, ours) || equal(ours, theirs)) return theirs;
    if (equal(before, theirs)) return ours;
    if (path === "refs" && [before, ours, theirs].every(Array.isArray)) {
      const index = (list) => {
        const map = new Map(list.map((x) => [x?.id, x]));
        if (
          map.size !== list.length ||
          [...map.keys()].some((id) => typeof id !== "string" || !id)
        )
          throw Error(path);
        return map;
      };
      const [old, left, right] = [before, ours, theirs].map(index);
      // Canonical server order, then unpublished local additions.
      return [...new Set([...right.keys(), ...left.keys()])]
        .map((id) =>
          merge(old.get(id), left.get(id), right.get(id), "reference"),
        )
        .filter(Boolean);
    }
    if (
      object(ours) &&
      object(theirs) &&
      (before === undefined || object(before))
    ) {
      let result = [];
      for (const key of new Set([
        ...Object.keys(theirs),
        ...Object.keys(ours),
      ])) {
        if (["__proto__", "constructor", "prototype"].includes(key))
          throw Error("metadata");
        const value = merge(
          before?.[key],
          ours[key],
          theirs[key],
          path ? path + "." + key : key,
        );
        if (value !== undefined) result.push([key, value]);
      }
      return Object.fromEntries(result);
    }
    throw Error(path);
  }
  return merge(base, local, { ...base, ...remote }, "");
}
