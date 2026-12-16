"""Run inside the built image to test real packaged models without network access."""

import io, json, base64
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from academy.convert_service import local
from academy.documents import OCR_LANGUAGES

samples = {
    "eng": "Academic report",
    "fra": "Rapport scientifique",
    "deu": "Wissenschaftlicher Bericht",
    "spa": "Informe científico",
    "mar": "अभ्यास",
    "hin": "भारत",
}
assert set(samples) == set(OCR_LANGUAGES)
for code, label in samples.items():
    indic = code in ("mar", "hin")
    font = (
        str(next(Path("/usr/share/fonts").rglob("*Devanagari*.ttf")))
        if indic
        else "DejaVuSans.ttf"
    )
    im = Image.new("RGB", (1480, 480), "white")
    draw = ImageDraw.Draw(im)
    draw.text((50, 65), label + " 735", font=ImageFont.truetype(font, 66), fill="black")
    stream = io.BytesIO()
    im.save(stream, "PDF", resolution=150)
    payload = {
        "ext": "pdf",
        "data": base64.b64encode(stream.getvalue()).decode(),
        "ocrLanguage": code,
    }
    result = json.loads(local("import", json.dumps(payload).encode()))
    assert result["ocrLanguage"] == code and result["ocr"][0]["recognized"], (
        code,
        result,
    )
    text = result["html"]
    if indic:
        assert any("\u0900" <= c <= "\u097f" for c in text), (code, text)
    else:
        assert label.split()[0] in text and "735" in text, (code, text)
    print("PASS isolated OCR", code, result["ocr"][0]["confidence"], text)
