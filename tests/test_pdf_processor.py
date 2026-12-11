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
