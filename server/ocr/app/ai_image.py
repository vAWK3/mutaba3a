"""MUT-1009: the AI reader's copy of a receipt, made from the pages this service already decoded (the API decodes no
image and gets no new native dependency). The pages go top to bottom into one RGB image, scaled down to a long edge of
AI_IMAGE_LONG_EDGE px, as a JPEG of at most AI_IMAGE_MAX_BYTES. This service still makes no outbound call: the API
sends the image on. Nothing here logs.
"""

from __future__ import annotations

import base64
import io

import numpy as np
from PIL import Image

#: The plan's bounds (MUT-1006): 1,400 px on the long edge, at most 1.5 MB.
AI_IMAGE_LONG_EDGE = 1_400
AI_IMAGE_MAX_BYTES = 1_500_000
_QUALITIES = (85, 75, 65, 55)
#: When even the lowest quality is too big (a very busy page), the image shrinks by this much and tries again.
_SHRINK = 0.8
_MIN_LONG_EDGE = 400


def stack(pages: list[np.ndarray]) -> Image.Image:
    """The pages one under the other, left-aligned on white, as one RGB image."""
    if not pages:
        raise ValueError("no pages")
    images = [Image.fromarray(page).convert("RGB") for page in pages]
    if len(images) == 1:
        return images[0]
    width = max(img.width for img in images)
    height = sum(img.height for img in images)
    out = Image.new("RGB", (width, height), (255, 255, 255))
    top = 0
    for img in images:
        out.paste(img, (0, top))
        top += img.height
    return out


def _scaled(img: Image.Image, long_edge: int) -> Image.Image:
    longest = max(img.width, img.height)
    if longest <= long_edge:
        return img
    ratio = long_edge / longest
    return img.resize((max(1, round(img.width * ratio)), max(1, round(img.height * ratio))), Image.LANCZOS)


def _jpeg(img: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def ai_image(pages: list[np.ndarray]) -> dict[str, str]:
    """`{mime: 'image/jpeg', base64}` for the pages: long edge at most AI_IMAGE_LONG_EDGE, at most AI_IMAGE_MAX_BYTES."""
    long_edge = AI_IMAGE_LONG_EDGE
    base = stack(pages)
    while True:
        img = _scaled(base, long_edge)
        for quality in _QUALITIES:
            data = _jpeg(img, quality)
            if len(data) <= AI_IMAGE_MAX_BYTES:
                return {"mime": "image/jpeg", "base64": base64.b64encode(data).decode("ascii")}
        if long_edge <= _MIN_LONG_EDGE:
            return {"mime": "image/jpeg", "base64": base64.b64encode(data).decode("ascii")}
        long_edge = max(_MIN_LONG_EDGE, int(long_edge * _SHRINK))
