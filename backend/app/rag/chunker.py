"""Token-aware overlapping text chunker preserving document and page provenance."""

from __future__ import annotations

import re
import uuid
from typing import List

from backend.app.models.schemas import ChunkRecord
from backend.app.rag.pdf_processor import ExtractedDocument
from backend.app.rag.prompt_builder import detect_prompt_injection

_TOKEN_RE = re.compile(r"\S+")


def count_tokens(text: str) -> int:
    """Count whitespace-delimited tokens deterministically."""
    return len(_TOKEN_RE.findall(text))


def build_excerpt(text: str, max_chars: int = 320) -> str:
    """Produce a concise, clean snippet for source citations."""
    compact = re.sub(r"\s+", " ", text).strip()
    if len(compact) <= max_chars:
        return compact
    return compact[: max_chars - 3].rstrip() + "..."


def chunk_text(
    text: str,
    chunk_size: int = 500,
    chunk_overlap: int = 100,
) -> List[str]:
    """Split text into overlapping token windows.

    Uses whitespace-delimited tokens so chunk_size (~500 tokens) and
    chunk_overlap (~100 tokens) remain deterministic, transparent, and testable
    across local and CI environments without external tokenizer downloads.
    """
    if chunk_size < 50:
        raise ValueError("chunk_size must be at least 50 tokens.")
    if chunk_overlap < 0:
        raise ValueError("chunk_overlap cannot be negative.")
    if chunk_overlap >= chunk_size:
        raise ValueError("chunk_overlap must be strictly smaller than chunk_size.")

    tokens = _TOKEN_RE.findall(text)
    if not tokens:
        return []

    if len(tokens) <= chunk_size:
        return [" ".join(tokens)]

    step = chunk_size - chunk_overlap
    chunks: List[str] = []
    start = 0
    while start < len(tokens):
        end = min(start + chunk_size, len(tokens))
        chunks.append(" ".join(tokens[start:end]))
        if end >= len(tokens):
            break
        start += step

    return chunks


def chunk_document(
    document: ExtractedDocument,
    document_id: str,
    chunk_size: int = 500,
    chunk_overlap: int = 100,
) -> List[ChunkRecord]:
    """Chunk every extracted page of a document into ChunkRecord objects."""
    records: List[ChunkRecord] = []
    running_index = 0

    for page in document.pages:
        page_chunks = chunk_text(
            page.text,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
        )
        for chunk_str in page_chunks:
            flagged = detect_prompt_injection(chunk_str)
            records.append(
                ChunkRecord(
                    chunk_id=f"{document_id}-c{running_index}-{uuid.uuid4().hex[:6]}",
                    document_id=document_id,
                    filename=document.filename,
                    page_number=page.page_number,
                    chunk_index=running_index,
                    token_count=count_tokens(chunk_str),
                    char_count=len(chunk_str),
                    text=chunk_str,
                    excerpt=build_excerpt(chunk_str),
                    injection_flagged=flagged,
                )
            )
            running_index += 1

    return records
