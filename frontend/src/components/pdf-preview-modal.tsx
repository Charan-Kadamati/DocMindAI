"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { PdfPageViewer, type PdfPreviewTarget } from "./pdf-page-viewer";
import { Button } from "./ui/primitives";

export type { PdfPreviewTarget };

interface PdfPreviewModalProps {
  target: PdfPreviewTarget | null;
  onClose: () => void;
}

export function PdfPreviewModal({ target, onClose }: PdfPreviewModalProps) {
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Preview: ${target.filename}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-fade-in relative flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2 text-xs text-[var(--muted-foreground)]">
          <span className="font-medium text-[var(--foreground)]">Full-Screen PDF Reader</span>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close PDF preview">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          <PdfPageViewer
            key={`${target.documentId}:${target.pageNumber}:${target.highlightExcerpt || ""}`}
            target={target}
          />
        </div>
      </div>
    </div>
  );
}
