"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { HeaderNav } from "@/components/header-nav";
import { Button } from "@/components/ui/primitives";
import { fetchHealth, fetchSessionState } from "@/lib/api";
import type { DocumentListResponse, HealthResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

const PIPELINE_STAGES = [
  {
    id: "upload",
    step: "01",
    title: "PDF Upload",
    module: "backend/app/api/routes.py",
    summary: "Validates .pdf extension, <= 15 MB size, %PDF- header, and UUID session limits.",
    detail:
      "Uploaded files are isolated under the caller's X-Session-ID UUID. Multi-file batches are validated atomically before mutating session state.",
  },
  {
    id: "extract",
    step: "02",
    title: "Text Extraction",
    module: "backend/app/rag/pdf_processor.py",
    summary: "PyMuPDF extracts text per page while retaining filename and 1-indexed page numbers.",
    detail:
      "Encrypted or image-only PDFs with zero extractable text are rejected cleanly with HTTP 400 instead of indexing empty pages.",
  },
  {
    id: "chunk",
    step: "03",
    title: "Overlapping Chunking",
    module: "backend/app/rag/chunker.py",
    summary: "Splits page text into configurable overlapping token windows (500 size / 100 overlap).",
    detail:
      "Overlapping tokens preserve context across chunk boundaries while flagging instruction-like prompt-injection text.",
  },
  {
    id: "embed",
    step: "04",
    title: "Sentence Transformers",
    module: "backend/app/rag/embeddings.py",
    summary: "Encodes every chunk via all-MiniLM-L6-v2 into L2-normalized 384-d float32 vectors.",
    detail:
      "Unit normalization (norm = 1.0) ensures inner product search equals exact cosine similarity in [-1.0, 1.0].",
  },
  {
    id: "faiss",
    step: "05",
    title: "FAISS Indexing",
    module: "backend/app/rag/vector_store.py",
    summary: "Stores vectors in a session-scoped FAISS IndexFlatIP.",
    detail:
      "Exact inner product search guarantees 100% recall for session collections. Untrusted .faiss binaries are never deserialized; indexes rebuild from validated float32 numpy arrays.",
  },
  {
    id: "retrieve",
    step: "06",
    title: "Hybrid Retrieval",
    module: "backend/app/rag/retriever.py",
    summary: "Fuses FAISS cosine search and BM25 lexical search via Reciprocal Rank Fusion.",
    detail:
      "Combines dense semantic similarity with BM25 exact keyword matching (lexical_search.py) so exact names, acronyms, and numbers still match strongly alongside conceptual queries.",
  },
  {
    id: "gemini",
    step: "07",
    title: "Gemini LLM",
    module: "backend/app/rag/llm_client.py",
    summary: "Wraps retrieved excerpts in <retrieved_context> tags and calls Google Gemini.",
    detail:
      "Uses the official google-genai SDK (temperature 0.2, 30s timeout) with system instructions treating PDF text strictly as untrusted reference data.",
  },
  {
    id: "answer",
    step: "08",
    title: "Grounded Answer",
    module: "backend/app/rag/pipeline.py",
    summary: "Returns Markdown answer, inline [Doc, p. X] citations, and live telemetry.",
    detail:
      "Abstains cleanly when evidence is missing or below threshold; upstream API errors surface transparently without fabricated fallbacks.",
  },
];

const CONCEPTS = [
  {
    term: "Dense Embeddings",
    explanation:
      "A 384-number semantic fingerprint produced by all-MiniLM-L6-v2. Phrases with similar meaning—such as 'uptime SLA' and 'availability target'—map close together in vector space.",
  },
  {
    term: "Cosine Similarity",
    explanation:
      "Measures angular alignment between query and chunk vectors from -1.0 to 1.0. Because vectors are L2-normalized, dot product equals cosine similarity directly.",
  },
  {
    term: "Chunk Overlap",
    explanation:
      "Repeating 100 trailing tokens from chunk N at the start of chunk N+1 (when size is 500) so facts spanning boundaries stay intact inside at least one chunk.",
  },
  {
    term: "Top-K Retrieval",
    explanation:
      "Selecting only the K highest-scoring chunks (default K=5) to ground the LLM prompt while keeping latency and token usage bounded.",
  },
  {
    term: "Hybrid Search (BM25 + FAISS RRF)",
    explanation:
      "Dense embeddings capture synonyms and meaning, while BM25 excels at exact acronyms, IDs, and numbers (such as 'NS-ENG-2026-V2.4' or 'Priya Nair'). Reciprocal Rank Fusion merges both ranked lists.",
  },
  {
    term: "Hallucination & Grounding",
    explanation:
      "Hallucinations occur when an LLM guesses unsupported facts. Grounding counters this with low temperature (0.2), mandatory citations, and an abstention threshold (0.22).",
  },
];

export default function HowItWorksPage() {
  const [selectedStageId, setSelectedStageId] = useState(PIPELINE_STAGES[0].id);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sessionState, setSessionState] = useState<DocumentListResponse | null>(null);

  useEffect(() => {
    void fetchHealth().then(setHealth).catch(() => null);
    void fetchSessionState().then(setSessionState).catch(() => null);
  }, []);

  const activeStage =
    PIPELINE_STAGES.find((s) => s.id === selectedStageId) || PIPELINE_STAGES[0];
  const latestTelemetry = [...(sessionState?.chat_history || [])]
    .reverse()
    .find((m) => m.role === "assistant" && m.telemetry)?.telemetry;

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <HeaderNav health={health} />

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
          <div>
            <Link
              href="/workspace"
              className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to workspace
            </Link>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              RAG Pipeline Architecture
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[var(--muted-foreground)]">
              Every stage below maps directly to the Python modules executing document ingestion,
              FAISS vector retrieval, and grounded Gemini synthesis.
            </p>
          </div>
          <Link href="/workspace">
            <Button variant="primary">Open Workspace</Button>
          </Link>
        </div>

        {/* Clean Hairline Pipeline Grid + Inspector */}
        <section className="space-y-4">
          <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
            Execution Pipeline (Select Stage)
          </h2>

          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STAGES.map((stage) => {
              const isActive = stage.id === activeStage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  className={cn(
                    "flex flex-col items-start p-4 text-left cursor-pointer",
                    isActive
                      ? "bg-[var(--surface-muted)]"
                      : "bg-[var(--surface-elevated)] hover:bg-[var(--surface)]"
                  )}
                >
                  <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    {stage.step}
                  </span>
                  <div className="mt-1 text-sm font-medium text-[var(--foreground)]">
                    {stage.title}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
                    {stage.summary}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[var(--muted-foreground)]">
                  {activeStage.step}
                </span>
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  {activeStage.title}
                </h3>
              </div>
              <code className="rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]">
                {activeStage.module}
              </code>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
              {activeStage.detail}
            </p>
          </div>
        </section>

        {/* Live Session Telemetry Strip */}
        <section className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
            Live Session Index Telemetry
          </h2>
          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] sm:grid-cols-4 sm:divide-y-0">
            <div className="p-4">
              <div className="text-xs text-[var(--muted-foreground)]">Indexed Documents</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {sessionState?.total_documents ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[var(--muted-foreground)]">Indexed Vectors</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {sessionState?.indexed_vectors ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[var(--muted-foreground)]">Embedding Dim</div>
              <div className="mt-1 font-mono text-lg font-semibold">
                {sessionState?.embedding_dimensions ?? 384}-d
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-[var(--muted-foreground)]">Last Retrieval / LLM</div>
              <div className="mt-1 font-mono text-sm font-semibold">
                {latestTelemetry
                  ? `${latestTelemetry.retrieval_time_ms}ms / ${latestTelemetry.llm_time_ms}ms`
                  : "No query yet"}
              </div>
            </div>
          </div>
        </section>

        {/* Core RAG Glossary */}
        <section className="space-y-3 pb-8">
          <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
            Core Concepts in Plain English
          </h2>
          <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)]">
            {CONCEPTS.map((c) => (
              <div key={c.term} className="grid gap-2 p-4 sm:grid-cols-3 sm:gap-6">
                <h3 className="text-xs font-semibold text-[var(--foreground)]">{c.term}</h3>
                <p className="text-xs leading-relaxed text-[var(--muted-foreground)] sm:col-span-2">
                  {c.explanation}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
