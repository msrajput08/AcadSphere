"""Synthetic measurements on loopback. Exercise a cold mobile visit, never a live service."""

from browser import *

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    samples = []
    for i in range(3):
        p = b.new_page(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            device_scale_factor=2,
        )
        setup(p)
        c = p.context.new_cdp_session(p)
        c.send("Network.enable")
        c.send("Network.setCacheDisabled", {"cacheDisabled": True})
        c.send(
            "Network.emulateNetworkConditions",
            {
                "offline": False,
                "latency": 150,
                "downloadThroughput": 200000,
                "uploadThroughput": 93750,
                "connectionType": "cellular4g",
            },
        )
        c.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        p.add_init_script("""window.m={lcp:0,cls:0,events:[],timings:[]}
        new PerformanceObserver(l=>l.getEntries().forEach(e=>m.lcp=e.startTime)).observe({type:'largest-contentful-paint',buffered:true})
        new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)m.cls+=e.value})).observe({type:'layout-shift',buffered:true})
        new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(e.interactionId){
          m.events.push(e.duration);
          const ms=x=>Math.max(0,Math.round(x));
          m.timings.push({
           type:e.name,
           target:e.target?.closest?.('button')?.id || (e.target?.closest?.('dialog')?'dialog':'page'),
           duration:e.duration,
           inputDelay:ms(e.processingStart-e.startTime),
           handler:ms(e.processingEnd-e.processingStart),
           presentation:ms(e.startTime+e.duration-e.processingEnd)
          })
        }})).observe({type:'event',durationThreshold:16,buffered:true})""")
        p.goto(base + "/", wait_until="networkidle", timeout=65000)
        p.wait_for_selector("#app[data-state=ready] #plot svg", timeout=45000)
        p.evaluate("document.fonts.ready")
        p.wait_for_timeout(850)
        p.tap("#play")
        p.wait_for_timeout(410)
        p.tap("#play")
        p.tap("#search")
        p.wait_for_selector("dialog input")
        p.keyboard.press("Escape")
        p.wait_for_timeout(430)
        sample = p.evaluate("window.m")
        assert sample["lcp"] > 0
        assert len(sample["timings"]) == len(sample["events"])
        samples.append(sample)
        print(
            i + 1,
            sample["lcp"],
            round(sample["cls"], 5),
            max(sample["events"] or [0]),
            flush=True,
        )
        p.context.close()
    assert not errors, errors
    (out / "mobile.json").write_text(
        json.dumps({"version": b.version, "samples": samples}, indent=2) + "\n"
    )
