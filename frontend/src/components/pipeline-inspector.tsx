"use client";

import React from "react";
import { ShieldAlert } from "lucide-react";
import type { PipelineTelemetry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PipelineInspectorProps {
  telemetry: PipelineTelemetry;
}

export function PipelineInspector({ telemetry }: PipelineInspectorProps) {
  const minChunk =
    telemetry.chunk_sizes.length > 0 ? Math.min(...telemetry.chunk_sizes) : 0;
  const maxChunk =
    telemetry.chunk_sizes.length > 0 ? Math.max(...telemetry.chunk_sizes) : 0;

  return (
    <div className="animate-fade-in mt-3 rounded-lg bg-[var(--surface)] text-xs">
      {/* Compact tabular-nums telemetry strip */}
      <div className="grid grid-cols-2 gap-3 border-b border-[var(--border)] px-3.5 py-2.5 sm:grid-cols-4">
        <div>
          <div className="text-[10px] text-[var(--muted-foreground)]">Embeddings</div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
            {telemetry.embedding_dimensions}-d &middot; {telemetry.indexed_vectors} vecs
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--muted-foreground)]">Chunk tokens</div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
            {minChunk}&ndash;{maxChunk} (avg {telemetry.avg_chunk_tokens})
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--muted-foreground)]">Retrieval</div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
            {telemetry.retrieval_time_ms} ms
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--muted-foreground)]">LLM synthesis</div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
            {telemetry.llm_time_ms} ms
          </div>
        </div>
      </div>

      {/* Config metadata line */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--border)] px-3.5 py-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
        <span>mode={telemetry.retrieval_config.retrieval_mode}</span>
        <span>
          llm={telemetry.retrieval_config.llm_provider}:{telemetry.retrieval_config.llm_model}
        </span>
        <span>embed={telemetry.retrieval_config.embedding_model}</span>
        <span>
          chunk={telemetry.retrieval_config.chunk_size}/{telemetry.retrieval_config.chunk_overlap}
        </span>
        <span>top_k={telemetry.retrieval_config.top_k}</span>
      </div>

      {/* Aligned tabular-nums chunk rows without badge clutter */}
      {telemetry.retrieved_chunks.length === 0 ? (
        <div className="px-3.5 py-2.5 text-[11px] text-[var(--muted-foreground)]">
          No chunks retrieved.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {telemetry.retrieved_chunks.map((chunk, i) => (
            <div key={chunk.chunk_id} className="px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[var(--foreground)]">
                  #{i + 1} {chunk.filename} &middot; p.{chunk.page_number} &middot;{" "}
                  <span className="text-[var(--muted-foreground)]">{chunk.token_count} tok</span>
                </span>
                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                  {chunk.injection_flagged && (
                    <span className="inline-flex items-center gap-1 font-sans text-[11px] text-amber-600 dark:text-amber-400">
                      <ShieldAlert className="h-3 w-3" />
                      Untrusted
                    </span>
                  )}
                  <span className="text-[var(--muted-foreground)]">
                    cos {chunk.similarity_score.toFixed(3)}
                    {chunk.bm25_score > 0 ? ` · bm25 ${chunk.bm25_score.toFixed(2)}` : ""}
                  </span>
                  <span
                    className={cn(
                      "w-16 text-right font-sans text-[11px] font-medium",
                      chunk.score_label === "High"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : chunk.score_label === "Moderate"
                          ? "text-[var(--foreground)]"
                          : "text-[var(--muted-foreground)]"
                    )}
                  >
                    {chunk.score_label}
                  </span>
                </div>
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                {chunk.excerpt}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
