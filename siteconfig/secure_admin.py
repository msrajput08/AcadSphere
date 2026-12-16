from django_otp.admin import OTPAdminSite
from django.core.exceptions import PermissionDenied


class StaffAdminSite(OTPAdminSite):
    index_template = "admin/operations.html"

    def get_app_list(self, request, app_label=None):
        apps = super().get_app_list(request, app_label)
        if request.user.is_superuser:
            return apps
        return [app for app in apps if app["app_label"] == "academy"]

    def admin_view(self, view, cacheable=False):
        from functools import wraps

        @wraps(view)
        def restricted(request, *args, **kwargs):
            # Auth, group, OTP and any future third-party consoles are root-only.
            match = request.resolver_match
            if (
                not request.user.is_superuser
                and match
                and (
                    match.url_name in ("autocomplete", "view_on_site")
                    or match.url_name.startswith(("auth_", "otp_"))
                    or match.kwargs.get("app_label", "academy") != "academy"
                    or (
                        getattr(match.func, "model_admin", None)
                        and match.func.model_admin.model._meta.app_label != "academy"
                    )
                )
            ):
                raise PermissionDenied
            return view(request, *args, **kwargs)

        return super().admin_view(restricted, cacheable)

    def index(self, request, extra_context=None):
        from academy.operations import overview

        return super().index(
            request, {**(extra_context or {}), **overview(request.user)}
        )
