import re, math
import periodictable as pt


def parse(formula):
    if not re.fullmatch(r"[A-Za-z0-9()]{1,90}", formula):
        raise ValueError
    stack = [{}]
    i = 0
    while i < len(formula):
        if formula[i] == "(":
            stack.append({})
            i += 1
            continue
        if formula[i] == ")":
            values = stack.pop()
            if not values or not stack:
                raise ValueError
            i += 1
        else:
            match = re.match("[A-Z][a-z]?", formula[i:])
            if not match:
                raise ValueError
            name = match[0]
            i += len(name)
            if not getattr(pt, name).number:
                raise ValueError
            values = {name: 1}
        count = re.match("[0-9]+", formula[i:])
        n = int(count[0]) if count else 1
        if not 1 <= n <= 9999:
            raise ValueError
        if count:
            i += len(count[0])
        for k, v in values.items():
            stack[-1][k] = stack[-1].get(k, 0) + v * n
    if len(stack) != 1 or max(stack[0].values()) > 1000000:
        raise ValueError
    return stack[0]


def compute(d):
    text = d["formula"].replace(" ", "").replace("→", "->")
    if "->" not in text:
        if d["mode"] != "mass":
            raise ValueError
        items = parse(text)
        rows = [[k, v, getattr(pt, k).mass * v] for k, v in items.items()]
        return dict(
            rows=rows,
            result=f"{sum(x[2] for x in rows):.6g} g/mol",
            labels=["Element", "Count", "Contribution (g/mol)"],
        )
    if d["mode"] != "balance":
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
    coeff = [int(x * scale) for x in space[0]]
    if min(coeff) <= 0 or max(coeff) > 1000000:
        raise ValueError
    terms = [(str(c) if c != 1 else "") + f for f, c in zip(a + b, coeff)]
    return dict(
        result=" + ".join(terms[: len(a)]) + " → " + " + ".join(terms[len(a) :]),
        labels=["Element", "Reactant atoms", "Product atoms"],
        rows=[
            [
                k,
                sum(coeff[i] * objs[i].get(k, 0) for i in range(len(a))),
                sum(coeff[i] * objs[i].get(k, 0) for i in range(len(a), len(objs))),
            ]
            for k in elements
        ],
    )
