"""Local lab diagnostics, not field Web Vitals."""

from browser import *
import statistics

paths = [
    "/",
    "/simulations/",
    "/tools/",
    "/templates/",
    "/simulations/projectile-motion/",
    "/tools/academic-report-maker/",
    "/tools/assignment-requirement-checker/",
    "/tools/academic-presentation/",
    "/tools/citation-generator/",
    "/tools/academic-rubric-calculator/",
    "/tools/function-plotter/",
    "/tools/chemical-equation-balancer/",
    "/pricing/",
    "/account/",
    "/contact/",
    "/tools/periodic-table/",
    "/templates/research-paper/",
    "/simulations/dc-circuit-builder/",
    "/simulations/molecular-geometry/",
    "/simulations/complex-plane/",
    "/simulations/hr-diagram/",
    "/simulations/boolean-truth-table/",
    "/simulations/cell-structure/",
    "/simulations/ionic-bond/",
    "/simulations/light-reflection/",
    "/simulations/binary-tree/",
]
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page()
    setup(p)
    p.add_init_script("""
 window.lab={lcp:0,cls:0,events:[]}
 new PerformanceObserver(l=>l.getEntries().forEach(x=>lab.lcp=x.startTime)).observe({type:'largest-contentful-paint',buffered:true})
 new PerformanceObserver(l=>l.getEntries().forEach(x=>{if(!x.hadRecentInput)lab.cls+=x.value})).observe({type:'layout-shift',buffered:true})
 new PerformanceObserver(l=>l.getEntries().forEach(x=>{if(x.interactionId)lab.events.push(x.duration)})).observe({type:'event',durationThreshold:16,buffered:true})
 """)
    results = []
    for width, height in [(1366, 900), (768, 1024), (390, 844)]:
        p.set_viewport_size({"width": width, "height": height})
        for j, path in enumerate(paths):
            go(p, path)
            p.wait_for_timeout(150)
            if path == "/tools/chemical-equation-balancer/":
                p.wait_for_selector("#result h2")
            if path == "/tools/function-plotter/":
                p.wait_for_selector("#result svg")
            if path == "/":
                p.wait_for_selector("#plot svg")
            if path == "/templates/research-paper/":
                p.wait_for_selector(".tiptap")
            if width in (1366, 390):
                p.evaluate(
                    Path("node_modules/axe-core/axe.min.js").read_text() + "\n;void 0;"
                )
            for theme in ["light", "dark"]:
                if p.evaluate("document.documentElement.dataset.theme") != theme:
                    p.click("#theme")
                p.wait_for_timeout(85)
                overflow = p.evaluate("document.documentElement.scrollWidth-innerWidth")
                p.screenshot(path=out / f"v-{width}-{j}-{theme}.png")
                result = dict(path=path, width=width, theme=theme, overflow=overflow)
                if width in (1366, 390):
                    result["axe"] = p.evaluate(
                        """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.impact,v.nodes.slice(0,3).map(n=>n.target)])"""
                    )
                results.append(result)
                if overflow or result.get("axe"):
                    print(result)
            p.click("#theme")
            if j == 0:
                p.keyboard.press("Control+k")
                p.wait_for_selector("dialog input")
                p.keyboard.press("Escape")
                p.locator("dialog").wait_for(state="hidden")
                p.focus("#p0")
                before = p.inner_text("#stats")
                p.keyboard.press("ArrowRight")
                assert before != p.inner_text("#stats")
                p.click("#play")
                p.wait_for_timeout(320)
                p.click("#play")
                result["lab"] = p.evaluate("lab")
                print(width, result["lab"])
    (out / "audit.json").write_text(
        json.dumps({"checks": results, "errors": errors}, indent=2)
    )
    print(len(results), "views", errors)
    assert not errors
    assert all(x["overflow"] == 0 and not x.get("axe") for x in results)
