from django.contrib import admin
from .models import Member, Ticket, Event, Visit, File

admin.site.site_header = "StudyQuire operations"


@admin.register(Member)
class Accounts(admin.ModelAdmin):
    def has_add_permission(self, *args):
        return False

    def has_delete_permission(self, *args):
        return False

    @admin.display(description="Stored characters")
    def stored(self, obj):
        return obj.volume or 0

    def get_queryset(self, request):
        from django.db.models import Sum, TextField
        from django.db.models.functions import Cast, Length

        return (
            super()
            .get_queryset(request)
            .select_related("user")
            .annotate(volume=Sum(Length(Cast("user__file__body", TextField()))))
        )

    list_per_page = 20
    list_display = ("user", "role", "plan", "state", "stored")
    list_filter = ("plan", "state", "role")
    readonly_fields = (
        "user",
        "awaiting_activation",
        "github_id",
        "plan",
        "state",
        "event_time",
        "customer",
        "subscription",
    )


@admin.register(Ticket)
class Support(admin.ModelAdmin):
    list_display = ("topic", "email", "created", "resolved")
    list_filter = ("resolved",)


@admin.register(Event)
class Events(admin.ModelAdmin):
    list_display = ("event", "kind", "created", "state", "amount")

    def has_change_permission(self, *args):
        return False

    def has_add_permission(self, *args):
        return False

    def has_delete_permission(self, *args):
        return False


@admin.register(Visit)
class Usage(Events):
    list_display = ("path", "count")


@admin.register(File)
class Moderation(admin.ModelAdmin):
    list_display = ("id", "user", "kind", "access", "trash", "updated")
    fields = ("id", "user", "kind", "access", "trash")
    readonly_fields = ("id", "user", "kind", "access")
    actions = ["revoke"]

    def has_add_permission(self, *args):
        return False

    def revoke(self, request, q):
        q.update(link=None, access="private")


from .models import Operation, Institution, Order


@admin.register(Operation)
class Operations(Events):
    list_display = ("created", "severity", "code", "actor", "institution")
    list_filter = ("severity", "code")


@admin.register(Order)
class Orders(Events):
    list_display = ("reference", "price", "state", "amount", "refunded", "changed")
    list_filter = ("state", "refunded")


@admin.register(Institution)
class Organizations(admin.ModelAdmin):
    list_display = ("name", "mark", "user", "limit")
    readonly_fields = ("user", "limit")

    def has_add_permission(self, *args):
        return False


from .models import Publication
from django import forms
from .registry import pages


class PublicationForm(forms.ModelForm):
    path = forms.ChoiceField(
        choices=[
            (p, item["title"])
            for p, item in pages.items()
            if item["type"] in ("template", "lab")
        ]
    )

    class Meta:
        model = Publication
        fields = "__all__"


@admin.register(Publication)
class Catalog(admin.ModelAdmin):
    form = PublicationForm
    list_display = ("path", "active", "guidance")
    list_filter = ("active",)
    search_fields = ("path", "guidance")
