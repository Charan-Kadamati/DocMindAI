"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, Cpu } from "lucide-react";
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
      "Hallucinations occur when an LLM guesses unsupported facts. Grounding counters this with low temperature (0.2), mandatory citations, and an abstention threshold (0.20).",
  },
];

export default function HowItWorksPage() {
  const [selectedStageId, setSelectedStageId] = useState(PIPELINE_STAGES[0].id);
  const [activeTab, setActiveTab] = useState<"pipeline" | "concepts">("pipeline");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sessionState, setSessionState] = useState<DocumentListResponse | null>(null);

  useEffect(() => {
    void fetchHealth().then(setHealth).catch(() => null);
    void fetchSessionState().then(setSessionState).catch(() => null);
  }, []);

  const activeIndex = Math.max(
    0,
    PIPELINE_STAGES.findIndex((s) => s.id === selectedStageId)
  );
  const activeStage = PIPELINE_STAGES[activeIndex] || PIPELINE_STAGES[0];
  const latestTelemetry = [...(sessionState?.chat_history || [])]
    .reverse()
    .find((m) => m.role === "assistant" && m.telemetry)?.telemetry;

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <HeaderNav health={health} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        {/* Clean Header + Compact Inline Live Telemetry */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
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
            <p className="mt-1 max-w-xl text-sm text-[var(--muted-foreground)]">
              Inspect how PDFs move through extraction, hybrid indexing, and grounded LLM synthesis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
              <span>{sessionState?.total_documents ?? 0} docs</span>
              <span>&middot;</span>
              <span>{sessionState?.indexed_vectors ?? 0} vecs</span>
              <span>&middot;</span>
              <span>{sessionState?.embedding_dimensions ?? 384}-d</span>
              {latestTelemetry && (
                <>
                  <span>&middot;</span>
                  <span className="text-[var(--foreground)]">
                    {latestTelemetry.retrieval_time_ms}ms / {latestTelemetry.llm_time_ms}ms
                  </span>
                </>
              )}
            </div>
            <Link href="/workspace">
              <Button variant="primary">Open Workspace</Button>
            </Link>
          </div>
        </div>

        {/* Clean Tab Switcher */}
        <div
          role="tablist"
          aria-label="Architecture view"
          className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "pipeline"}
            onClick={() => setActiveTab("pipeline")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer",
              activeTab === "pipeline"
                ? "bg-[var(--surface-elevated)] text-[var(--foreground)] shadow-2xs"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            <Cpu className="h-3.5 w-3.5" />
            Pipeline Stages
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "concepts"}
            onClick={() => setActiveTab("concepts")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer",
              activeTab === "concepts"
                ? "bg-[var(--surface-elevated)] text-[var(--foreground)] shadow-2xs"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Core Concepts
          </button>
        </div>

        {activeTab === "pipeline" ? (
          /* Clean 2-Column Master-Detail Pipeline Explorer */
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-5">
              {PIPELINE_STAGES.map((stage) => {
                const isActive = stage.id === activeStage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setSelectedStageId(stage.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer",
                      isActive
                        ? "bg-[var(--surface-elevated)] text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]/50 hover:text-[var(--foreground)]"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          isActive
                            ? "font-semibold text-sky-600 dark:text-sky-400"
                            : "text-[var(--muted-foreground)]"
                        )}
                      >
                        {stage.step}
                      </span>
                      <span className="text-[13px] font-medium">{stage.title}</span>
                    </div>
                    {isActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-6 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                    Stage {activeStage.step} of {PIPELINE_STAGES.length}
                  </span>
                  <code className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--foreground)]">
                    {activeStage.module}
                  </code>
                </div>

                <h2 className="mt-3 text-lg font-semibold tracking-tight text-[var(--foreground)]">
                  {activeStage.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--foreground)]/90">
                  {activeStage.summary}
                </p>
                <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {activeStage.detail}
                </p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={activeIndex === 0}
                  onClick={() => setSelectedStageId(PIPELINE_STAGES[activeIndex - 1].id)}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={activeIndex === PIPELINE_STAGES.length - 1}
                  onClick={() => setSelectedStageId(PIPELINE_STAGES[activeIndex + 1].id)}
                >
                  Next stage
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        ) : (
          /* Spacious 2-Column Concepts Grid */
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {CONCEPTS.map((c) => (
              <div
                key={c.term}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-5"
              >
                <h2 className="text-sm font-semibold text-[var(--foreground)]">{c.term}</h2>
                <p className="mt-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {c.explanation}
                </p>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
