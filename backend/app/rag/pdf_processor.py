"""PDF validation and page-aware text extraction using PyMuPDF."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, List, Optional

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
    used_ocr: bool = False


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
    ocr_page_fn: Optional[Callable[[int, bytes], str]] = None,
    max_ocr_pages: int = 10,
) -> ExtractedDocument:
    """Validate and extract cleaned text per page from PDF bytes (with optional scanned-PDF OCR fallback)."""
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

        used_ocr = False
        if not extracted_pages and ocr_page_fn is not None and page_count <= max_ocr_pages:
            # Attempt multimodal OCR only when pages contain embedded visual content (images/drawings)
            for idx in range(page_count):
                page = doc[idx]
                if not page.get_images() and not page.get_drawings():
                    continue
                pix = page.get_pixmap(dpi=130, alpha=False)
                ocr_raw = (ocr_page_fn(idx + 1, pix.tobytes("png")) or "").strip()
                ocr_clean = re.sub(r"[ \t]+", " ", ocr_raw)
                ocr_clean = re.sub(r"\n{3,}", "\n\n", ocr_clean).strip()
                if ocr_clean:
                    extracted_pages.append(ExtractedPage(page_number=idx + 1, text=ocr_clean))
                    used_ocr = True

        if not extracted_pages:
            raise PDFValidationError(
                f"No extractable text found in '{safe_name}'. Scanned image-only PDFs require Gemini OCR or an embedded text layer."
            )

        return ExtractedDocument(
            filename=safe_name,
            file_size_bytes=len(raw_bytes),
            page_count=page_count,
            pages=extracted_pages,
            used_ocr=used_ocr,
        )
    finally:
        doc.close()


def _extract_highlight_phrases(highlight_text: str) -> List[str]:
    """Extract clean search phrases from a retrieved excerpt so PDF line-wraps still match."""
    cleaned = re.sub(r"\s+", " ", highlight_text or "").strip().strip(".")
    if not cleaned:
        return []

    phrases: List[str] = []
    seen: set[str] = set()
    # First try clause chunks (split on sentence/line boundaries), then sliding 5-word phrases
    clauses = re.split(r"(?<=[.!?])\s+|\s*\|\s*", cleaned)
    for clause in clauses:
        words = clause.strip().split()
        if 3 <= len(words) <= 10:
            candidate = " ".join(words)
            if candidate.lower() not in seen:
                seen.add(candidate.lower())
                phrases.append(candidate)
        elif len(words) > 10:
            for start in range(0, len(words) - 4, 5):
                candidate = " ".join(words[start : start + 6])
                if candidate.lower() not in seen:
                    seen.add(candidate.lower())
                    phrases.append(candidate)
                if len(phrases) >= 8:
                    break
        if len(phrases) >= 8:
            break

    if not phrases:
        words = cleaned.split()
        if words:
            phrases.append(" ".join(words[: min(6, len(words))]))
    return phrases[:8]


def render_pdf_page_png(
    pdf_source: Path | bytes,
    page_number: int,
    highlight_text: str | None = None,
    dpi: int = 150,
) -> bytes:
    """Render a 1-indexed PDF page to PNG bytes, optionally highlighting matching excerpt text."""
    clamped_dpi = max(72, min(dpi, 220))
    doc = (
        pymupdf.open(pdf_source)
        if isinstance(pdf_source, Path)
        else pymupdf.open(stream=pdf_source, filetype="pdf")
    )
    try:
        if page_number < 1 or page_number > len(doc):
            raise PDFValidationError(
                f"Requested page {page_number} is out of range (1..{len(doc)})."
            )
        page = doc[page_number - 1]

        if highlight_text:
            highlighted = 0
            for phrase in _extract_highlight_phrases(highlight_text):
                rects = page.search_for(phrase)
                for rect in rects[:6]:
                    annot = page.add_highlight_annot(rect)
                    annot.set_colors(stroke=(1.0, 0.85, 0.25))
                    annot.set_opacity(0.45)
                    annot.update()
                    highlighted += 1
                if highlighted >= 12:
                    break

        pixmap = page.get_pixmap(dpi=clamped_dpi, alpha=False)
        return pixmap.tobytes("png")
    finally:
        doc.close()
