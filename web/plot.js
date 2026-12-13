import { parse } from "mathjs";
export function sample(expr, a, b) {
  if (
    !expr.trim() ||
    expr.length > 128 ||
    !(a < b) ||
    Math.max(Math.abs(a), Math.abs(b)) > 1e5
  )
    throw Error("Use a short expression and an increasing interval.");
  let root = parse(expr);
  root.traverse((n) => {
    if (!(
      n.isConstantNode ||
      n.isParenthesisNode ||
      (n.isSymbolNode &&
        [
          "x",
          "pi",
          "e",
          "log",
          "sqrt",
          "abs",
          "sin",
          "cos",
          "tan",
          "exp",
        ].includes(n.name)) ||
      (n.isOperatorNode && ["+", "-", "*", "/", "^"].includes(n.op)) ||
      (n.isFunctionNode &&
        n.args.length === 1 &&
        ["log", "sqrt", "abs", "sin", "cos", "tan", "exp"].includes(n.name))
    ))
      throw Error(
        "Use arithmetic, x, pi, e, log, sqrt, abs, sin, cos, tan or exp.",
      );
  });
  let f = root.compile(),
    h = (b - a) / 400,
    rows = [],
    area = 0;
  for (let i = 0; i <= 400; i++) {
    let x = a + i * h,
      y = f.evaluate({ x });
    if (!Number.isFinite(y) || Math.abs(y) > 1e12)
      throw Error("Outside real plotting range.");
    rows.push([x, y]);
    if (i) area += (h * (rows[i - 1][1] + y)) / 2;
  }
  return {
    rows,
    labels: ["x", expr],
    stats: {
      "Signed area ≈": +area.toPrecision(5),
      "Midpoint slope ≈": +(
        (rows[201][1] - rows[199][1]) /
        (2 * h)
      ).toPrecision(5),
    },
  };
}
