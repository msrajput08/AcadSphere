FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY build.mjs ./
COPY public/core.mjs ./public/core.mjs
COPY web ./web
RUN npm run build

FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 libtesseract5 tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mar tesseract-ocr-fra tesseract-ocr-spa tesseract-ocr-deu fonts-dejavu-core fonts-lohit-deva && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home study
COPY . .
COPY --from=build /app/static/dist ./static/dist
COPY --from=build /app/classroom.html ./classroom.html
RUN python manage.py collectstatic --noinput && rm -f .local-key && mkdir -p /app/outbox /srv/convert && chown study:study /app /app/outbox /srv/convert
USER study
# Language data packages do not depend on the OCR shared library.
# Load all six at build time as the same unprivileged user as the converter.
RUN python - <<'PYTHON'
from academy.documents import ScanOCR, OCR_LANGUAGES
for language in OCR_LANGUAGES:
    engine = ScanOCR(language)
    engine.delete(engine.handle)
    print("OCR engine ready", language)
PYTHON
EXPOSE 8000
CMD ["gunicorn", "--no-control-socket", "siteconfig.wsgi:application", "-b", "0.0.0.0:8000", "-w", "2", "--threads", "3", "--timeout", "40"]
