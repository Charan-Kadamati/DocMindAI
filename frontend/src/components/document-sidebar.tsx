"use client";

import React, { useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { DocumentRecord, RetrievalMode } from "@/lib/types";
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "./ui/primitives";

interface DocumentSidebarProps {
  documents: DocumentRecord[];
  totalPages: number;
  totalChunks: number;
  indexedVectors: number;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  retrievalMode: RetrievalMode;
  onChangeChunkSize: (val: number) => void;
  onChangeChunkOverlap: (val: number) => void;
  onChangeTopK: (val: number) => void;
  onChangeRetrievalMode: (mode: RetrievalMode) => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  onLoadSample: () => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onPreviewDocument?: (doc: DocumentRecord) => void;
  onResetSession: () => Promise<void>;
  isUploading: boolean;
  uploadError: string | null;
  uploadWarnings: string[];
  onDismissError: () => void;
  onCloseMobile?: () => void;
}

export function DocumentSidebar({
  documents,
  totalPages,
  totalChunks,
  indexedVectors,
  chunkSize,
  chunkOverlap,
  topK,
  retrievalMode,
  onChangeChunkSize,
  onChangeChunkOverlap,
  onChangeTopK,
  onChangeRetrievalMode,
  onUploadFiles,
  onLoadSample,
  onDeleteDocument,
  onPreviewDocument,
  onResetSession,
  isUploading,
  uploadError,
  uploadWarnings,
  onDismissError,
  onCloseMobile,
}: DocumentSidebarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await onUploadFiles(Array.from(fileList));
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  return (
    <aside
      aria-label="Document management sidebar"
      className="flex h-full w-full flex-col border-r border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex h-11 items-center justify-between border-b border-[var(--border)] px-4">
        <span className="text-xs font-medium text-[var(--foreground)]">Knowledge Base</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            {documents.length} &middot; {totalPages}p &middot; {indexedVectors} vecs
          </span>
          {onCloseMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="h-6 w-6 lg:hidden"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
        {/* Upload Zone */}
        <div className="space-y-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            role="button"
            tabIndex={0}
            aria-label="Upload PDF documents via drag and drop or file picker"
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400",
              isDragging
                ? "border-zinc-900 bg-[var(--surface-muted)] dark:border-zinc-200"
                : "border-[var(--border)] bg-[var(--surface-elevated)] hover:border-zinc-400 dark:hover:border-zinc-600"
            )}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--muted-foreground)]">
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--foreground)]" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--foreground)]">
                {isUploading ? "Indexing PDF..." : "Drop PDFs or browse"}
              </p>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Up to 15 MB &middot; multi-PDF
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void onLoadSample()}
            disabled={isUploading}
            className="w-full justify-center"
          >
            Load Sample PDF (NovaSphere Spec)
          </Button>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="flex-1 leading-snug">{uploadError}</div>
            <button onClick={onDismissError} aria-label="Dismiss upload error" className="opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {uploadWarnings.length > 0 && (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
            {uploadWarnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}

        {/* Indexed Documents */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-0.5">
            <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
              Documents ({documents.length})
            </span>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              {totalChunks} chunks
            </span>
          </div>

          {documents.length === 0 ? (
            <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-3 text-xs text-[var(--muted-foreground)]">
              No PDFs in this session yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)]">
              {documents.map((doc) => (
                <li key={doc.document_id} className="group flex items-start justify-between gap-1.5 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPreviewDocument?.(doc)}
                      className="flex w-full items-center gap-1.5 text-left cursor-pointer hover:underline"
                      title={`Preview ${doc.filename}`}
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                      <span className="truncate text-xs font-medium text-[var(--foreground)]">
                        {doc.filename}
                      </span>
                    </button>
                    <div className="mt-0.5 pl-5 font-mono text-[10px] text-[var(--muted-foreground)]">
                      {doc.page_count}p &middot; {doc.chunk_count} chunks &middot;{" "}
                      {formatBytes(doc.file_size_bytes)}
                      {doc.is_sample ? " · sample" : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onPreviewDocument && (
                      <button
                        type="button"
                        onClick={() => onPreviewDocument(doc)}
                        aria-label={`Preview ${doc.filename}`}
                        title={`Preview ${doc.filename}`}
                        className="rounded p-1 text-[var(--muted-foreground)] opacity-70 hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] hover:opacity-100 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteDocument(doc.document_id)}
                      aria-label={`Delete ${doc.filename}`}
                      className="rounded p-1 text-[var(--muted-foreground)] opacity-70 hover:bg-[var(--surface-muted)] hover:text-red-600 hover:opacity-100 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Essential Retrieval Settings */}
        <div className="border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-xs font-medium text-[var(--foreground)] cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              {showSettings ? (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              )}
              <SlidersHorizontal className="h-3 w-3 text-[var(--muted-foreground)]" />
              Retrieval Config
            </span>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              {retrievalMode} &middot; k={topK}
            </span>
          </button>

          {showSettings && (
            <div className="mt-2.5 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-xs">
              <div>
                <div className="mb-1.5 text-[var(--muted-foreground)]">Search mode</div>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeRetrievalMode("hybrid")}
                    className={cn(
                      "rounded py-1 text-[11px] font-medium cursor-pointer",
                      retrievalMode === "hybrid"
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    )}
                  >
                    Hybrid (BM25+FAISS)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeRetrievalMode("semantic")}
                    className={cn(
                      "rounded py-1 text-[11px] font-medium cursor-pointer",
                      retrievalMode === "semantic"
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    )}
                  >
                    Semantic (FAISS)
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <label htmlFor="chunk-size-input" className="text-[var(--muted-foreground)]">
                    Chunk size
                  </label>
                  <span className="font-mono">{chunkSize} tok</span>
                </div>
                <input
                  id="chunk-size-input"
                  type="range"
                  min={150}
                  max={1000}
                  step={50}
                  value={chunkSize}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    onChangeChunkSize(next);
                    if (chunkOverlap >= next) {
                      onChangeChunkOverlap(Math.max(0, next - 50));
                    }
                  }}
                  className="w-full accent-zinc-900 dark:accent-zinc-100"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <label htmlFor="chunk-overlap-input" className="text-[var(--muted-foreground)]">
                    Overlap
                  </label>
                  <span className="font-mono">{chunkOverlap} tok</span>
                </div>
                <input
                  id="chunk-overlap-input"
                  type="range"
                  min={0}
                  max={Math.max(0, chunkSize - 50)}
                  step={25}
                  value={chunkOverlap}
                  onChange={(e) => onChangeChunkOverlap(Number(e.target.value))}
                  className="w-full accent-zinc-900 dark:accent-zinc-100"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <label htmlFor="topk-input" className="text-[var(--muted-foreground)]">
                    Top-K chunks
                  </label>
                  <span className="font-mono">{topK}</span>
                </div>
                <input
                  id="topk-input"
                  type="range"
                  min={1}
                  max={12}
                  step={1}
                  value={topK}
                  onChange={(e) => onChangeTopK(Number(e.target.value))}
                  className="w-full accent-zinc-900 dark:accent-zinc-100"
                />
              </div>

              <p className="text-[11px] leading-snug text-[var(--muted-foreground)]">
                Chunk settings apply to next upload; search mode &amp; Top-K apply immediately.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end border-t border-[var(--border)] px-3.5 py-2.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void onResetSession()}
          disabled={isUploading}
          className="text-[var(--muted-foreground)] hover:text-red-600 dark:hover:text-red-400"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset session
        </Button>
      </div>
    </aside>
  );
}
