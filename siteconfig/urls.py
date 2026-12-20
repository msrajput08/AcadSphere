from django.contrib import admin
from django.urls import path, re_path
from academy import views as v
from academy.social import callback
from academy.billing import webhook, checkout

urlpatterns = [
    path("admin/", admin.site.urls),
    path("health/", v.health),
    path("ready/", v.ready),
    path("robots.txt", v.robots),
    path("classroom/simulations.html", v.classroom),
    path("sitemap.xml", v.sitemap),
    path("billing/checkout/", checkout),
    path("api/auth/github/", callback),
    path("api/webhook", webhook),
    path("api/<slug:op>", v.api),
    re_path(r"^.*$", v.page),
]
