from django.contrib import admin
from django.urls import path, re_path
from academy import views as v
from academy.billing import webhook

urlpatterns = [
    path("admin/", admin.site.urls),
    path("health/", v.health),
    path("robots.txt", v.robots),
    path("sitemap.xml", v.sitemap),
    path("api/webhook", webhook),
    path("api/<slug:op>", v.api),
    re_path(r"^.*$", v.page),
]
