import uuid, secrets
from django.db import models as m
from django.contrib.auth.models import User


def token():
    return secrets.token_urlsafe(24)


def owner():
    return m.ForeignKey(User, on_delete=m.CASCADE)


class Record(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created = m.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True


class SignInAttempt(m.Model):
    digest = m.CharField(primary_key=True, max_length=64)
    expires = m.DateTimeField(db_index=True)


class Member(m.Model):
    github_id = m.PositiveBigIntegerField(null=True, unique=True, editable=False)
    suspended = m.BooleanField(default=False, editable=False)
    awaiting_activation = m.BooleanField(default=False)
    user = m.OneToOneField(User, on_delete=m.CASCADE)
    role = m.CharField(default="student", max_length=20)
    customer = m.CharField(max_length=100, blank=True)
    subscription = m.CharField(max_length=100, blank=True)
    plan = m.CharField(default="free", max_length=30)
    state = m.CharField(default="free", max_length=40)
    event_time = m.DateTimeField(null=True)
    formatting = m.JSONField(default=dict, editable=False)
    cycle = m.CharField(max_length=12, blank=True, editable=False)
    next_bill = m.DateTimeField(null=True, editable=False)
    scheduled = m.CharField(max_length=12, blank=True, editable=False)
    effective_at = m.DateTimeField(null=True, editable=False)

    class Meta:
        permissions = [
            ("restrict_member", "Suspend or restore activated non-staff accounts")
        ]
        constraints = [
            m.UniqueConstraint(
                fields=["customer"],
                condition=~m.Q(customer=""),
                name="one_customer_account",
            ),
            m.UniqueConstraint(
                fields=["subscription"],
                condition=~m.Q(subscription=""),
                name="one_subscription_account",
            ),
        ]

    def __str__(self):
        return self.user.username


class Device(Record):
    user = owner()
    key = m.CharField(max_length=60, unique=True)
    agent = m.CharField(max_length=150)


class File(Record):
    user = owner()
    title = m.CharField(max_length=200)
    folder = m.CharField(max_length=250, blank=True)
    tags = m.CharField(max_length=200, blank=True)
    favorite = m.BooleanField(default=False)
    trash = m.BooleanField(default=False)
    kind = m.CharField(max_length=30, default="document")
    body = m.JSONField(default=dict)
    revision = m.PositiveIntegerField(default=1)
    updated = m.DateTimeField(auto_now=True)
    link = m.CharField(unique=True, max_length=50, null=True)
    access = m.CharField(max_length=20, default="private")

    class Meta:
        indexes = [m.Index(fields=["user", "trash", "-updated"])]


class Revision(Record):
    file = m.ForeignKey(File, on_delete=m.CASCADE, related_name="history")
    number = m.PositiveIntegerField()
    title = m.CharField(max_length=200)
    body = m.JSONField()


class Comment(Record):
    file = m.ForeignKey(File, on_delete=m.CASCADE)
    user = owner()
    parent = m.ForeignKey("self", on_delete=m.CASCADE, null=True)
    text = m.TextField()


class Course(Record):
    user = owner()
    name = m.CharField(max_length=160)
    subject = m.CharField(max_length=160)
    invite = m.CharField(default=token, unique=True, max_length=50)
    students = m.ManyToManyField(User, related_name="courses")


class Task(Record):
    course = m.ForeignKey(Course, on_delete=m.CASCADE)
    title = m.CharField(max_length=200)
    instructions = m.TextField()
    due = m.DateTimeField()
    rubric = m.JSONField()
    rules = m.JSONField()
    published = m.BooleanField(default=False)
    resource = m.JSONField(default=dict)
    simulation = m.CharField(max_length=160, blank=True)
    version = m.PositiveIntegerField(default=1)


class Submission(Record):
    task = m.ForeignKey(Task, on_delete=m.CASCADE)
    user = owner()
    body = m.JSONField()
    attempt = m.PositiveIntegerField()
    scores = m.JSONField(default=list)
    feedback = m.TextField(blank=True)
    status = m.CharField(default="submitted", max_length=20)
    # A submission is an independent snapshot, even after the file is erased.
    source_id = m.UUIDField(null=True, editable=False)
    source_revision = m.PositiveIntegerField(null=True, editable=False)
    receipt = m.UUIDField(null=True, editable=False)
    notes = m.JSONField(default=list)
    review_version = m.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            m.UniqueConstraint(
                fields=["task", "user", "attempt"], name="unique_attempt"
            ),
            m.UniqueConstraint(
                fields=["task", "user", "receipt"], name="unique_submission_receipt"
            ),
        ]


class ReviewDraft(m.Model):
    # Kept separate from released feedback and student account exports.
    submission = m.OneToOneField(Submission, primary_key=True, on_delete=m.CASCADE)
    content = m.JSONField()
    updated = m.DateTimeField(auto_now=True)


class Ticket(Record):
    reported_file = m.ForeignKey(File, on_delete=m.SET_NULL, null=True, editable=False)
    abuse = m.BooleanField(default=False, editable=False)
    email = m.EmailField()
    topic = m.CharField(max_length=120)
    details = m.TextField()
    resolved = m.BooleanField(default=False)
    resolved_at = m.DateTimeField(null=True, editable=False, db_index=True)


class Maintenance(m.Model):
    # Overwrite a bounded set of job names. No host, exception or recipient.
    job = m.CharField(primary_key=True, max_length=32)
    finished = m.DateTimeField()
    failed = m.BooleanField(default=False)


class Event(Record):
    event = m.CharField(max_length=160, unique=True)
    kind = m.CharField(max_length=120)
    member = m.ForeignKey(Member, on_delete=m.SET_NULL, null=True)
    state = m.CharField(max_length=60)
    amount = m.CharField(max_length=60, blank=True)


class Visit(m.Model):
    path = m.CharField(max_length=250, unique=True)
    count = m.PositiveIntegerField(default=0)


class EditBatch(Record):
    file = m.ForeignKey(File, on_delete=m.CASCADE)
    version = m.PositiveIntegerField()
    client = m.CharField(max_length=36)
    steps = m.JSONField()

    class Meta:
        unique_together = [("file", "version")]


class Cursor(Record):
    file = m.ForeignKey(File, on_delete=m.CASCADE)
    user = owner()
    client = m.CharField(max_length=36)
    offset = m.PositiveIntegerField()
    touched = m.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("file", "user", "client")]


class Institution(Record):
    user = owner()
    name = m.CharField(max_length=140)
    mark = m.CharField(max_length=12, default="SQ")
    limit = m.PositiveIntegerField(default=20)


class Department(Record):
    institution = m.ForeignKey(Institution, on_delete=m.CASCADE)
    name = m.CharField(max_length=100)
    identity = m.CharField(max_length=400, editable=False)

    class Meta:
        unique_together = [("institution", "identity")]
        ordering = ["name", "id"]


class Seat(Record):
    department = m.ForeignKey(Department, on_delete=m.SET_NULL, null=True, blank=True)
    institution = m.ForeignKey(Institution, on_delete=m.CASCADE)
    user = owner()
    role = m.CharField(max_length=24)

    class Meta:
        unique_together = [("institution", "user")]


class Resource(Record):
    institution = m.ForeignKey(Institution, on_delete=m.CASCADE)
    file = m.ForeignKey(File, on_delete=m.CASCADE)

    class Meta:
        unique_together = [("institution", "file")]


class Rate(m.Model):
    bucket = m.CharField(max_length=64, primary_key=True)
    count = m.PositiveIntegerField(default=0)
    expires = m.DateTimeField(db_index=True)


class Operation(Record):
    code = m.CharField(max_length=80)
    actor = m.ForeignKey(User, on_delete=m.SET_NULL, null=True)
    institution = m.ForeignKey(Institution, on_delete=m.SET_NULL, null=True)
    severity = m.CharField(max_length=10, default="info")


class Order(Record):
    member = m.ForeignKey(Member, on_delete=m.CASCADE)
    reference = m.CharField(max_length=90, unique=True)
    customer = m.CharField(max_length=90)
    price = m.CharField(max_length=90)
    state = m.CharField(max_length=40)
    amount = m.CharField(max_length=65, blank=True)
    refunded = m.CharField(max_length=40, blank=True)
    changed = m.DateTimeField()
    adjusted = m.DateTimeField(null=True)


class TeamClass(Record):
    department = m.ForeignKey(Department, on_delete=m.SET_NULL, null=True, blank=True)
    institution = m.ForeignKey(Institution, on_delete=m.CASCADE)
    course = m.OneToOneField(Course, on_delete=m.CASCADE)


class Invitation(Record):
    institution = m.ForeignKey(Institution, on_delete=m.CASCADE)
    digest = m.CharField(max_length=64, unique=True)
    role = m.CharField(max_length=20)
    expires = m.DateTimeField()


class Publication(m.Model):
    path = m.CharField(max_length=240, unique=True)
    active = m.BooleanField(default=True)
    guidance = m.CharField(
        max_length=450,
        blank=True,
        help_text="Supplementary reviewed guidance on this public page.",
    )

    def clean(self):
        from .registry import pages
        from django.core.exceptions import ValidationError

        if pages.get(self.path, {}).get("type") not in ("template", "lab"):
            raise ValidationError("Select an existing simulation or template.")

    def __str__(self):
        return self.path


class PlanPolicy(m.Model):
    """Sparse overrides. Payment product identity stays outside the database."""

    from django.core.validators import MaxValueValidator, MinValueValidator
    from decimal import Decimal

    plan = m.CharField(
        max_length=20,
        choices=[
            (key, key.title()) for key in ("free", "student", "teacher", "institution")
        ],
        unique=True,
    )
    storage = m.PositiveIntegerField(
        "Storage (MB)",
        blank=True,
        null=True,
        validators=[MinValueValidator(1), MaxValueValidator(100000)],
    )
    conversions = m.PositiveIntegerField(
        "Daily conversions",
        blank=True,
        null=True,
        validators=[MaxValueValidator(10000)],
    )
    classes = m.PositiveIntegerField(
        blank=True, null=True, validators=[MaxValueValidator(1000)]
    )
    profiles = m.PositiveIntegerField(
        "Saved styles", blank=True, null=True, validators=[MaxValueValidator(100)]
    )
    return_batch = m.PositiveIntegerField(
        "Submissions per return",
        blank=True,
        null=True,
        validators=[MinValueValidator(1), MaxValueValidator(50)],
    )
    progress = m.BooleanField("Progress analytics", null=True, blank=True)
    research_export = m.BooleanField("Research export bundle", null=True, blank=True)
    organizations = m.PositiveIntegerField(
        blank=True, null=True, validators=[MaxValueValidator(100)]
    )
    seats = m.PositiveIntegerField(
        blank=True,
        null=True,
        validators=[MinValueValidator(1), MaxValueValidator(1000)],
    )
    usd = m.DecimalField(
        "Monthly display price (USD)",
        max_digits=7,
        decimal_places=2,
        blank=True,
        null=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    inr = m.PositiveIntegerField(
        "Monthly display price (INR)",
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(999999)],
    )

    def __str__(self):
        return self.plan.title()

    def overrides(self):
        return {
            k: str(v) if k == "usd" else v
            for k in (
                "storage",
                "conversions",
                "classes",
                "profiles",
                "return_batch",
                "progress",
                "research_export",
                "organizations",
                "seats",
                "usd",
                "inr",
            )
            if (v := getattr(self, k)) is not None
        }

    def clean(self):
        from django.core.exceptions import ValidationError

        if self.plan == "free" and (self.usd is not None or self.inr is not None):
            raise ValidationError("The free plan must stay free.")
        if (self.usd is None) != (self.inr is None):
            raise ValidationError("Set both indicative currency amounts together.")
        if not self.overrides():
            raise ValidationError(
                "Set a limit or delete the override to restore defaults."
            )


class WorkspaceFolder(Record):
    user = owner()
    path = m.CharField(max_length=250)
    project = m.BooleanField(default=False)
    goal = m.CharField(max_length=700, blank=True)
    due = m.DateTimeField(null=True, blank=True)
    lead = m.PositiveSmallIntegerField(default=24)
    complete = m.BooleanField(default=False)
    version = m.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=("user", "path"), name="unique_personal_path")
        ]


class CatalogRevision(Record):
    """Immutable teaching content. Executable models stay in source control."""

    path = m.CharField(max_length=240)
    description = m.CharField(
        max_length=190,
        blank=True,
        help_text="Optional page, search and social description.",
    )
    guidance = m.TextField(
        max_length=1500,
        blank=True,
        help_text="Guidance for starting the document or using the model.",
    )
    headings = m.TextField(
        max_length=2600,
        blank=True,
        help_text="Templates only. Enter one section heading per line in the order used by the editor.",
    )
    activity = m.CharField(
        max_length=300,
        blank=True,
        help_text="Simulations only. Ask a practice question.",
    )
    answer = m.TextField(
        max_length=1000,
        blank=True,
        help_text="Explain how to check the prediction against the model.",
    )
    reset = m.BooleanField(
        default=False,
        help_text="Restore the original course material. Leave all content fields empty.",
    )
    author = m.ForeignKey(
        User, on_delete=m.SET_NULL, editable=False, null=True, related_name="+"
    )
    reviewer = m.ForeignKey(
        User, on_delete=m.SET_NULL, editable=False, null=True, related_name="+"
    )
    reviewed = m.DateTimeField(null=True, editable=False)
    predecessor = m.UUIDField(null=True, editable=False)
    state = m.CharField(
        max_length=12,
        choices=[
            (s, s.title()) for s in ("pending", "current", "archived", "declined")
        ],
        default="pending",
        editable=False,
    )

    class Meta:
        permissions = [
            ("review_catalogrevision", "Review content for existing public lessons")
        ]
        constraints = [
            m.UniqueConstraint(
                fields=["path"],
                condition=m.Q(state="current"),
                name="one_current_lesson",
            )
        ]

    def __str__(self):
        return f"{self.path} · {self.state}"

    def clean(self):
        from django.core.exceptions import ValidationError
        from .registry import pages
        from unicodedata import normalize

        kind = pages.get(self.path, {}).get("type")
        if kind not in ("template", "lab"):
            raise ValidationError(
                {"path": "Choose an existing template or simulation."}
            )
        for field in ("description", "guidance", "activity", "answer", "headings"):
            value = normalize("NFC", getattr(self, field).strip())
            if any(c in value for c in ("<", ">", "\u202e", "\u202d")) or any(
                ord(c) < 32 and c not in "\r\n" for c in value
            ):
                raise ValidationError(
                    {field: "Use plain text without markup or control characters."}
                )
            setattr(self, field, value)
        if self.reset:
            if any(
                (
                    self.description,
                    self.guidance,
                    self.activity,
                    self.answer,
                    self.headings,
                )
            ):
                raise ValidationError("Clear content before restoring the original.")
            return
        if kind == "template":
            sections = [
                line.strip() for line in self.headings.splitlines() if line.strip()
            ]
            if self.activity or self.answer:
                raise ValidationError("Only a simulation can have a practice question.")
            if (
                not 2 <= len(sections) <= 24
                or max(map(len, sections)) > 90
                or len({s.casefold() for s in sections}) != len(sections)
            ):
                raise ValidationError(
                    {
                        "headings": "Use 2 to 24 distinct headings, up to 90 characters each."
                    }
                )
            self.headings = "\n".join(sections)
        elif self.headings or not (self.activity and self.answer):
            raise ValidationError(
                "Enter both the practice question and its answer. Leave template headings empty."
            )

    def apply_to(self, item):
        if self.state != "current" or self.path != item["path"] or self.reset:
            return item
        result = dict(item)
        if self.headings:
            result["sections"] = self.headings.splitlines()
            result["desc"] = (
                "Open the editable "
                + item["title"].lower()
                + " and adapt its sections to your course requirements."
            )
        else:
            result["practice"] = [self.activity, self.answer]
        if self.description:
            result["desc"] = self.description
        if self.guidance:
            result["example"] = (
                self.guidance
                if self.headings
                else item["example"] + " " + self.guidance
            )
        return result


class AccountMail(Record):
    """One short-lived delivery intent per account and purpose. No token or body."""

    user = owner()
    purpose = m.CharField(max_length=8, choices=[("verify", "Verification"), ("reset", "Reset")])
    binding = m.CharField(max_length=64)
    due = m.DateTimeField(db_index=True)
    expires = m.DateTimeField(db_index=True)
    attempts = m.PositiveSmallIntegerField(default=0)
    lease = m.UUIDField(null=True, editable=False)

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=("user", "purpose"), name="one_account_mail"),
            m.CheckConstraint(condition=m.Q(purpose__in=["verify", "reset"]), name="account_mail_purpose"),
        ]
