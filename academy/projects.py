"""Personal folder operations. File storage and sharing are independent of folder membership."""

from django.core.exceptions import PermissionDenied
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware
from .models import User, WorkspaceFolder, File
from .accounts import require

SEP = " / "
LIMIT = 1000


def canonical(path):
    require(
        isinstance(path, str) and 0 < len(path) <= 250,
        "Use a folder path of up to 250 characters.",
    )
    pieces = [name.strip() for name in path.split("/")]
    require(
        len(pieces) <= 16
        and all(name not in ("", ".", "..") and name.isprintable() for name in pieces),
        "Use up to 16 folder names separated by a slash. Leave out empty names, . and ..",
    )
    normalized = SEP.join(pieces)
    require(len(normalized) <= 250, "The complete folder path exceeds 250 characters.")
    return normalized


def ancestors(path):
    parts = path.split(SEP)
    return [SEP.join(parts[:end]) for end in range(1, len(parts))]


def within(path, root):
    return path == root or path.startswith(root + SEP)


def lock_owner(user):
    # All path writers take the same lock before locking individual files.
    User.objects.select_for_update().only("pk").get(pk=user.pk)


def ensure(user, paths):
    records = user.workspacefolder_set
    missing = set(paths) - set(
        records.filter(path__in=paths).values_list("path", flat=True)
    )
    if missing:
        require(records.count() + len(missing) <= LIMIT, "The folder limit is 1,000.")
        WorkspaceFolder.objects.bulk_create(
            [WorkspaceFolder(user=user, path=p) for p in sorted(missing)]
        )


def place(user, path):
    if path == "":
        return ""
    dest = canonical(path)
    ensure(user, ancestors(dest) + [dest])
    return dest


def listing(user):
    return list(
        user.workspacefolder_set.order_by("path").values(
            "id", "path", "goal", "project", "complete", "due", "lead", "version"
        )
    )


def properties(folder, data):
    project = data.get("project", False)
    require(type(project) is bool)
    if folder.pk and folder.project and not project:
        raise ValueError("A project must retain its settings.")
    goal = data.get("goal", "")
    due = data.get("due")
    complete = data.get("complete", False)
    lead = data.get("lead", 24)
    require(
        isinstance(goal, str) and len(goal) <= 700,
        "The project description is too long.",
    )
    require(
        type(complete) is bool and type(lead) is int and lead in (1, 6, 24, 48, 168)
    )
    if due not in (None, ""):
        require(isinstance(due, str) and len(due) < 50)
        due = parse_datetime(due)
        require(
            due and is_aware(due) and 1900 <= due.year <= 9998,
            "Include a valid date and time zone.",
        )
    require(
        project or not (goal or due or complete),
        "Choose a project to add a goal or deadline.",
    )
    folder.project = project
    folder.goal = goal.strip()
    folder.complete = complete
    folder.lead = lead
    folder.due = due or None


def manage(user, data):
    """Called under files()' transaction. Reject stale changes and all subtree collisions."""
    if data.get("link") or not user.is_authenticated:
        raise PermissionDenied
    lock_owner(user)
    action = data["action"]
    records = WorkspaceFolder.objects.filter(user=user)
    if action == "folder_create":
        path = canonical(data.get("path"))
        require(not records.filter(path=path).exists(), "That folder already exists.")
        ensure(user, ancestors(path))
        require(records.count() < LIMIT, "The folder limit is 1,000.")
        folder = WorkspaceFolder(user=user, path=path)
        properties(folder, data)
        folder.save()
        return dict(id=folder.id, path=folder.path)
    folder = records.select_for_update().get(id=data["id"])
    require(
        type(data.get("version")) is int and data["version"] == folder.version,
        "This folder changed. Refresh your workspace first.",
    )
    old = folder.path
    if action == "folder_remove":
        require(
            not records.filter(path__startswith=old + SEP).exists()
            and not user.file_set.filter(folder=old).exists(),
            "Move nested folders and files, including items in Trash, before removing the folder.",
        )
        folder.delete()
        return {}
    new = canonical(data.get("path"))
    properties(folder, data)
    if old != new:
        require(not within(new, old), "A folder cannot contain itself.")
        require(
            not records.filter(path=new).exists(),
            "Choose a new location. Folders cannot be merged.",
        )
        descendants = [
            f
            for f in records.select_for_update().exclude(pk=folder.pk)
            if within(f.path, old)
        ]
        children = [
            f
            for f in user.file_set.select_for_update()
            .exclude(folder="")
            .only("pk", "folder")
            if within(f.folder, old)
        ]
        for item in descendants:
            item.path = canonical(new + item.path[len(old) :])
            item.version += 1
        for item in children:
            item.folder = canonical(new + item.folder[len(old) :])
        ensure(user, ancestors(new))
        WorkspaceFolder.objects.bulk_update(
            descendants, ["path", "version"], batch_size=100
        )
        File.objects.bulk_update(children, ["folder"], batch_size=100)
        folder.path = new
    folder.version += 1
    folder.save()
    return dict(id=folder.id, path=folder.path)
