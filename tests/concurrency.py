"""Exercise concurrent production quota logic in a disposable local SQLite file."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest.mock import patch
import os, sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.pop("PGHOST", None)
os.environ["APP_ENV"] = "local"
os.environ["DJANGO_SETTINGS_MODULE"] = "siteconfig.settings"
import django
from django.conf import settings
from django.core.management import call_command
from django.db import connections

with TemporaryDirectory() as temp:
    assert settings.DATABASES["default"]["ENGINE"] == "django.db.backends.sqlite3"
    settings.DATABASES["default"]["NAME"] = str(Path(temp) / "parallel.sqlite3")
    django.setup()
    from academy.middleware import take
    from academy.models import Operation

    call_command("migrate", verbosity=0, interactive=False)
    barrier = Barrier(8, timeout=30)

    def submit(i):
        try:
            barrier.wait()
            return [take("sync", "same editor", 29) for _ in range(8)]
        finally:
            connections.close_all()

    with patch("academy.middleware.time", return_value=240), ThreadPoolExecutor(
        max_workers=8
    ) as pool:
        results = list(pool.map(submit, range(8)))
    assert sum(map(sum, results)) == 29
    assert Operation.objects.filter(code="limit.sync").count() == 1
    connections.close_all()
    print(
        "PASS eight concurrent SQLite writers, 64 attempts, 29 admissions and one warning"
    )
