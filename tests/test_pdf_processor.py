"""Tests for PDF validation and PyMuPDF text extraction."""

from __future__ import annotations

import pymupdf
import pytest

from backend.app.rag.pdf_processor import PDFValidationError, extract_pdf_pages
from tests.conftest import build_synthetic_pdf_bytes


def test_extract_valid_multipage_pdf():
    pdf_bytes = build_synthetic_pdf_bytes(
        [
            "Page one covers NovaSphere SLA targets of 99.95 percent availability.",
            "Page two covers FAISS IndexFlatIP vector search and L2 normalization.",
        ]
    )
    doc = extract_pdf_pages(pdf_bytes, "architecture_spec.pdf")
    assert doc.filename == "architecture_spec.pdf"
    assert doc.page_count == 2
    assert len(doc.pages) == 2
    assert doc.pages[0].page_number == 1
    assert "99.95" in doc.pages[0].text
    assert doc.pages[1].page_number == 2
    assert "FAISS" in doc.pages[1].text


def test_reject_non_pdf_extension():
    with pytest.raises(PDFValidationError, match="Only .pdf files are allowed"):
        extract_pdf_pages(b"%PDF-1.4 fake", "notes.txt")


def test_reject_invalid_magic_header():
    with pytest.raises(PDFValidationError, match="missing %PDF- signature"):
        extract_pdf_pages(b"NOT_A_PDF_FILE", "bad.pdf")


def test_reject_oversized_pdf():
    pdf_bytes = build_synthetic_pdf_bytes(["Hello world"])
    with pytest.raises(PDFValidationError, match="exceeds the maximum allowed size"):
        extract_pdf_pages(pdf_bytes, "large.pdf", max_upload_bytes=100)


def test_reject_corrupt_pdf_bytes():
    with pytest.raises(PDFValidationError, match="corrupted or malformed"):
        extract_pdf_pages(b"%PDF-1.4\n%%%corrupted-garbage-bytes", "corrupt.pdf")


def test_reject_image_only_empty_text_pdf():
    doc = pymupdf.open()
    doc.new_page()  # blank page with no text layer
    raw = doc.tobytes()
    doc.close()
    with pytest.raises(PDFValidationError, match="No extractable text found"):
        extract_pdf_pages(raw, "scanned.pdf")


def test_scanned_image_pdf_ocr_fallback():
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.draw_rect(pymupdf.Rect(40, 40, 260, 140), color=(0, 0, 0), fill=(0.9, 0.9, 0.9))
    raw_scanned = doc.tobytes()
    doc.close()

    # Without an OCR callback, image/drawing-only PDFs still reject cleanly
    with pytest.raises(PDFValidationError):
        extract_pdf_pages(raw_scanned, "scanned_scan.pdf")

    seen_calls = []

    def fake_ocr(page_num: int, img_bytes: bytes) -> str:
        seen_calls.append((page_num, len(img_bytes)))
        return f"Scanned Page {page_num}: Quarterly SOC2 audit passed with zero critical findings."

    extracted = extract_pdf_pages(raw_scanned, "scanned_scan.pdf", ocr_page_fn=fake_ocr)
    assert extracted.used_ocr is True
    assert len(seen_calls) == 1
    assert seen_calls[0][1] > 100
    assert extracted.page_count == 1
    assert "Quarterly SOC2 audit" in extracted.pages[0].text
