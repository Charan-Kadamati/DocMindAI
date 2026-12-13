"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { DocumentRecord, RetrievalMode } from "@/lib/types";
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "./ui/primitives";

const UPLOAD_STAGE_LABELS = [
  "Extracting PDF pages...",
  "Splitting overlapping chunks...",
  "Embedding & indexing FAISS...",
];

interface DocumentSidebarProps {
  documents: DocumentRecord[];
  selectedDocIds: string[] | null;
  totalPages: number;
  totalChunks: number;
  indexedVectors: number;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  retrievalMode: RetrievalMode;
  onToggleDocSelection?: (docId: string) => void;
  onSelectAllDocs?: () => void;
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
  selectedDocIds,
  totalPages,
  indexedVectors,
  chunkSize,
  chunkOverlap,
  topK,
  retrievalMode,
  onToggleDocSelection,
  onSelectAllDocs,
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
  const [isDragOver, setIsDragOver] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [uploadStageIdx, setUploadStageIdx] = useState(0);

  useEffect(() => {
    if (!isUploading) return;
    const timer = setInterval(() => {
      setUploadStageIdx((i) => (i + 1) % UPLOAD_STAGE_LABELS.length);
    }, 900);
    return () => clearInterval(timer);
  }, [isUploading]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadStageIdx(0);
    await onUploadFiles(Array.from(fileList));
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    await handleFiles(e.dataTransfer.files);
  };

  const activeCount =
    selectedDocIds === null ? documents.length : selectedDocIds.length;
  const isFiltered =
    selectedDocIds !== null && documents.length > 0 && selectedDocIds.length < documents.length;

  return (
    <aside
      aria-label="Documents and retrieval settings"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={cn(
        "flex h-full w-full flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-colors",
        isDragOver && "bg-[var(--surface-muted)]"
      )}
    >
      {/* Flat Sidebar Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <span className="text-xs font-semibold tracking-tight text-[var(--foreground)]">
          Documents
        </span>
        <div className="flex items-center gap-2">
          <span className="shrink-0 whitespace-nowrap rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--muted-foreground)]">
            {documents.length} {documents.length === 1 ? "PDF" : "PDFs"} &middot; {totalPages}p
            {indexedVectors > 0 ? ` · ${indexedVectors} vecs` : ""}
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

      <div className="flex-1 space-y-5 overflow-y-auto px-3 pt-3 pb-3">
        {/* Clean Interactive Upload Card */}
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--background)]/65 p-3 transition-colors hover:border-sky-500/45">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--foreground)] shadow-2xs transition-colors hover:border-sky-500/40 hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-50"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                <span>{UPLOAD_STAGE_LABELS[uploadStageIdx]}</span>
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Upload PDFs</span>
              </>
            )}
          </button>
          <div className="mt-2.5 flex items-center justify-between px-0.5 text-[11px] text-[var(--muted-foreground)]">
            <span>Drop anywhere &middot; 15 MB</span>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => void onLoadSample()}
              className="inline-flex items-center gap-1 font-medium text-sky-600 hover:underline dark:text-sky-400 cursor-pointer disabled:opacity-45"
            >
              <Sparkles className="h-3 w-3" />
              Try sample
            </button>
          </div>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mx-1 flex items-start gap-2 rounded-md bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="flex-1 leading-snug">{uploadError}</div>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss upload error"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {uploadWarnings.length > 0 && (
          <div className="mx-1 rounded-md bg-amber-500/10 p-2.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
            {uploadWarnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}

        {/* Document Rows with Scope Checkboxes */}
        <div>
          {documents.length > 0 && (
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                {documents.length > 1
                  ? `Search scope (${activeCount}/${documents.length})`
                  : "Indexed file"}
              </span>
              {isFiltered && onSelectAllDocs && (
                <button
                  type="button"
                  onClick={onSelectAllDocs}
                  className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400 cursor-pointer"
                >
                  Select all
                </button>
              )}
            </div>
          )}

          {documents.length === 0 ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
              Upload PDFs above or load the sample handbook for page-cited search.
            </div>
          ) : (
            <ul className="space-y-0.5">
              {documents.map((doc) => {
                const isChecked =
                  selectedDocIds === null || selectedDocIds.includes(doc.document_id);

                return (
                  <li
                    key={doc.document_id}
                    className={cn(
                      "group flex items-start justify-between gap-1.5 rounded-lg px-2 py-2 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]",
                      !isChecked && "opacity-55"
                    )}
                  >
                    {onToggleDocSelection && documents.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onToggleDocSelection(doc.document_id)}
                        aria-label={`Include ${doc.filename} in search`}
                        aria-pressed={isChecked}
                        title={
                          isChecked ? "Included in search scope" : "Excluded from search scope"
                        }
                        className="mt-0.5 shrink-0 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                      >
                        {isChecked ? (
                          <CheckSquare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                        ) : (
                          <Square className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}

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
                      <div className="mt-0.5 pl-5 font-mono text-[10px] tabular-nums text-[var(--muted-foreground)]">
                        {doc.page_count}p &middot; {doc.chunk_count}{" "}
                        {doc.chunk_count === 1 ? "chunk" : "chunks"} &middot;{" "}
                        {formatBytes(doc.file_size_bytes)}
                        {doc.is_sample ? " · sample" : ""}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                      {onPreviewDocument && (
                        <button
                          type="button"
                          onClick={() => onPreviewDocument(doc)}
                          aria-label={`Preview ${doc.filename}`}
                          title={`Preview ${doc.filename}`}
                          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-black/[0.06] hover:text-[var(--foreground)] dark:hover:bg-white/[0.08] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteDocument(doc.document_id)}
                        aria-label={`Delete ${doc.filename}`}
                        className="rounded p-1 text-[var(--muted-foreground)] hover:bg-black/[0.06] hover:text-red-600 dark:hover:bg-white/[0.08] dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Pinned Bottom Retrieval Settings + Reset (no wasted vertical gap) */}
      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--background)]/35">
        <div className="px-3 py-2.5">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="flex w-full items-center justify-between px-1 py-1 text-xs font-medium text-[var(--foreground)] cursor-pointer"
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
            <span className="font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
              {retrievalMode} &middot; k={topK}
            </span>
          </button>

          {showSettings && (
            <div className="animate-fade-in mt-2.5 space-y-3 px-1 pb-1 text-xs">
              <div>
                <div className="mb-1 text-[11px] text-[var(--muted-foreground)]">
                  Search mode
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] p-0.5">
                  {(["hybrid", "semantic"] as RetrievalMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeRetrievalMode(mode)}
                      className={cn(
                        "rounded py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer",
                        retrievalMode === mode
                          ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                          : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      )}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--muted-foreground)]">Chunk size</span>
                  <span className="font-mono tabular-nums">{chunkSize} tok</span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={1000}
                  step={50}
                  value={chunkSize}
                  onChange={(e) => {
                    const nextSize = Number(e.target.value);
                    onChangeChunkSize(nextSize);
                    if (chunkOverlap >= nextSize) {
                      onChangeChunkOverlap(Math.max(0, nextSize - 50));
                    }
                  }}
                  aria-label="Chunk size in tokens"
                  className="w-full accent-sky-600 dark:accent-sky-400"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--muted-foreground)]">Overlap</span>
                  <span className="font-mono tabular-nums">{chunkOverlap} tok</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, chunkSize - 50)}
                  step={25}
                  value={chunkOverlap}
                  onChange={(e) => onChangeChunkOverlap(Number(e.target.value))}
                  aria-label="Chunk overlap in tokens"
                  className="w-full accent-sky-600 dark:accent-sky-400"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--muted-foreground)]">Top-K chunks</span>
                  <span className="font-mono tabular-nums">{topK}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={topK}
                  onChange={(e) => onChangeTopK(Number(e.target.value))}
                  aria-label="Top K retrieved chunks"
                  className="w-full accent-sky-600 dark:accent-sky-400"
                />
              </div>

              <p className="text-[10px] leading-snug text-[var(--muted-foreground)]">
                Chunk size &amp; overlap apply to new PDF uploads.
              </p>
            </div>
          )}
        </div>

        {/* Footer Reset */}
        <div className="border-t border-[var(--border)] p-2.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void onResetSession()}
            className="w-full justify-center text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset session
          </Button>
        </div>
      </div>
    </aside>
  );
}
