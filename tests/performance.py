"""Bounded loopback diagnostics. Use a new local DB, never a customer deployment."""

import json, os, subprocess, sys, statistics
from browser import sync_playwright, go, register, out, errors

python = os.getenv("DJANGO_PYTHON", sys.executable)
assert os.getenv("APP_ENV", "local") == "local" and not os.getenv("PGHOST")
sample = "<h2>Results</h2>" + "".join(
    f"<p>Observation {i}. The readings taken during this interval agree within measurement uncertainty. We report the mean and sample standard deviation for comparison.</p>"
    for i in range(360)
)
facts = {
    "paragraphs": 360,
    "html_utf8_bytes": len(sample.encode()),
    "conditions": "Linux, loopback, Django development server, SQLite, synthetic data, no network throttling.",
}
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    facts["engine"] = b.version
    p = register(b, "student")
    # Exercise actual CSRF and session checks. Keep the same size across 24 files.
    stats = p.evaluate(
        """async html=>{
      async function call(fields){
        const r=await fetch('/api/files',{method:"POST",headers:{'Content-Type':'application/json','X-CSRFToken':document.cookie.match(/csrftoken=([^;]+)/)[1]},body:JSON.stringify(fields)});
        if(!r.ok)throw Error("File request failed "+r.status);
        return await r.json()
      }
      const before=await call({action:"list"});
      for(let i=0;i<24;i++)await call({action:"create",kind:"document",title:"Observations "+i,body:{html}});
      let reads=[],last;
      for(let i=0;i<30;i++){
        const start=performance.now();
        last=await call({action:"list"});
        reads.push(Math.round((performance.now()-start)*10)/10)
      }
      return {file_list_ms:reads,files:last.items.length-before.items.length,storage_delta:last.used-before.used}
    }""",
        sample,
    )
    assert stats["files"] == 24 and stats["storage_delta"] > 0
    facts.update(stats)
    go(p, "/tools/academic-report-maker/?new=1")
    p.wait_for_selector(".tiptap")
    facts["editor_mount_ms"] = p.locator(".tiptap").evaluate(
        """async(el,s)=>{
      let t=performance.now();el.editor.commands.setContent(s);
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return Math.round(performance.now()-t)
    }""",
        sample,
    )
    assert p.locator(".tiptap p").count() >= 360
    facts["editor_input_ms"] = p.locator(".tiptap").evaluate("""async el=>{
        const ed=el.editor;ed.commands.focus("end");
        let runs=[];
        for(let i=0;i<25;i++){
            const t=performance.now();ed.commands.insertContent("a");
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            runs.push(Math.round(performance.now()-t))
        }
        return runs
    }""")
    assert "a" * 25 in p.inner_text(".tiptap")
    go(p, "/simulations/dc-circuit-builder/")
    p.fill("#p1", "1-2:100,2-0:100,1-3:100,3-0:100,2-3:50")
    p.wait_for_selector("#plot svg")
    facts["bridge_redraw_ms"] = p.locator("#p0").evaluate("""async el=>{
      let runs=[];
      for(let i=0;i<25;i++){
        const t=performance.now();
        el.value=String(i%2?12:10);
        el.dispatchEvent(new Event("input",{bubbles:true}));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        if(!document.querySelector("#stats").textContent.includes(i%2?"120 mA":"100 mA"))throw Error("Current did not refresh");
        runs.push(Math.round(performance.now()-t))
      }
      return runs
    }""")
    b.close()
    assert not errors, errors
# Measure only the short-lived converter child, not the browser or outer interpreter.
code = """import time,resource,sys,json
from academy.convert_service import local
payload=sys.stdin.buffer.read()
t=time.monotonic()
out=local("export",payload)
assert out.startswith(b"PK")
u=resource.getrusage(resource.RUSAGE_CHILDREN)
print(json.dumps(dict(wall_ms=round((time.monotonic()-t)*1000),cpu_ms=round((u.ru_utime+u.ru_stime)*1000),rss_kib=u.ru_maxrss,output_bytes=len(out))))"""
facts["docx"] = [
    json.loads(
        subprocess.check_output(
            [python, "-c", code],
            input=json.dumps(
                dict(format="docx", title="Observations", html=sample)
            ).encode(),
        )
    )
    for _ in range(3)
]
for key in ("file_list_ms", "editor_input_ms", "bridge_redraw_ms"):
    facts[key + "_median"] = statistics.median(facts[key])
print(json.dumps(facts))
(out / "performance.json").write_text(json.dumps(facts, indent=2) + "\n")
