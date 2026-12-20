"""Bounded educational calculations for neutral, non-isotopic formula units."""

import math
import re

import periodictable as pt

ELEMENTS = {element.symbol: element for element in pt.elements if element.number}
SUBSCRIPTS = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")
COUNT = re.compile(r"[1-9][0-9]{0,3}")
SYMBOL = re.compile(r"[A-Z][a-z]?")


def _merge(target, source, multiplier):
    for symbol, count in source.items():
        target[symbol] = target.get(symbol, 0) + count * multiplier
        if target[symbol] > 1_000_000:
            raise ValueError


def _group(formula):
    # Track the expected closing delimiter independently at every nesting level.
    stack = [("", {})]
    i = 0
    while i < len(formula):
        ch = formula[i]
        if ch in "([":
            stack.append((")" if ch == "(" else "]", {}))
            i += 1
            continue
        if ch in ")]":
            closing, values = stack.pop()
            if ch != closing or not values:
                raise ValueError
            i += 1
        else:
            match = SYMBOL.match(formula, i)
            if not match or match[0] not in ELEMENTS:
                raise ValueError
            i = match.end()
            values = {match[0]: 1}
        count = COUNT.match(formula, i)
        _merge(stack[-1][1], values, int(count[0]) if count else 1)
        if count:
            i = count.end()
    if len(stack) != 1 or not stack[0][1]:
        raise ValueError
    return stack[0][1]


def parse(formula):
    if not isinstance(formula, str) or not 1 <= len(formula) <= 90:
        raise ValueError
    base, *hydrates = formula.translate(SUBSCRIPTS).split("·")
    items = _group(base)
    # Only a middle dot with water is unambiguous. An ASCII decimal point
    # can instead indicate a fractional occupancy, which is unsupported.
    if hydrates:
        match = re.fullmatch(r"([1-9][0-9]{0,3})?H2O", hydrates[0])
        if len(hydrates) != 1 or not match:
            raise ValueError
        _merge(items, {"H": 2, "O": 1}, int(match[1] or 1))
    return items


def compute(d):
    raw = d["formula"]
    if not isinstance(raw, str) or len(raw) > 1500:
        raise ValueError
    text = re.sub(r"\s+", "", raw.translate(SUBSCRIPTS)).replace("→", "->")
    if d["mode"] == "mass":
        items = parse(text)
        rows = [[k, v, ELEMENTS[k].mass * v] for k, v in items.items()]
        total = math.fsum(x[2] for x in rows)
        return dict(
            formula=text,
            rows=[[*row, 100 * row[2] / total] for row in rows],
            result=f"{total:.6g} g/mol",
            labels=["Element", "Count", "Contribution (g/mol)", "Mass (%)"],
        )
    if d["mode"] != "balance" or text.count("->") != 1:
        raise ValueError
    from sympy import Matrix

    a, b = [x.split("+") for x in text.split("->")]
    if len(a + b) > 16:
        raise ValueError
    objs = list(map(parse, a + b))
    elements = sorted(set().union(*objs))
    space = Matrix(
        [
            [o.get(k, 0) * (1 if j < len(a) else -1) for j, o in enumerate(objs)]
            for k in elements
        ]
    ).nullspace()
    if len(space) != 1:
        raise ValueError
    scale = math.lcm(*(int(x.q) for x in space[0]))
    integers = [int(x * scale) for x in space[0]]
    divisor = math.gcd(*integers)
    coeff = [v // divisor for v in integers]
    if min(coeff) <= 0 or max(coeff) > 1000000:
        raise ValueError
    terms = [(str(c) if c != 1 else "") + f for f, c in zip(a + b, coeff)]
    rows = []
    for symbol in elements:
        raw_counts = [obj.get(symbol, 0) for obj in objs]
        scaled = [v * count for v, count in zip(coeff, raw_counts)]
        left, right = sum(scaled[: len(a)]), sum(scaled[len(a) :])
        if left != right:
            raise ValueError
        rows.append(
            [symbol, left, right, sum(raw_counts[: len(a)]), sum(raw_counts[len(a) :])]
        )
    return dict(
        formula=text,
        result=" + ".join(terms[: len(a)]) + " → " + " + ".join(terms[len(a) :]),
        labels=[
            "Element",
            "Reactant atoms",
            "Product atoms",
            "Before · left",
            "Before · right",
        ],
        rows=rows,
    )
