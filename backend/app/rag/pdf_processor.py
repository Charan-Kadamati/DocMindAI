"""PDF validation and page-aware text extraction using PyMuPDF."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import List

import pymupdf


class PDFValidationError(ValueError):
    """Raised when an uploaded PDF fails validation or cannot be parsed."""


@dataclass(frozen=True)
class ExtractedPage:
    page_number: int
    text: str


@dataclass(frozen=True)
class ExtractedDocument:
    filename: str
    file_size_bytes: int
    page_count: int
    pages: List[ExtractedPage]


_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._ -]+")


def sanitize_filename(filename: str) -> str:
    """Normalize an uploaded filename to prevent path traversal and invalid chars."""
    base = Path(filename or "document.pdf").name.strip()
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip(" .")
    if not cleaned:
        cleaned = "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:120]


def validate_pdf_bytes(
    raw_bytes: bytes,
    filename: str,
    max_upload_bytes: int,
) -> str:
    """Validate extension, size, and PDF magic header before parsing."""
    safe_name = sanitize_filename(filename)
    if not (filename or "").lower().strip().endswith(".pdf"):
        raise PDFValidationError(f"Unsupported file type for '{safe_name}'. Only .pdf files are allowed.")

    if not raw_bytes:
        raise PDFValidationError(f"Uploaded file '{safe_name}' is empty.")

    if len(raw_bytes) > max_upload_bytes:
        max_mb = max_upload_bytes / (1024 * 1024)
        raise PDFValidationError(
            f"File '{safe_name}' exceeds the maximum allowed size of {max_mb:.0f} MB."
        )

    if not raw_bytes.lstrip().startswith(b"%PDF-"):
        raise PDFValidationError(
            f"File '{safe_name}' is not a valid PDF (missing %PDF- signature)."
        )

    return safe_name


def extract_pdf_pages(
    raw_bytes: bytes,
    filename: str,
    max_upload_bytes: int = 15 * 1024 * 1024,
) -> ExtractedDocument:
    """Validate and extract cleaned text per page from PDF bytes."""
    safe_name = validate_pdf_bytes(raw_bytes, filename, max_upload_bytes)

    try:
        doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
    except Exception as exc:
        raise PDFValidationError(f"Unable to open PDF '{safe_name}': corrupted or malformed file.") from exc

    try:
        if doc.is_encrypted:
            raise PDFValidationError(
                f"PDF '{safe_name}' is password-protected or encrypted and cannot be processed."
            )

        page_count = len(doc)
        if page_count == 0:
            raise PDFValidationError(f"PDF '{safe_name}' contains zero pages.")

        extracted_pages: List[ExtractedPage] = []
        for idx in range(page_count):
            page = doc[idx]
            raw_text = page.get_text("text") or ""
            # Normalize excessive blank lines while preserving readable paragraphs
            cleaned = re.sub(r"[ \t]+", " ", raw_text)
            cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
            if cleaned:
                extracted_pages.append(ExtractedPage(page_number=idx + 1, text=cleaned))

        if not extracted_pages:
            raise PDFValidationError(
                f"No extractable text found in '{safe_name}'. Scanned image-only PDFs without an OCR text layer are unsupported."
            )

        return ExtractedDocument(
            filename=safe_name,
            file_size_bytes=len(raw_bytes),
            page_count=page_count,
            pages=extracted_pages,
        )
    finally:
        doc.close()
