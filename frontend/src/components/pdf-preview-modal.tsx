"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileText,
  Highlighter,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { fetchPdfPageBlobUrl } from "@/lib/api";
import { Button } from "./ui/primitives";

export interface PdfPreviewTarget {
  documentId: string;
  filename: string;
  pageNumber: number;
  pageCount: number;
  highlightExcerpt?: string;
  similarityScore?: number;
  scoreLabel?: string;
}

interface PdfPreviewModalProps {
  target: PdfPreviewTarget | null;
  onClose: () => void;
}

export function PdfPreviewModal({ target, onClose }: PdfPreviewModalProps) {
  const [pageNumber, setPageNumber] = useState(target?.pageNumber || 1);
  const [highlightEnabled, setHighlightEnabled] = useState(Boolean(target?.highlightExcerpt));
  const [zoomed, setZoomed] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft") {
        setPageNumber((p) => Math.max(1, p - 1));
      } else if (e.key === "ArrowRight") {
        setPageNumber((p) => Math.min(target.pageCount, p + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, onClose]);

  useEffect(() => {
    if (!target) return;

    let cancelled = false;
    let createdUrl: string | null = null;

    const loadPage = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const shouldHighlight =
          highlightEnabled &&
          Boolean(target.highlightExcerpt) &&
          pageNumber === target.pageNumber;
        const url = await fetchPdfPageBlobUrl(
          target.documentId,
          pageNumber,
          shouldHighlight ? target.highlightExcerpt : undefined
        );
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setImageUrl(url);
      } catch (err) {
        if (!cancelled) {
          setImageUrl(null);
          setError(err instanceof Error ? err.message : "Failed to render PDF page preview.");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadPage();
    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [target, pageNumber, highlightEnabled]);

  if (!target) return null;

  const isMatchedPage =
    Boolean(target.highlightExcerpt) && pageNumber === target.pageNumber;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-2xl">
        {/* Toolbar Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
            <h2
              id="pdf-preview-title"
              className="truncate text-xs font-semibold text-[var(--foreground)] sm:text-sm"
              title={target.filename}
            >
              {target.filename}
            </h2>
            {typeof target.similarityScore === "number" && (
              <span className="hidden rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300 sm:inline">
                Evidence &middot; {target.similarityScore.toFixed(3)}
                {target.scoreLabel ? ` · ${target.scoreLabel}` : ""}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {target.highlightExcerpt && (
              <button
                type="button"
                onClick={() => setHighlightEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  highlightEnabled && isMatchedPage
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
                title="Toggle highlighted passage on matched page"
              >
                <Highlighter className="h-3 w-3" />
                {highlightEnabled ? "Highlight on" : "Highlight off"}
              </button>
            )}

            <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-elevated)]">
              <Button
                variant="ghost"
                size="icon"
                disabled={pageNumber <= 1 || isLoading}
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                aria-label="Previous PDF page"
                className="h-7 w-7 rounded-none"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-mono text-[11px] tabular-nums text-[var(--foreground)]">
                {pageNumber} / {target.pageCount}
              </span>
              <Button
                variant="ghost"
                size="icon"
                disabled={pageNumber >= target.pageCount || isLoading}
                onClick={() => setPageNumber((p) => Math.min(target.pageCount, p + 1))}
                aria-label="Next PDF page"
                className="h-7 w-7 rounded-none"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? "Fit page to width" : "Zoom in PDF page"}
              className="h-7 w-7"
            >
              {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
            </Button>

            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close PDF preview">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Matched Retrieved Evidence Banner */}
        {isMatchedPage && target.highlightExcerpt && (
          <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
            <span className="mr-1.5 font-mono font-semibold uppercase tracking-wide">
              Matched Excerpt (p.{target.pageNumber}):
            </span>
            <span>{target.highlightExcerpt}</span>
          </div>
        )}

        {/* Rendered PDF Page Canvas */}
        <div className="flex-1 overflow-auto bg-zinc-900/10 p-4 dark:bg-black/40 sm:p-6">
          {isLoading ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Rendering PDF page {pageNumber}...</span>
            </div>
          ) : error ? (
            <div className="mx-auto mt-10 max-w-md rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Unable to render PDF preview</p>
                  <p className="mt-1 opacity-90">{error}</p>
                </div>
              </div>
            </div>
          ) : imageUrl ? (
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt={`${target.filename} page ${pageNumber}`}
                className={`rounded-md border border-[var(--border)] bg-white shadow-lg transition-all ${
                  zoomed ? "w-full max-w-none sm:w-[115%]" : "max-w-full sm:max-w-3xl"
                }`}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
