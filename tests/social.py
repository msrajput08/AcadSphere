"""Use only a local application with a dummy social provider configuration."""

from browser import *
from subprocess import check_output
from urllib.parse import parse_qs, urlsplit
import sys

with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=os.getenv("BROWSER") or None, args=["--no-sandbox"]
    )
    p = b.new_page(viewport={"width": 390, "height": 844})
    setup(p)

    def deny(route):
        url = urlsplit(route.request.url)
        fields = parse_qs(url.query)
        assert url.hostname == "github.com" and url.path == "/login/oauth/authorize"
        assert fields["client_id"] == ["dummy"]
        assert fields["code_challenge_method"] == ["S256"]
        assert fields["redirect_uri"] == [base + "/api/auth/github/"]
        route.fulfill(
            status=302,
            headers={
                "Location": base
                + "/api/auth/github/?error=access_denied&state="
                + fields["state"][0]
            },
        )

    p.route("https://github.com/**", deny)
    go(p, "/account/")
    p.click("#githubSignIn")
    p.wait_for_selector("#message:has-text('GitHub sign-in failed')")
    assert not p.locator("#githubLink").count()
    _, address, password = (
        check_output(
            [os.getenv("DJANGO_PYTHON", sys.executable), "manage.py", "sample_class"],
            text=True,
        )
        .splitlines()[0]
        .split()
    )
    p.fill("[name=email]", address)
    p.fill("[name=password]", password)
    p.click("#auth button")
    p.wait_for_url("**/workspace/")
    go(p, "/account/")
    p.click("#githubLink")
    assert p.locator("dialog input").evaluate("el=>el===document.activeElement")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.keyboard.press("Escape")
    p.click("#githubLink")
    p.fill("dialog [name=password]", password)
    p.click("#githubConfirm button")
    p.wait_for_selector("#message:has-text('GitHub sign-in failed')")
    assert p.inner_text("#githubLink") == "Connect GitHub"
    assert not errors, errors
    print(
        "PASS mobile sign-in, keyboard dialog, GitHub refusal, retained email session"
    )
