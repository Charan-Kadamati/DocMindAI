"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Contrast,
  FileText,
  Highlighter,
  Loader2,
  Maximize2,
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

interface PdfPageViewerProps {
  target: PdfPreviewTarget;
  compact?: boolean;
  onExpand?: (target: PdfPreviewTarget) => void;
}

export function PdfPageViewer({ target, compact = false, onExpand }: PdfPageViewerProps) {
  const [pageNumber, setPageNumber] = useState(Math.max(1, target.pageNumber || 1));
  const [highlightEnabled, setHighlightEnabled] = useState(Boolean(target.highlightExcerpt));
  const [zoomed, setZoomed] = useState(false);
  const [nightPaper, setNightPaper] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "INPUT"
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        setPageNumber((p) => Math.max(1, p - 1));
      } else if (e.key === "ArrowRight") {
        setPageNumber((p) => Math.min(target.pageCount, p + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target.pageCount]);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    const docId = target.documentId;
    const excerpt = target.highlightExcerpt;
    const expectedMatchPage = target.pageNumber;

    const loadPage = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const shouldHighlight =
          highlightEnabled &&
          Boolean(excerpt) &&
          pageNumber === expectedMatchPage;
        const url = await fetchPdfPageBlobUrl(
          docId,
          pageNumber,
          shouldHighlight ? excerpt : undefined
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
  }, [target.documentId, target.highlightExcerpt, target.pageNumber, pageNumber, highlightEnabled]);

  const isMatchedPage =
    Boolean(target.highlightExcerpt) && pageNumber === target.pageNumber;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
          <span
            className="truncate text-xs font-medium text-[var(--foreground)]"
            title={target.filename}
          >
            {target.filename}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {target.highlightExcerpt && (
            <button
              type="button"
              onClick={() => setHighlightEnabled((v) => !v)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                highlightEnabled && isMatchedPage
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "text-[var(--muted-foreground)] hover:bg-black/[0.05] hover:text-[var(--foreground)] dark:hover:bg-white/[0.07]"
              }`}
              title="Toggle highlight annotation on matched passage"
            >
              <Highlighter className="h-3 w-3" />
              {!compact && (highlightEnabled ? "Highlight on" : "Highlight off")}
            </button>
          )}

          <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-elevated)]">
            <Button
              variant="ghost"
              size="icon"
              disabled={pageNumber <= 1 || isLoading}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              aria-label="Previous PDF page"
              className="h-8 w-8 rounded-none sm:h-6 sm:w-6"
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
              className="h-8 w-8 rounded-none sm:h-6 sm:w-6"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setNightPaper((n) => !n)}
            aria-label={nightPaper ? "Standard PDF paper" : "Dark mode PDF paper"}
            title={nightPaper ? "Standard paper" : "Invert PDF for dark mode"}
            className={`h-8 w-8 sm:h-6 sm:w-6 ${nightPaper ? "text-sky-600 dark:text-sky-400" : ""}`}
          >
            <Contrast className="h-3.5 w-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? "Fit page to width" : "Zoom in PDF page"}
            className="h-8 w-8 sm:h-6 sm:w-6"
          >
            {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
          </Button>

          {onExpand && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onExpand({ ...target, pageNumber })}
              aria-label="Open full-screen PDF preview"
              title="Expand full-screen"
              className="h-8 w-8 sm:h-6 sm:w-6"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Matched Retrieved Evidence Excerpt Strip (compact 1-line in docked panel) */}
      {isMatchedPage && target.highlightExcerpt && (
        <div
          className={`border-b border-amber-500/20 bg-amber-500/10 px-3.5 text-[11px] text-amber-900 dark:text-amber-200 ${
            compact ? "flex items-center gap-1.5 py-1.5" : "py-2 leading-relaxed"
          }`}
          title={target.highlightExcerpt}
        >
          <span className="shrink-0 font-mono font-semibold uppercase tracking-wide">
            Match (p.{target.pageNumber}):
          </span>
          <span className={compact ? "truncate opacity-90" : "line-clamp-2"}>
            {target.highlightExcerpt}
          </span>
        </div>
      )}

      {/* Rendered PNG Canvas */}
      <div className="flex-1 overflow-auto bg-zinc-900/5 p-3 dark:bg-black/35 sm:p-4">
        {isLoading ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Rendering page {pageNumber}...</span>
          </div>
        ) : error ? (
          <div className="mx-auto mt-6 max-w-md rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300">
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
              className={`rounded border border-[var(--border)] bg-white shadow-md transition-all ${
                nightPaper
                  ? "invert-[0.89] hue-rotate-180 brightness-95 contrast-95"
                  : "dark:brightness-[0.93]"
              } ${zoomed ? "w-[135%] max-w-none" : compact ? "w-full" : "max-w-full sm:max-w-3xl"}`}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
