import json, os, subprocess, sys, urllib.request, urllib.parse, re
from django.conf import settings
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST, require_safe
from django.core.exceptions import PermissionDenied, ObjectDoesNotExist, ValidationError
from django.db import connection, IntegrityError, DatabaseError
from django.db.models import F
from .registry import pages, public
from .models import Ticket, Visit, Publication, CatalogRevision
from .accounts import auth, profile, field, require, validate_email
from .workspace import courses, files
from .billing import billing, catalog_plans

_manifest = settings.BASE_DIR / "static/dist/preload.json"
_bundles = json.loads(_manifest.read_text())


def preload(kind):
    group = next(
        (
            k
            for k, values in {
                "lab": ("home", "lab", "graph", "chem", "elements"),
                "editor": ("editor", "slides", "template", "equation"),
                "refs": ("refs",),
                "review": ("checker", "rubric", "classes", "join"),
                "account": ("pricing", "account", "workspace", "contact"),
            }.items()
            if kind in values
        ),
        None,
    )
    bundles = _bundles
    if settings.DEBUG:
        # npm run build replaces hashed chunks while runserver may stay open.
        # Preloading is optional during the brief manifest replacement window.
        try:
            bundles = json.loads(_manifest.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return []
    return list(dict.fromkeys(bundles["app"] + bundles.get(group, [])))


@require_safe
def health(r):
    try:
        with connection.cursor() as c:
            c.execute("SELECT 1")
            c.fetchone()
    except DatabaseError:
        return JsonResponse({"application": "unavailable"}, status=503)
    return JsonResponse({"application": "online", "database": "connected"})


@require_safe
def ready(r):
    """One bounded query. Scheduled checks, never external calls from the web."""
    from django.utils.timezone import now
    from .operations import job_health

    try:
        jobs = job_health(now())
        available = all(
            job["state"] == "On schedule"
            for job in jobs
            if settings.APP_ENV == "production" or job["name"] == "account_mail"
        )
    except DatabaseError:
        available = False
    return JsonResponse({"ready": available}, status=200 if available else 503)


def classroom(r):
    """A self-contained HTML attachment, withheld when a model is unpublished."""
    from django.http import FileResponse

    if Publication.objects.filter(
        active=False, path__startswith="/simulations/"
    ).exists():
        raise Http404
    response = FileResponse(
        (settings.BASE_DIR / "classroom.html").open("rb"),
        as_attachment=True,
        filename="studyquire-offline-labs.html",
        content_type="text/html",
    )
    response["X-Robots-Tag"] = "noindex, nofollow"
    return response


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
    hidden = set(
        Publication.objects.filter(active=False).values_list("path", flat=True)
    )
    return HttpResponse(
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + "".join(
            "<url><loc>" + settings.ORIGIN + path + "</loc></url>"
            for path in pages
            if public(path) and path not in hidden
        )
        + "</urlset>",
        content_type="application/xml",
    )


@ensure_csrf_cookie
def page(r):
    if r.path not in pages:
        raise Http404
    settings_by_path = {x.path: x for x in Publication.objects.all()}
    hidden = {p for p, v in settings_by_path.items() if not v.active}
    if r.path in hidden:
        raise Http404
    p = pages[r.path]
    if settings.FREE_RELEASE and p["type"] in {"pricing", "billing"}:
        if p["type"] == "billing":
            p = {
                **p,
                "title": "Workspace usage",
                "desc": "See what you have used and when your daily allowance renews.",
            }
        else:
            p = {
                **p,
                "title": "Free academic workspace",
                "desc": "Explore the tools as a guest or save your work in a free account. No payment details required.",
            }
    # Fetch only reviewed overrides needed for the current route. Never
    # mutate the per-process registry or include draft fields in page data.
    revisions = {}
    if p["type"] in ("template", "templates", "lab", "labs"):
        current = CatalogRevision.objects.filter(state="current")
        if p["type"] in ("lab", "template"):
            current = current.filter(path=r.path)
        else:
            current = current.filter(path__startswith=r.path)
        revisions = {item.path: item for item in current}
        if r.path in revisions:
            p = revisions[r.path].apply_to(p)
    if r.path in settings_by_path and settings_by_path[r.path].guidance:
        p = {**p, "example": p["example"] + " " + settings_by_path[r.path].guidance}
    kind = p["type"]
    catalog = [
        {k: item[k] for k in ("path", "title", "group", "type")}
        for item in pages.values()
        if public(item["path"]) and item["path"] not in hidden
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
    listing = [
        revisions[x["path"]].apply_to(x) if x["path"] in revisions else x
        for x in listing
        if x["path"] not in hidden
    ]
    links = [a for a in catalog if a["group"] and a["path"] != r.path]
    # Prefer the next experiment in a subject and an export destination.
    if kind == "lab":
        siblings = [a for a in links if a["type"] == "lab" and a["group"] == p["group"]]
        siblings.sort(key=lambda a: (a["path"] < r.path, a["path"]))
        report = [a for a in links if a["path"] == "/templates/lab-report/"]
        preferred = siblings[:2] + report
        links = preferred + [a for a in links if a not in preferred]
    else:
        links.sort(key=lambda a: a["group"] != p["group"])
    data = dict(
        user=profile(r.user),
        page=p,
        catalog=catalog,
        plans=catalog_plans(),
        access=settings.ACCOUNT_ACCESS if not settings.DEBUG else "local",
    )
    if kind == "account":
        from .social import enabled

        data["github"] = enabled()
    canonical = settings.ORIGIN + r.path
    structured = {
        "@context": "https://schema.org",
        "@type": (
            "CollectionPage"
            if kind in ("directory", "templates", "labs")
            else "WebPage"
        ),
        "@id": canonical + "#page",
        "inLanguage": "en",
        "isPartOf": {
            "@type": "WebSite",
            "@id": settings.ORIGIN + "/#site",
            "url": settings.ORIGIN + "/",
            "name": "StudyQuire",
        },
        "name": p["title"],
        "description": p["desc"],
        "url": canonical,
    }
    section = "/" + r.path.strip("/").split("/")[0] + "/"
    if (
        public(r.path)
        and section in ("/tools/", "/simulations/", "/templates/")
        and r.path != section
    ):
        category = pages[section]["title"]
        structured["breadcrumb"] = {
            "@type": "BreadcrumbList",
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": i,
                    "name": label,
                    "item": settings.ORIGIN + route,
                }
                for i, (label, route) in enumerate(
                    [("StudyQuire", "/"), (category, section), (p["title"], r.path)], 1
                )
                if route not in hidden
            ],
        }
        if section in hidden:
            structured.pop("breadcrumb")
        structured["mainEntity"] = {
            "name": p["title"],
            "url": canonical,
            **(
                {
                    "@type": "LearningResource",
                    "learningResourceType": "Document template",
                }
                if kind == "template"
                else {
                    "@type": "WebApplication",
                    "applicationCategory": "EducationalApplication",
                    "operatingSystem": "Any",
                    "browserRequirements": "JavaScript enabled",
                }
            ),
        }
        if kind == "lab":
            structured["mainEntity"]["educationalUse"] = "Practice"
            structured["mainEntity"]["about"] = p["group"]
            structured["mainEntity"]["description"] = p["desc"]
            structured["mainEntity"]["isAccessibleForFree"] = True
    if listing:
        structured["mainEntity"] = {
            "@type": "ItemList",
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": i,
                    "name": x["title"],
                    "url": settings.ORIGIN + x["path"],
                }
                for i, x in enumerate(listing, 1)
            ],
        }
    schema = json.dumps(structured).replace("<", "\\u003c")
    return render(
        r,
        "index.html",
        dict(
            data=data,
            offline=not any(x.startswith("/simulations/") for x in hidden),
            p=p,
            listing=listing,
            related=links[:3],
            origin=settings.ORIGIN,
            faq=p["faq"].split("|"),
            schema=schema,
            preload=preload(p["type"]),
            gsc=os.getenv("GSC_TOKEN", ""),
        ),
    )


def worker(op, d):
    ext = d.get("format")
    require(op in ["chem", "import", "export"])
    if op == "export":
        require(ext in ("docx", "pptx", "html", "md", "zip"))
    from .convert_service import dispatch
    from .scan import Rejected

    try:
        result = dispatch(op, json.dumps(d, ensure_ascii=False).encode())
    except Rejected:
        raise ValueError(
            "Document screening rejected this upload. Check the original file and its size."
        ) from None
    except ValueError:
        raise ValueError(
            "Check the neutral formula or equation."
            if op == "chem"
            else "Unable to convert this file. Use a passive file under 4.5 MB, with at most eight scanned pages per PDF. For a scan, check that its language pack is installed. Remove encryption, macros and embedded files."
        )
    if op == "export":
        response = HttpResponse(result, content_type="application/octet-stream")
        response["Content-Disposition"] = 'attachment; filename="export.' + ext + '"'
        return response
    return JsonResponse(json.loads(result))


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
            target = None
            if "report" in d:
                from .models import File

                target = File.objects.only("pk").get(
                    link=field(d, "report", 50), trash=False, user__is_active=True
                )
                require(
                    d.get("topic")
                    in (
                        "Harassment",
                        "Private information",
                        "Academic misconduct",
                        "Other concern",
                    )
                )
            Ticket.objects.create(
                reported_file=target,
                abuse=target is not None,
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
            from .billing import RejectRedirect

            # Keep the outbound request on the fixed Crossref origin.
            # Refuse redirects and oversized responses before JSON parsing.
            with urllib.request.build_opener(RejectRedirect).open(
                "https://api.crossref.org/works/" + urllib.parse.quote(doi, safe=""),
                timeout=7,
            ) as res:
                raw = res.read(2000001)
                require(len(raw) <= 2000000, "Reference response is too large.")
                item = json.loads(raw)["message"]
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
            from .allowances import budget, licensed

            require(d["action"] in ("import", "export"))
            plan = licensed(r.user.member) if r.user.is_authenticated else "free"
            if d["action"] == "export" and d.get("format") == "zip":
                if (
                    not r.user.is_authenticated
                    or not catalog_plans()[plan]["research_export"]
                ):
                    return JsonResponse(
                        {
                            "error": "Research bundles are unavailable with this account. You can still export individual formats."
                        },
                        status=403,
                    )
            if not budget(r.quota_identity, plan, reserve=True):
                return JsonResponse(
                    {
                        "error": "Conversion allowance reached. This resets at midnight UTC. You can still edit and save."
                    },
                    status=429,
                )
            return worker(d["action"], d)
        elif op == "chem":
            return worker("chem", d)
        elif not r.user.is_authenticated:
            raise PermissionDenied
        elif op == "teams":
            from .teams import teams

            out = teams(r.user, d)
        elif op == "sync":
            from .live import sync

            out = sync(r.user, d)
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
