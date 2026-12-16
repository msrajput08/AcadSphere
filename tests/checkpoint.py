"""Real API publications beyond the replay window, with a tab offline."""

from browser import os, go, base, sync_playwright, register, errors


def exercise(a, c):
    go(a, "/tools/academic-report-maker/?new=1")
    a.locator(".tiptap").evaluate(
        "el=>el.editor.commands.setContent('<p>Measurements</p>')"
    )
    a.click("#save")
    a.wait_for_selector("#saved:has-text('v1')")
    a.click("#Share2")
    a.select_option("[name=access]", "edit")
    a.click("#shareForm button")
    a.wait_for_selector("#linkResult input")
    url = a.input_value("#linkResult input").removeprefix(base)
    go(a, "/workspace/")
    if c.locator("#keepLocal").count():
        before = c.url
        c.evaluate("url=>{location.hash=url.split('#')[1]}", url)
        c.wait_for_selector("#message:has-text('Finish saving')")
        assert (
            c.url == before and c.input_value("#notes") == "Pending after access change"
        )
        c.click("#keepLocal")
        c.wait_for_selector("#openPrivateDraft")
        c.evaluate("url=>{location.hash=url.split('#')[1]}", url)
        c.wait_for_selector(".tiptap:has-text('Measurements')")
        assert c.url == base + url and not c.locator("#notes").count()
        print(
            "PASS same-tab link change protects unsaved notes and loads the right document after recovery"
        )
    else:
        go(c, url)
    c.wait_for_selector("#livePeers")
    c.wait_for_selector("#saved:has-text('v1')")

    def publish(label, prefix):
        return a.evaluate(
            """async ([link, label, prefix])=>{
          const post = async (path, data) => {
            const response=await fetch("/api/"+path, {
              method:"POST",headers:{"Content-Type":"application/json",
                "X-CSRFToken":document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)[1]},
              body:JSON.stringify(data)
            });
            if(!response.ok)throw Error(path+" "+response.status);
            return response.json();
          };
          const client=crypto.randomUUID();
          let {revision,body}=await post("files",{link,action:"get"});
          for(let i=1;i<=61;i++){
            const steps=[];
            if(i===1 && prefix){
              body.html=body.html.replace("<p>","<p>"+prefix);
              steps.push({stepType:"replace",from:1,to:1,slice:{content:[{type:"text",text:prefix}]}});
            }
            const r=await post("sync",{link,client,revision,offset:1,title:label+" "+i,steps,body});
            if(!r.accepted||r.revision!==++revision)throw Error("Publication failed "+i);
          }
          return revision;
        }""",
            [url.split("#")[1], label, prefix],
        )

    def disconnect():
        c.context.set_offline(True)
        c.wait_for_function(
            "()=>document.querySelector('#saved').textContent.includes('Offline')"
        )

    def edit():
        c.locator(".tiptap").evaluate(
            "el=>el.editor.commands.insertContentAt(1,'Local ')"
        )
        c.wait_for_function(
            "()=>Object.keys(sessionStorage).some(k=>k.startsWith('recover:'))"
        )

    disconnect()
    assert publish("Weekly", "New ") == 62
    c.context.set_offline(False)
    c.wait_for_selector("#saved:has-text('v62')")
    assert c.inner_text(".tiptap").strip() == "New Measurements"
    assert c.input_value("#title") == "Weekly 61"
    assert not c.locator(".tiptap").evaluate("el=>el.editor.can().undo()")
    print("PASS automatic catch-up after 61 missed revisions without stale undo")

    disconnect()
    edit()
    assert publish("Final", "") == 123
    c.context.set_offline(False)
    c.wait_for_selector("#saved:has-text('v124')")
    assert c.input_value("#title") == "Final 61"
    c.reload()
    c.wait_for_selector("#livePeers")
    c.wait_for_selector("#saved:has-text('v124')")
    assert c.inner_text(".tiptap").strip() == "Local New Measurements"
    print("PASS offline text and 61 intervening renames converge after reload")

    disconnect()
    edit()
    assert publish("Revised", "Peer ") == 185
    c.context.set_offline(False)
    c.wait_for_selector("#saved:has-text('Sync stopped')")
    assert c.inner_text(".tiptap").strip() == "Local Local New Measurements"
    assert not c.is_editable(".tiptap")
    go(a, url)
    a.wait_for_selector("#saved:has-text('v185')")
    assert a.inner_text(".tiptap").strip() == "Peer Local New Measurements"
    assert not errors, errors
    print("PASS divergent text beyond the replay limit preserves both drafts")


if __name__ == "__main__":
    with sync_playwright() as w:
        b = w.chromium.launch(
            executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
        )
        exercise(register(b, "student"), register(b, "teacher"))
