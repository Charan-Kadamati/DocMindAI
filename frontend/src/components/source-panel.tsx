"use client";

import React, { useEffect, useRef } from "react";
import { ArrowUpRight, X } from "lucide-react";
import type { CitationItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge, Button } from "./ui/primitives";

interface SourcePanelProps {
  citations: CitationItem[];
  evidenceNote?: string;
  highlightedChunkId?: string | null;
  onOpenCitationInPdf?: (citation: CitationItem) => void;
  onClose: () => void;
}

export function SourcePanel({
  citations,
  evidenceNote,
  highlightedChunkId,
  onOpenCitationInPdf,
  onClose,
}: SourcePanelProps) {
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (highlightedChunkId && itemRefs.current[highlightedChunkId]) {
      itemRefs.current[highlightedChunkId]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [highlightedChunkId]);

  return (
    <aside
      aria-label="Retrieved sources and citations"
      className="flex h-full w-full flex-col border-l border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-3.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--foreground)]">
            Retrieved Evidence
          </span>
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            ({citations.length})
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Collapse sources panel"
          className="h-6 w-6"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {evidenceNote && (
          <div className="border-b border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
            {evidenceNote}
          </div>
        )}

        {citations.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs leading-relaxed text-[var(--muted-foreground)]">
            Verbatim PDF excerpts, cosine similarity, and BM25 keyword scores appear here after you
            ask a question.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {citations.map((cite, idx) => {
              const isHighlighted = highlightedChunkId === cite.chunk_id;
              const badgeVariant =
                cite.score_label === "High"
                  ? "green"
                  : cite.score_label === "Moderate"
                    ? "blue"
                    : "amber";

              return (
                <article
                  key={`${cite.chunk_id}-${idx}`}
                  ref={(el) => {
                    itemRefs.current[cite.chunk_id] = el;
                  }}
                  className={cn(
                    "px-4 py-3.5 transition-colors",
                    onOpenCitationInPdf && "hover:bg-[var(--surface-muted)]/60 cursor-pointer",
                    isHighlighted &&
                      "border-l-2 border-l-zinc-900 bg-[var(--surface-muted)] dark:border-l-zinc-100"
                  )}
                  onClick={() => onOpenCitationInPdf?.(cite)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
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
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                        p.{cite.page_number}
                      </span>
                      <Badge variant={badgeVariant}>
                        {cite.similarity_score.toFixed(3)} &middot; {cite.score_label}
                      </Badge>
                    </div>
                  </div>

                  {cite.bm25_score > 0 && (
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                      <span>match: {cite.match_source}</span>
                      <span>&middot;</span>
                      <span>BM25 {cite.bm25_score.toFixed(2)}</span>
                    </div>
                  )}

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

      <div className="border-t border-[var(--border)] px-3.5 py-2.5 text-[11px] leading-snug text-[var(--muted-foreground)]">
        Verbatim PDF excerpts (distinct from AI synthesis). Ranked by FAISS cosine + BM25 RRF.
      </div>
    </aside>
  );
}
