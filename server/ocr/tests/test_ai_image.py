"""MUT-1009: the AI reader's image (X-Ai-Image: only): the decoded pages as one downscaled JPEG, or a text PDF's text,
with no OCR run and no outbound call. None of these load a model."""

from __future__ import annotations

import base64
import io
import logging

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.ai_image import AI_IMAGE_LONG_EDGE, AI_IMAGE_MAX_BYTES, ai_image, stack
from app.config import Settings
from app.main import create_app
from app.pipeline import ENGINE_AI_IMAGE, ENGINE_PDF_TEXT, read_for_ai
from test_caps import pdf_with_items, pdf_with_pages


def _png(width: int, height: int, noisy: bool = False) -> bytes:
    rng = np.random.default_rng(7)
    pixels = rng.integers(0, 256, (height, width, 3), dtype=np.uint8) if noisy else np.full((height, width, 3), 240, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(pixels).save(buf, format="PNG")
    return buf.getvalue()


def _decoded(image: dict) -> Image.Image:
    assert image["mime"] == "image/jpeg"
    data = base64.b64decode(image["base64"], validate=True)
    assert len(data) <= AI_IMAGE_MAX_BYTES
    img = Image.open(io.BytesIO(data))
    assert img.format == "JPEG"
    return img


def test_a_large_page_is_scaled_to_the_long_edge():
    img = _decoded(ai_image([np.full((3000, 2000, 3), 255, dtype=np.uint8)]))
    assert max(img.size) == AI_IMAGE_LONG_EDGE
    assert img.size == (933, 1400)


def test_a_small_page_is_not_upscaled():
    img = _decoded(ai_image([np.full((600, 400, 3), 255, dtype=np.uint8)]))
    assert img.size == (400, 600)


def test_noise_that_would_pass_the_byte_cap_is_compressed_or_shrunk_under_it():
    rng = np.random.default_rng(1)
    _decoded(ai_image([rng.integers(0, 256, (2000, 1400, 3), dtype=np.uint8)]))


def test_pages_stack_top_to_bottom_on_white():
    out = stack([np.zeros((10, 20, 3), dtype=np.uint8), np.zeros((5, 10, 3), dtype=np.uint8)])
    assert out.size == (20, 15)
    assert out.getpixel((15, 12)) == (255, 255, 255)
    assert out.getpixel((5, 12)) == (0, 0, 0)


def test_an_image_answers_its_ai_image_and_no_ocr_lines():
    result = read_for_ai(_png(1600, 3200), "image/png")
    assert result["engine"] == ENGINE_AI_IMAGE
    assert result["lines"] == [] and result["qr"] == [] and result["pages"] == 1
    assert "pdfText" not in result
    assert max(_decoded(result["aiImage"]).size) == AI_IMAGE_LONG_EDGE


def test_a_text_pdf_answers_its_text_never_an_image():
    result = read_for_ai(pdf_with_items([[(20, 150, "Grocer Ltd 01/10/26 Total 120.00"), (20, 100, "Thank you for shopping")]]), "application/pdf")
    assert result["engine"] == ENGINE_PDF_TEXT
    assert "Grocer" in result["pdfText"]
    assert "aiImage" not in result


def test_a_scanned_pdf_answers_its_rasterised_pages_as_one_image():
    result = read_for_ai(pdf_with_pages(2), "application/pdf")
    assert result["engine"] == ENGINE_AI_IMAGE and result["pages"] == 2
    _decoded(result["aiImage"])


def test_nothing_from_the_file_is_logged(caplog):
    caplog.set_level(logging.DEBUG)
    read_for_ai(pdf_with_items([[(20, 150, "ZZSECRETVENDOR 01/10/26 Total 120.00")]]), "application/pdf")
    assert "ZZSECRETVENDOR" not in caplog.text
    assert all("ZZSECRETVENDOR" not in str(getattr(r, "stats", "")) for r in caplog.records)


@pytest.fixture(scope="module")
def stub_client():
    with TestClient(create_app(Settings(deadline_s=5.0, worker="inline"), factory="slow_reader:SlowReader")) as c:
        yield c


def test_the_http_header_asks_for_the_ai_image(stub_client):
    response = stub_client.post("/v1/read", content=_png(800, 1200), headers={"content-type": "image/png", "x-ai-image": "only"})
    assert response.status_code == 200
    body = response.json()
    assert body["engine"] == ENGINE_AI_IMAGE
    _decoded(body["aiImage"])


def test_without_the_header_the_read_is_as_before(stub_client):
    response = stub_client.post("/v1/read", content=b"fine", headers={"content-type": "image/png"})
    assert response.status_code == 200
    assert "aiImage" not in response.json()


def test_the_ai_image_keeps_the_decode_refusals(stub_client):
    response = stub_client.post("/v1/read", content=b"not an image", headers={"content-type": "image/png", "x-ai-image": "only"})
    assert response.status_code == 422
    assert response.json() == {"error": "unreadable"}
