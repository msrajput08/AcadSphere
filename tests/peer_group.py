"""Independent sessions insert at the same offset before any client publishes."""

import sys
from browser import *
from subprocess import check_output

count = int(os.environ.get("PEERS", "4"))
assert count >= 4
accounts = []
while len(accounts) < count:
    accounts += check_output(
        [os.getenv("DJANGO_PYTHON", sys.executable), "manage.py", "sample_class"],
        text=True,
    ).splitlines()
with sync_playwright() as w:
    browser = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    people = []
    for index, creds in enumerate(accounts[:count]):
        # Every page shares localhost. Respect the auth budget even in
        # larger trials, and start timing only once all editors are online.
        if index % 15 == 0 and count > 15:
            check_output(
                [
                    os.getenv("DJANGO_PYTHON", sys.executable),
                    "tests/quota_window.py",
                    str(min(15, count - index)),
                ]
            )
        _, address, pw = creds.split()
        p = browser.new_page(viewport=dict(width=1100, height=830))
        setup(p)
        go(p, "/account/")
        p.fill("[name=email]", address)
        p.fill("[name=password]", pw)
        p.click("#auth button")
        p.wait_for_url("**/workspace/")
        people.append(p)
    a = people[0]
    go(a, "/tools/academic-report-maker/?new=1")
    a.locator(".tiptap").click()
    a.keyboard.type("Experiment")
    a.click("#save")
    a.wait_for_selector("#saved:has-text('v1')")
    a.click("#Share2")
    a.select_option("[name=access]", "edit")
    a.click("#shareForm button")
    a.wait_for_selector("#linkResult input")
    link = a.input_value("#linkResult input").removeprefix(base)
    a.click("#X")
    for p in people[1:]:
        go(p, link)
    for p in people:
        p.wait_for_selector("#livePeers:has-text('Editing with')")
        p.evaluate(
            """()=>{window.savedFetch=window.fetch;window.gate=new Promise(r=>window.openGate=r);window.fetch=async(...args)=>{if(String(args[0]).includes('/api/sync'))await window.gate;return window.savedFetch(...args)}}"""
        )
    started = time.monotonic()
    for i, p in enumerate(people):
        p.locator(".tiptap").evaluate(
            "(el,t)=>el.editor.commands.insertContentAt(1,t)", f"[{i}]"
        )
    for p in people:
        p.evaluate("window.openGate()")

    def read(p):
        return p.locator(".tiptap").evaluate("el=>el.editor.getText().trim()")

    expected_length = len("Experiment") + sum(len(f"[{i}]") for i in range(count))
    for _ in range(34):
        state = [read(p) for p in people]
        if len(set(state)) == 1 and len(state[0]) == expected_length:
            break
        p.wait_for_timeout(500)
    assert len(state[0]) == expected_length, state
    assert len(set(state)) == 1
    for i in range(count):
        assert state[0].count(f"[{i}]") == 1
    assert state[0].endswith("Experiment")
    print(
        "Converged",
        count,
        "browsers in",
        round(time.monotonic() - started, 3),
        "seconds including polling",
    )
    p.wait_for_timeout(1000)
    a.reload()
    a.wait_for_selector(".tiptap:has-text('Experiment')")
    assert read(a) == state[0]
    assert not errors, errors
    print(
        f"PASS {count} concurrent inserts at the same position converged, persisted and reloaded"
    )
    # Hold publications again, this time while two independent metadata
    # fields change. Every connected tab and the persisted version must agree.
    writers = people[1:3]
    a.wait_for_selector("#livePeers:has-text('Editing with')")
    for page in writers:
        page.evaluate("()=>{window.gate=new Promise(r=>window.openGate=r)}")
    writers[0].fill("#title", "Lens calibration")
    writers[1].click("#layoutBtn")
    writers[1].fill("#layout [name=margin]", "31")
    writers[1].click("#layout button")
    for page in writers:
        page.evaluate("window.openGate()")

    def check_metadata(page):
        page.wait_for_function(
            """()=>document.querySelector("#title")?.value==="Lens calibration" &&
            Math.abs(parseFloat(document.querySelector(".sheet")?.style.getPropertyValue("--pad"))*2.1 - 31)<0.001""",
            timeout=15000,
        )
        assert read(page) == state[0]

    for page in people:
        check_metadata(page)
    a.reload()
    check_metadata(a)
    assert not errors, errors
    print(f"PASS {count} clients merged title and margins, retained text and reloaded")
