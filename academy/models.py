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


class Member(m.Model):
    user = m.OneToOneField(User, on_delete=m.CASCADE)
    role = m.CharField(default="student", max_length=20)
    customer = m.CharField(max_length=100, blank=True)
    subscription = m.CharField(max_length=100, blank=True)
    plan = m.CharField(default="free", max_length=30)
    state = m.CharField(default="free", max_length=40)
    event_time = m.DateTimeField(null=True)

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


class Submission(Record):
    task = m.ForeignKey(Task, on_delete=m.CASCADE)
    user = owner()
    body = m.JSONField()
    attempt = m.PositiveIntegerField()
    scores = m.JSONField(default=list)
    feedback = m.TextField(blank=True)
    status = m.CharField(default="submitted", max_length=20)

    class Meta:
        constraints = [
            m.UniqueConstraint(
                fields=["task", "user", "attempt"], name="unique_attempt"
            )
        ]


class Ticket(Record):
    email = m.EmailField()
    topic = m.CharField(max_length=120)
    details = m.TextField()
    resolved = m.BooleanField(default=False)


class Event(Record):
    event = m.CharField(max_length=160, unique=True)
    kind = m.CharField(max_length=120)
    member = m.ForeignKey(Member, on_delete=m.SET_NULL, null=True)
    state = m.CharField(max_length=60)
    amount = m.CharField(max_length=60, blank=True)


class Visit(m.Model):
    path = m.CharField(max_length=250, unique=True)
    count = m.PositiveIntegerField(default=0)
