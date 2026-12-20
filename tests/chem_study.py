"""Compare elements, review atom counts and carry the evidence into reports."""
import csv
from playwright.sync_api import expect


def exercise(browser, setup, go):
    p = browser.new_page(viewport={"width": 390, "height": 844})
    setup(p)
    p.set_default_timeout(15000)

    def download(button):
        with p.expect_download() as request:
            p.click(button)
        with request.value.path().open(encoding="utf-8-sig", newline="") as f:
            return list(csv.reader(f))

    go(p, "/tools/periodic-table/")
    expect(p.locator(".atomTile")).to_have_count(118)
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.fill("#find", "Na")
    expect(p.locator("#atom h2")).to_contain_text("sodium")
    p.click("#compareAtom")
    p.fill("#find", "17")
    expect(p.locator("#atom table")).to_contain_text("chlorine")
    p.click("#allAtoms")
    expect(p.locator(".atomTile[aria-pressed=true]")).to_have_attribute("data-n", "17")
    rows = download("#atomCSV")
    assert rows[1][1:4] == ["11", "3", "1"] and rows[2][1:4] == ["17", "3", "17"]
    p.click("#atomReport")
    expect(p.locator(".tiptap table")).to_contain_text("sodium")
    expect(p.locator(".tiptap table")).to_contain_text("chlorine")
    go(p, "/tools/chemical-equation-balancer/")
    expect(p.locator("#result h2")).to_contain_text("4Fe")
    rows = download("#csv")
    assert ["Fe", "4", "4", "1", "2"] in rows and ["O", "6", "6", "2", "3"] in rows
    p.fill("[name=formula]", "H₂ + O₂ → H₂O")
    expect(p.locator("#csv")).to_be_disabled()
    p.click("#run")
    expect(p.locator("#result h2")).to_have_text("2H2 + O2 → 2H2O")
    p.click("#send")
    expect(p.locator(".tiptap table")).to_contain_text("Before · right")
    expect(p.locator(".tiptap")).to_contain_text("2H2 + O2 → 2H2O")
    go(p, "/tools/molar-mass-calculator/")
    p.fill("[name=formula]", "CuSO₄·5H₂O")
    p.click("#run")
    expect(p.locator("#result h2")).to_have_text("249.677 g/mol")
    rows = download("#csv")
    header = next(i for i, row in enumerate(rows) if "Mass (%)" in row)
    contributions = rows[header + 1:]
    assert len(contributions) == 4
    assert {k: int(count) for k, count, *_ in contributions} == {"Cu": 1, "S": 1, "O": 9, "H": 10}
    assert abs(sum(float(row[3]) for row in contributions) - 100) < 1e-8
    p.click("#send")
    expect(p.locator(".tiptap table")).to_contain_text("Mass (%)")
    expect(p.locator(".tiptap")).to_contain_text("249.677 g/mol")
    p.close()
    print("PASS mobile element comparison, CSV provenance, hydrate mass and balanced report tables")
