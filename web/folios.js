// Word's PAGE field uses the section's counter and format. NUMPAGES always
// counts sheets, including unnumbered covers.
export function folioNumber(previous, first, section) {
  const start = section?.pageStart;
  return first && Number.isInteger(start) && start >= 0 && start <= 32767
    ? start
    : previous + 1;
}

export function folioLabel(number, format) {
  if (
    !["upperRoman", "lowerRoman"].includes(format) ||
    number < 1 ||
    number > 3999
  )
    return String(number);
  let text = "";
  for (const [value, token] of [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ]) {
    while (number >= value) {
      text += token;
      number -= value;
    }
  }
  return format === "lowerRoman" ? text.toLowerCase() : text;
}
