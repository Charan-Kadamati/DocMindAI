"""Tests for overlapping token-aware chunking."""

from __future__ import annotations

import pytest

from backend.app.rag.chunker import chunk_document, chunk_text, count_tokens
from backend.app.rag.pdf_processor import ExtractedDocument, ExtractedPage


def test_chunk_overlap_and_size_preserved():
    words = [f"tok{i}" for i in range(1100)]
    text = " ".join(words)

    chunks = chunk_text(text, chunk_size=500, chunk_overlap=100)
    # Windows: [0..500), [400..900), [800..1100)
    assert len(chunks) == 3
    assert count_tokens(chunks[0]) == 500
    assert count_tokens(chunks[1]) == 500
    assert count_tokens(chunks[2]) == 300

    # Verify exact 100-token overlap between chunk 0 and chunk 1
    c0_tail = chunks[0].split()[-100:]
    c1_head = chunks[1].split()[:100]
    assert c0_tail == c1_head


def test_chunk_document_preserves_page_provenance():
    doc = ExtractedDocument(
        filename="sample.pdf",
        file_size_bytes=1024,
        page_count=2,
        pages=[
            ExtractedPage(page_number=1, text="First page content about embeddings."),
            ExtractedPage(page_number=2, text="Second page content about Gemini synthesis."),
        ],
    )
    records = chunk_document(doc, document_id="doc123", chunk_size=500, chunk_overlap=100)
    assert len(records) == 2
    assert records[0].page_number == 1
    assert records[1].page_number == 2
    assert records[0].document_id == "doc123"
    assert records[0].filename == "sample.pdf"


def test_invalid_chunk_parameters_raise():
    with pytest.raises(ValueError):
        chunk_text("hello world", chunk_size=100, chunk_overlap=100)
    with pytest.raises(ValueError):
        chunk_text("hello world", chunk_size=30, chunk_overlap=5)
    with pytest.raises(ValueError):
        chunk_text("hello world", chunk_size=100, chunk_overlap=-1)
