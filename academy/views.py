import json, os, subprocess, sys, urllib.request, urllib.parse, re
from django.conf import settings
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST
from django.core.exceptions import PermissionDenied, ObjectDoesNotExist, ValidationError
from django.db import connection, IntegrityError
from django.db.models import F
from .registry import pages, public
from .models import Ticket, Visit
from .accounts import auth, profile, field, require, validate_email
from .workspace import courses, files
from .billing import billing, PLANS


def health(r):
    with connection.cursor() as c:
        c.execute("SELECT 1")
        c.fetchone()
    return JsonResponse({"application": "online", "database": "connected"})


def robots(r):
    rules = (
        "Allow: /\nDisallow: /api/\nDisallow: /admin/"
        if settings.INDEX
        else "Disallow: /"
    )
    return HttpResponse(
        "User-agent: *\n" + rules + "\nSitemap: " + settings.ORIGIN + "/sitemap.xml\n",
        content_type="text/plain",
    )


def sitemap(r):
    return HttpResponse(
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + "".join(
            "<url><loc>" + settings.ORIGIN + path + "</loc></url>"
            for path in pages
            if public(path)
        )
        + "</urlset>",
        content_type="application/xml",
    )


@ensure_csrf_cookie
def page(r):
    if r.path not in pages:
        raise Http404
    p = pages[r.path]
    kind = p["type"]
    catalog = [
        {k: item[k] for k in ("path", "title", "group", "type")}
        for item in pages.values()
        if public(item["path"])
    ]
    listing = [
        item
        for item in pages.values()
        if (
            item["path"].startswith("/tools/")
            and item["group"]
            and kind in ("home", "directory")
        )
        or kind == "templates"
        and item["type"] == "template"
        or kind == "labs"
        and item["type"] == "lab"
    ]
    links = [a for a in catalog if a["group"] and a["path"] != r.path]
    links.sort(key=lambda a: a["group"] != p["group"])
    data = dict(user=profile(r.user), page=p, catalog=catalog, plans=PLANS)
    schema = json.dumps(
        {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "name": p["title"],
            "url": settings.ORIGIN + r.path,
            "description": p["desc"],
        }
    ).replace("<", "\\u003c")
    return render(
        r,
        "index.html",
        dict(
            data=data,
            p=p,
            listing=listing,
            related=links[:3],
            origin=settings.ORIGIN,
            faq=p["faq"].split("|"),
            schema=schema,
            gsc=os.getenv("GSC_TOKEN", ""),
        ),
    )


def worker(op, d):
    ext = d.get("format")
    require(op in ["chem", "import", "export"])
    if op == "export":
        require(ext in ("docx", "pptx", "html", "md"))
    proc = subprocess.run(
        [sys.executable, str(settings.BASE_DIR / "academy/worker.py"), op],
        input=json.dumps(d).encode(),
        env={"OPENBLAS_NUM_THREADS": "1", "PYTHONDONTWRITEBYTECODE": "1"},
        cwd="/tmp",
        capture_output=True,
        timeout=12,
    )
    require(
        proc.returncode == 0,
        (
            "Use a neutral formula or a uniquely balanceable equation without coefficients."
            if op == "chem"
            else "Unable to convert this file. Check the format, size, selectable text and embedded objects."
        ),
    )
    if op == "export":
        response = HttpResponse(proc.stdout, content_type="application/octet-stream")
        response["Content-Disposition"] = 'attachment; filename="export.' + ext + '"'
        return response
    return JsonResponse(json.loads(proc.stdout))


@require_POST
def api(r, op):
    try:
        d = json.loads(r.body, parse_constant=lambda x: None)
        require(isinstance(d, dict))
        if op == "auth":
            out = auth(r, d)
        elif op == "files":
            out = files(r.user, d)
        elif op == "contact":
            email = field(d, "email")
            validate_email(email)
            Ticket.objects.create(
                email=email,
                topic=field(d, "topic", 120),
                details=field(d, "details", 4000),
            )
            out = {"message": "Request recorded."}
        elif op == "visit":
            require(d["path"] in pages and public(d["path"]))
            visit, _ = Visit.objects.get_or_create(path=d["path"])
            Visit.objects.filter(pk=visit.pk).update(count=F("count") + 1)
            out = {}
        elif op == "doi":
            doi = field(d, "doi")
            require(
                re.fullmatch(r"10\.\d{4,9}/[-._;()/:a-zA-Z0-9]+", doi),
                "Enter the DOI only.",
            )
            with urllib.request.urlopen(
                "https://api.crossref.org/works/" + urllib.parse.quote(doi, safe=""),
                timeout=7,
            ) as res:
                item = json.loads(res.read(2000000))["message"]
                require(item["DOI"].lower() == doi.lower())
                out = {
                    k: item[k]
                    for k in [
                        "title",
                        "author",
                        "DOI",
                        "issued",
                        "volume",
                        "issue",
                        "page",
                        "container-title",
                        "publisher",
                        "type",
                        "URL",
                    ]
                    if k in item
                }
                for k in ["title", "container-title"]:
                    if k in out:
                        out[k] = out[k][0]
        elif op == "convert":
            return worker(d["action"], d)
        elif op == "chem":
            return worker("chem", d)
        elif not r.user.is_authenticated:
            raise PermissionDenied
        elif op == "classes":
            out = courses(r.user, d)
        elif op == "billing":
            out = billing(r.user, d)
        else:
            raise Http404
        return JsonResponse(out)
    except PermissionDenied:
        return JsonResponse(
            {"error": "Sign in with an authorized account."}, status=403
        )
    except ObjectDoesNotExist:
        return JsonResponse(
            {"error": "Item unavailable. Check your account or link."}, status=404
        )
    except ValidationError as ex:
        return JsonResponse({"error": " ".join(ex.messages)}, status=400)
    except (
        KeyError,
        IndexError,
        TypeError,
        AttributeError,
        ValueError,
        IntegrityError,
        OverflowError,
        RecursionError,
    ) as ex:
        return JsonResponse(
            {
                "error": (
                    str(ex)
                    if type(ex) == ValueError and str(ex) and len(str(ex)) < 200
                    else "Check your input and try again."
                )
            },
            status=400,
        )
    except (OSError, subprocess.TimeoutExpired):
        return JsonResponse(
            {
                "error": "Service unavailable. Retry later or enter the information manually."
            },
            status=503,
        )
