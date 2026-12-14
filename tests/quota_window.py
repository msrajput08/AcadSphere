"""Pace localhost browser suites sharing a single IP, without resetting counters."""

from pathlib import Path
import os, sys, time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "siteconfig.settings")
import django

django.setup()
from academy.models import Rate
from django.utils.crypto import salted_hmac

requested = int(sys.argv[1])
assert 1 <= requested <= 15
t = time.time()
key = salted_hmac(
    "quota", f"auth/ip127.0.0.1/{int(t/60)}", algorithm="sha256"
).hexdigest()
used = Rate.objects.filter(pk=key).values_list("count", flat=True).first() or 0
if used + requested > 15:
    print("Waiting for the next login window for localhost")
    time.sleep(61 - t % 60)
