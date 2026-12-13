from django.contrib.admin.apps import AdminConfig


class StaffConfig(AdminConfig):
    default_site = "siteconfig.secure_admin.StaffAdminSite"
