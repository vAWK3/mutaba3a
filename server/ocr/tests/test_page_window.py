"""MUT-791: a long PDF (a bank statement) is read window by window: `first_page` picks the window, `page_total` says how
many pages there are. None of these load a model."""

from __future__ import annotations

import pytest

from app import config
from app.decode import decode
from app.errors import Refusal
from test_caps import pdf_with_items, pdf_with_pages


def _five_page_statement() -> bytes:
    # MIN_PDF_TEXT_CHARS needs some text per window; each page says which page it is.
    return pdf_with_items([[(20, 150, f"Statement page {n} 01/10/26 Grocer 120.00"), (20, 100, f"Row two of page {n} 02/10/26 Fuel 80.50")] for n in range(1, 6)])


def test_without_a_first_page_the_first_window_is_read_and_the_total_is_given():
    decoded = decode(_five_page_statement(), "application/pdf")
    assert decoded.page_count == config.PDF_PAGES_READ
    assert decoded.page_total == 5
    assert decoded.pdf_text is not None and "page 1" in decoded.pdf_text and "page 3" not in decoded.pdf_text


def test_a_first_page_reads_the_window_starting_there():
    decoded = decode(_five_page_statement(), "application/pdf", first_page=3)
    assert decoded.page_total == 5
    assert decoded.pdf_text is not None
    assert "page 3" in decoded.pdf_text and "page 4" in decoded.pdf_text
    assert "page 2" not in decoded.pdf_text and "page 5" not in decoded.pdf_text


def test_the_last_window_may_be_shorter():
    decoded = decode(_five_page_statement(), "application/pdf", first_page=5)
    assert decoded.page_count == 1 and decoded.page_total == 5
    assert decoded.pdf_text is not None and "page 5" in decoded.pdf_text


def test_placed_lines_of_a_later_window_start_at_its_own_first_page():
    decoded = decode(_five_page_statement(), "application/pdf", first_page=3)
    texts = [line["text"] for line in decoded.pdf_lines]
    assert any("page 3" in t for t in texts) and not any("page 1 " in t for t in texts)


@pytest.mark.parametrize("first_page", [0, 6, 99])
def test_a_first_page_outside_the_pdf_is_unreadable(first_page):
    with pytest.raises(Refusal) as refused:
        decode(_five_page_statement(), "application/pdf", first_page=first_page)
    assert refused.value.code == "unreadable"


def test_an_image_has_one_page():
    with pytest.raises(Refusal):
        decode(pdf_with_pages(1), "image/png", first_page=2)


def test_the_page_cap_still_refuses_a_pdf_whatever_the_window():
    with pytest.raises(Refusal) as refused:
        decode(pdf_with_pages(config.MAX_PDF_PAGES + 1), "application/pdf", first_page=1)
    assert refused.value.code == "too_large"


def test_the_http_header_picks_the_window(client):
    response = client.post("/v1/read", content=_five_page_statement(), headers={"content-type": "application/pdf", "x-first-page": "3"})
    assert response.status_code == 200
    body = response.json()
    assert body["pageTotal"] == 5 and body["pages"] == 2
    assert "page 3" in body["pdfText"]


def test_a_bad_header_reads_from_the_first_page(client):
    response = client.post("/v1/read", content=_five_page_statement(), headers={"content-type": "application/pdf", "x-first-page": "abc"})
    assert response.status_code == 200
    assert "page 1" in response.json()["pdfText"]


def test_each_placed_line_names_the_page_it_was_read_on():
    decoded = decode(_five_page_statement(), "application/pdf", first_page=3)
    pages = {line["page"] for line in decoded.pdf_lines}
    assert pages == {3, 4}
    for line in decoded.pdf_lines:
        assert f"page {line['page']}" in line["text"]
