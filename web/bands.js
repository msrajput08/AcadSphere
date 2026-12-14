// Inclusive integer ranges are opt-in. Free text rubrics stay free text.
export function bands(text, max) {
  if (!Number.isInteger(max) || max < 1 || max > 10000)
    throw Error("Whole-mark levels require an integer maximum.");
  const entries = text
    .split(/[·;\n]/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (entries.length < 2 || entries.length > 12)
    throw Error("Provide 2 to 12 levels, separated by · or semicolons.");
  let cursor = 0;
  const result = entries.map((part) => {
    const match = /^(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?\s+(.{1,120})$/u.exec(
      part,
    );
    if (!match)
      throw Error(
        "Write each range and its description, such as 0–3 Needs work.",
      );
    const min = +match[1],
      upper = +(match[2] ?? match[1]);
    if (min !== cursor || upper < min || upper > max)
      throw Error(
        "Ranges must cover 0 through the maximum without overlaps or gaps.",
      );
    cursor = upper + 1;
    return { min, max: upper, label: match[3].trim() };
  });
  if (cursor !== max + 1)
    throw Error("The final range must reach the maximum score.");
  return result;
}
export function achievement(criterion, score) {
  return (
    criterion.bands?.find(
      (b) => Number.isInteger(score) && score >= b.min && score <= b.max,
    )?.label || ""
  );
}
