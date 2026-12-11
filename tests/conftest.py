"""Pytest fixtures and synthetic PDF helpers for DocuMind AI tests."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import List

import pymupdf
import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend.app.rag.embeddings import EmbeddingService


def build_synthetic_pdf_bytes(pages: List[str]) -> bytes:
    """Create an in-memory multi-page PDF using PyMuPDF."""
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        page.insert_textbox(pymupdf.Rect(50, 50, 560, 740), text, fontsize=11, fontname="helv")
    raw = doc.tobytes()
    doc.close()
    return raw


@pytest.fixture(scope="session")
def shared_embedding_service() -> EmbeddingService:
    """Session-scoped SentenceTransformer service so model loads once across tests."""
    return EmbeddingService("all-MiniLM-L6-v2")
