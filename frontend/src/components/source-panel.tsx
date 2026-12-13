"use client";

import React, { useEffect, useRef } from "react";
import { ArrowUpRight, FileText, ListFilter, X } from "lucide-react";
import type { CitationItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PdfPageViewer, type PdfPreviewTarget } from "./pdf-page-viewer";
import { Button } from "./ui/primitives";

interface SourcePanelProps {
  citations: CitationItem[];
  evidenceNote?: string;
  highlightedChunkId?: string | null;
  pdfTarget?: PdfPreviewTarget | null;
  panelTab: "evidence" | "pdf";
  onChangeTab: (tab: "evidence" | "pdf") => void;
  onOpenCitationInPdf?: (citation: CitationItem) => void;
  onExpandPdfModal?: (target: PdfPreviewTarget) => void;
  onClose: () => void;
}

export function SourcePanel({
  citations,
  evidenceNote,
  highlightedChunkId,
  pdfTarget,
  panelTab,
  onChangeTab,
  onOpenCitationInPdf,
  onExpandPdfModal,
  onClose,
}: SourcePanelProps) {
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (panelTab === "evidence" && highlightedChunkId && itemRefs.current[highlightedChunkId]) {
      itemRefs.current[highlightedChunkId]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [highlightedChunkId, panelTab]);

  return (
    <aside
      aria-label="Retrieved sources and citations"
      className="animate-fade-in flex h-full w-full flex-col border-l border-[var(--border)] bg-[var(--surface)]"
    >
      {/* Header with docked split-view tabs */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-3">
        <div
          role="tablist"
          aria-label="Source inspector mode"
          className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--background)] p-0.5 text-[11px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === "evidence"}
            onClick={() => onChangeTab("evidence")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer",
              panelTab === "evidence"
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            <ListFilter className="h-3 w-3" />
            <span>Evidence</span>
            <span className="font-mono text-[10px] tabular-nums opacity-75">
              {citations.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === "pdf"}
            onClick={() => onChangeTab("pdf")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer",
              panelTab === "pdf"
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            <FileText className="h-3 w-3" />
            <span>PDF</span>
          </button>
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Collapse sources panel"
          className="h-8 w-8 sm:h-6 sm:w-6"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {panelTab === "pdf" ? (
        <div className="min-h-0 flex-1">
          {pdfTarget ? (
            <PdfPageViewer
              key={`${pdfTarget.documentId}:${pdfTarget.pageNumber}:${
                pdfTarget.highlightExcerpt || ""
              }`}
              target={pdfTarget}
              compact
              onExpand={onExpandPdfModal}
            />
          ) : (
            <div className="px-4 py-10 text-center text-xs leading-relaxed text-[var(--muted-foreground)]">
              Select a PDF in the sidebar or click any retrieved citation to inspect highlighted
              pages side-by-side.
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto">
            {evidenceNote && (
              <div className="border-b border-[var(--border)] px-4 py-2.5 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                {evidenceNote}
              </div>
            )}

            {citations.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs leading-relaxed text-[var(--muted-foreground)]">
                Verbatim PDF excerpts, cosine similarity, and BM25 keyword scores appear here after
                you ask a question.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {citations.map((cite, idx) => {
                  const isHighlighted = highlightedChunkId === cite.chunk_id;
                  const scoreTone =
                    cite.score_label === "High"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : cite.score_label === "Moderate"
                        ? "text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)]";

                  return (
                    <article
                      key={`${cite.chunk_id}-${idx}`}
                      ref={(el) => {
                        itemRefs.current[cite.chunk_id] = el;
                      }}
                      onClick={() => onOpenCitationInPdf?.(cite)}
                      className={cn(
                        "px-4 py-3.5 transition-colors",
                        onOpenCitationInPdf &&
                          "hover:bg-black/[0.03] dark:hover:bg-white/[0.04] cursor-pointer",
                        isHighlighted &&
                          "border-l-2 border-l-[var(--foreground)] bg-[var(--surface-muted)]"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] tabular-nums text-[var(--muted-foreground)]">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span
                              className="truncate text-xs font-medium text-[var(--foreground)]"
                              title={cite.filename}
                            >
                              {cite.filename}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className="text-[var(--muted-foreground)]">
                            p.{cite.page_number}
                          </span>
                          <span className={cn("font-medium", scoreTone)}>
                            {cite.similarity_score.toFixed(3)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--muted-foreground)]">
                        <span>
                          {cite.match_source}
                          {cite.bm25_score > 0 ? ` · bm25 ${cite.bm25_score.toFixed(2)}` : ""}
                        </span>
                        <span className={cn("font-sans text-[10px] font-medium", scoreTone)}>
                          {cite.score_label}
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-[var(--foreground)]/85">
                        {cite.excerpt}
                      </p>

                      {onOpenCitationInPdf && (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenCitationInPdf(cite);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                          >
                            View in PDF (p.{cite.page_number})
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border)] px-4 py-2.5 text-[11px] leading-snug text-[var(--muted-foreground)]">
            Verbatim PDF excerpts only. Ranked by FAISS cosine + BM25 RRF.
          </div>
        </>
      )}
    </aside>
  );
}
