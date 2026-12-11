"use client";

import React from "react";
import { ShieldAlert } from "lucide-react";
import type { PipelineTelemetry } from "@/lib/types";
import { Badge } from "./ui/primitives";

interface PipelineInspectorProps {
  telemetry: PipelineTelemetry;
}

export function PipelineInspector({ telemetry }: PipelineInspectorProps) {
  const minChunk =
    telemetry.chunk_sizes.length > 0 ? Math.min(...telemetry.chunk_sizes) : 0;
  const maxChunk =
    telemetry.chunk_sizes.length > 0 ? Math.max(...telemetry.chunk_sizes) : 0;

  return (
    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs">
      {/* Compact single-strip telemetry bar */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] border-b border-[var(--border)] sm:grid-cols-4 sm:divide-y-0">
        <div className="px-3 py-2">
          <div className="text-[10px] text-[var(--muted-foreground)]">Embeddings</div>
          <div className="mt-0.5 font-mono text-xs font-semibold">
            {telemetry.embedding_dimensions}-d &middot; {telemetry.indexed_vectors} vecs
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[10px] text-[var(--muted-foreground)]">Chunk tokens</div>
          <div className="mt-0.5 font-mono text-xs font-semibold">
            {minChunk}&ndash;{maxChunk} (avg {telemetry.avg_chunk_tokens})
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[10px] text-[var(--muted-foreground)]">Hybrid retrieval</div>
          <div className="mt-0.5 font-mono text-xs font-semibold">
            {telemetry.retrieval_time_ms} ms
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="text-[10px] text-[var(--muted-foreground)]">Gemini LLM</div>
          <div className="mt-0.5 font-mono text-xs font-semibold">
            {telemetry.llm_time_ms} ms
          </div>
        </div>
      </div>

      {/* Config line */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--border)] px-3 py-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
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

      {/* Flat hairline retrieved chunk rows */}
      {telemetry.retrieved_chunks.length === 0 ? (
        <div className="px-3 py-2.5 text-[11px] text-[var(--muted-foreground)]">
          No chunks retrieved.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {telemetry.retrieved_chunks.map((chunk, i) => (
            <div key={chunk.chunk_id} className="px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[var(--foreground)]">
                  #{i + 1} {chunk.filename} &middot; p.{chunk.page_number} &middot;{" "}
                  {chunk.token_count} tok
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {chunk.injection_flagged && (
                    <Badge variant="amber">
                      <ShieldAlert className="h-3 w-3" />
                      Untrusted pattern isolated
                    </Badge>
                  )}
                  <Badge variant="neutral">{chunk.match_source}</Badge>
                  <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    cos {chunk.similarity_score.toFixed(3)}
                    {chunk.bm25_score > 0 ? ` · bm25 ${chunk.bm25_score.toFixed(2)}` : ""}
                  </span>
                  <Badge
                    variant={
                      chunk.score_label === "High"
                        ? "green"
                        : chunk.score_label === "Moderate"
                          ? "blue"
                          : "amber"
                    }
                  >
                    {chunk.score_label}
                  </Badge>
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
