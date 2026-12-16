from django.contrib import admin
from django.contrib.auth.models import User
from django.contrib.sessions.models import Session
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils.timezone import now
from django.db.models import Q
from .models import Cursor, EditBatch, Device, PlanPolicy


class Protected(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class Projection(Protected):
    def has_change_permission(self, request, obj=None):
        return False


from .models import Member, Ticket, Event, Visit, File

admin.site.site_header = "StudyQuire operations"


@admin.register(Member)
class Accounts(Projection):
    actions = ["suspend", "restore"]
    search_fields = ("user__username",)
    fields = (
        "user",
        "role",
        "plan",
        "state",
        "cycle",
        "next_bill",
        "scheduled",
        "effective_at",
        "suspended",
        "awaiting_activation",
    )
    readonly_fields = fields

    def has_restrict_permission(self, request):
        return request.user.has_perm(
            "academy.restrict_member"
        ) and self.has_view_permission(request)

    @admin.action(
        permissions=["restrict"],
        description="Suspend selected activated accounts and end sessions",
    )
    def suspend(self, request, queryset):
        self.restrict(request, queryset, True)

    @admin.action(
        permissions=["restrict"], description="Restore accounts suspended here"
    )
    def restore(self, request, queryset):
        self.restrict(request, queryset, False)

    @transaction.atomic
    def restrict(self, request, queryset, stop):
        if not self.has_restrict_permission(request):
            raise PermissionDenied
        ids = list(queryset.values_list("pk", flat=True)[:101])
        if len(ids) > 100:
            raise PermissionDenied
        accounts = (
            Member.objects.select_for_update()
            .filter(pk__in=ids, awaiting_activation=False, suspended=not stop)
            .order_by("pk")
        )
        total = 0
        for m in accounts:
            user = User.objects.select_for_update().get(pk=m.user_id)
            if (
                user.is_staff
                or user.is_superuser
                or user.is_active != stop
                or user == request.user
            ):
                continue
            user.is_active = not stop
            user.save(update_fields=["is_active"])
            m.suspended = stop
            m.save(update_fields=["suspended"])
            devices = Device.objects.filter(user=user)
            Session.objects.filter(pk__in=devices.values("key")).delete()
            devices.delete()
            Cursor.objects.filter(Q(user=user) | Q(file__user=user)).delete()
            code = "account.suspended" if stop else "account.restored"
            self.log_change(request, m, code)
            Operation.objects.create(code=code, actor=request.user)
            total += 1
        self.message_user(request, f"Changed {total} eligible accounts.")

    @admin.display(description="Stored characters")
    def stored(self, obj):
        return obj.volume or 0

    def get_list_display(self, request):
        return (
            self.list_display
            if request.user.has_perm("academy.view_file")
            else self.list_display[:-1]
        )

    def get_queryset(self, request):
        if not request.user.has_perm("academy.view_file"):
            return super().get_queryset(request).select_related("user")
        from django.db.models import Sum, TextField
        from django.db.models.functions import Cast, Length

        return (
            super()
            .get_queryset(request)
            .select_related("user")
            .annotate(volume=Sum(Length(Cast("user__file__body", TextField()))))
        )

    list_per_page = 20
    list_display = ("user", "role", "plan", "state", "suspended", "stored")
    list_filter = ("plan", "state", "role")


@admin.register(Ticket)
class Support(Protected):
    readonly_fields = (
        "topic",
        "created",
        "email",
        "details",
        "abuse",
        "reported_file",
        "resolved_at",
    )

    def get_fields(self, request, obj=None):
        return [
            key
            for key in (*self.readonly_fields, "resolved")
            if key != "reported_file" or request.user.has_perm("academy.view_file")
        ]

    def save_model(self, request, obj, form, change):
        previous = Ticket.objects.select_for_update().get(pk=obj.pk)
        if previous.resolved == obj.resolved:
            return
        obj.resolved_at = now() if obj.resolved else None
        obj.save(update_fields=["resolved", "resolved_at"])
        Operation.objects.create(
            code="ticket.resolved" if obj.resolved else "ticket.reopened",
            actor=request.user,
        )

    list_display = ("topic", "abuse", "email", "created", "resolved")
    list_filter = ("resolved", "abuse")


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
class Moderation(Projection):
    list_display = ("id", "user", "kind", "access", "trash", "updated")
    fields = ("id", "user", "kind", "access", "trash")
    readonly_fields = fields
    search_fields = ("=id",)
    actions = ["revoke"]

    def has_add_permission(self, *args):
        return False

    def has_revoke_permission(self, request):
        return self.has_view_permission(request) and request.user.has_perm(
            "academy.change_file"
        )

    @admin.action(
        permissions=["revoke"],
        description="Revoke shared links and close live sessions",
    )
    @transaction.atomic
    def revoke(self, request, q):
        if not self.has_revoke_permission(request):
            raise PermissionDenied
        files = list(
            q.select_for_update()
            .filter(link__isnull=False)
            .only("pk")
            .order_by("pk")[:101]
        )
        if len(files) > 100:
            raise PermissionDenied
        for item in files:
            Cursor.objects.filter(file=item).delete()
            EditBatch.objects.filter(file=item).delete()
            File.objects.filter(pk=item.pk).update(link=None, access="private")
            self.log_change(request, item, "share.revoked")
            Operation.objects.create(actor=request.user, code="share.revoked")
        self.message_user(request, f"Revoked {len(files)} active links.")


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
class Organizations(Protected):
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


@admin.register(PlanPolicy)
class Plans(admin.ModelAdmin):
    list_display = (
        "plan",
        "storage",
        "classes",
        "conversions",
        "progress",
        "profiles",
        "return_batch",
        "research_export",
        "usd",
        "inr",
    )
    fieldsets = (
        (
            "Plan",
            {
                "fields": ("plan",),
                "description": "Leave values blank to inherit deployment defaults. Delete this override to restore all defaults.",
            },
        ),
        (
            "Entitlements",
            {
                "fields": (
                    "storage",
                    "classes",
                    "conversions",
                    "progress",
                    "profiles",
                    "return_batch",
                    "organizations",
                    "seats",
                )
            },
        ),
        (
            "Indicative monthly prices",
            {
                "fields": ("usd", "inr"),
                "description": "These appear on the comparison page. Only Paddle controls checkout totals and existing contracts.",
            },
        ),
    )

    def get_readonly_fields(self, request, obj=None):
        return ("plan",) if obj else ()


from .models import CatalogRevision
from django.contrib import messages


class RevisionForm(forms.ModelForm):
    path = forms.ChoiceField(
        choices=[("", "Choose a template or simulation")]
        + sorted(
            [
                (p, item["title"])
                for p, item in pages.items()
                if item["type"] in ("template", "lab")
            ],
            key=lambda x: x[1],
        )
    )

    class Meta:
        model = CatalogRevision
        fields = (
            "path",
            "description",
            "guidance",
            "headings",
            "activity",
            "answer",
            "reset",
        )
        widgets = {
            "headings": forms.Textarea(attrs={"rows": 8}),
            "guidance": forms.Textarea(attrs={"rows": 4}),
            "answer": forms.Textarea(attrs={"rows": 3}),
        }


@admin.register(CatalogRevision)
class CourseMaterial(admin.ModelAdmin):
    form = RevisionForm
    actions = ["approve", "decline"]
    list_display = ("path", "state", "created", "reviewed")
    list_filter = ("state",)
    search_fields = ("path", "description", "headings", "activity")
    ordering = ("-created",)
    fieldsets = (
        (
            "Lesson",
            {
                "fields": ("path", "description", "guidance"),
                "description": "Submit plain text for a second staff member to review. Student files and scientific calculations are unchanged.",
            },
        ),
        ("Document outline", {"fields": ("headings",)}),
        ("Simulation practice", {"fields": ("activity", "answer")}),
        ("Restore defaults", {"fields": ("reset",)}),
    )

    def get_fieldsets(self, request, obj=None):
        if not obj:
            return self.fieldsets
        return (
            ("Review", {"fields": ("state", "created", "reviewed", "predecessor")}),
        ) + self.fieldsets

    def has_delete_permission(self, *args):
        return False

    def has_change_permission(self, *args):
        return False

    def has_review_permission(self, request):
        return request.user.has_perm(
            "academy.review_catalogrevision"
        ) and request.user.has_perm("academy.view_catalogrevision")

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        return (
            qs
            if self.has_review_permission(request)
            else qs.filter(author=request.user)
        )

    def save_model(self, request, obj, form, change):
        if change or not self.has_add_permission(request):
            raise PermissionDenied
        obj.author = request.user
        obj.predecessor = (
            CatalogRevision.objects.filter(path=obj.path, state="current")
            .values_list("pk", flat=True)
            .first()
        )
        obj.save(force_insert=True)
        Operation.objects.create(code="catalog.proposed", actor=request.user)

    @admin.action(permissions=["review"], description="Approve selected revision")
    def approve(self, request, queryset):
        self.decide(request, queryset, True)

    @admin.action(permissions=["review"], description="Decline selected revision")
    def decline(self, request, queryset):
        self.decide(request, queryset, False)

    @transaction.atomic
    def decide(self, request, queryset, approve):
        if not self.has_review_permission(request):
            raise PermissionDenied
        chosen = list(queryset.select_for_update().order_by("pk")[:2])
        if len(chosen) != 1 or chosen[0].state != "pending":
            return self.message_user(
                request, "Select one pending revision.", messages.ERROR
            )
        revision = chosen[0]
        if not revision.author_id or revision.author_id == request.user.pk:
            return self.message_user(
                request,
                "A different staff member must review the material.",
                messages.ERROR,
            )
        if approve:
            # Serialize even the first two competing reviews on an unconfigured page.
            # Never change the existing publication switch on approval.
            Publication.objects.select_for_update().get_or_create(path=revision.path)
            prior = CatalogRevision.objects.filter(path=revision.path, state="current")
            if prior.values_list("pk", flat=True).first() != revision.predecessor:
                return self.message_user(
                    request,
                    "Content changed since submission. Review the latest version and submit again.",
                    messages.ERROR,
                )
            revision.full_clean()
            prior.update(state="archived")
        revision.state = "current" if approve else "declined"
        revision.reviewer = request.user
        revision.reviewed = now()
        revision.save(update_fields=["state", "reviewer", "reviewed"])
        Operation.objects.create(code="catalog." + revision.state, actor=request.user)
        self.message_user(
            request, "Revision approved." if approve else "Revision declined."
        )
