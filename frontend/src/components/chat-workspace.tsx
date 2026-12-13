"use client";

import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Eraser,
  FileSearch,
  FileText,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { ChatHistoryItem, CitationItem, DocumentRecord, RetrievalMode } from "@/lib/types";
import { BrandMark } from "./brand-mark";
import { PipelineInspector } from "./pipeline-inspector";
import { Button } from "./ui/primitives";

export interface InlineUploadNotice {
  id: string;
  afterMessageCount: number;
  documents: DocumentRecord[];
  questions: string[];
}

interface ChatWorkspaceProps {
  documents: DocumentRecord[];
  selectedDocIds?: string[] | null;
  history: ChatHistoryItem[];
  inlineUploadNotices?: InlineUploadNotice[];
  onDismissUploadNotice?: (id: string) => void;
  suggestedQuestions: string[];
  retrievalMode: RetrievalMode;
  isAsking: boolean;
  isUploading?: boolean;
  isRefreshingSuggestions?: boolean;
  chatError: string | null;
  onDismissChatError?: () => void;
  onSendQuestion: (question: string) => Promise<boolean>;
  onStopStreaming?: () => void;
  onClearChat: () => Promise<void>;
  onLoadSample: () => Promise<void>;
  onUploadFiles?: (files: File[]) => Promise<void>;
  onPreviewDocument?: (doc: DocumentRecord) => void;
  onRefreshSuggestions?: () => Promise<void>;
  onOpenModelModal?: () => void;
  onSelectCitations: (citations: CitationItem[], note?: string, chunkId?: string) => void;
  onOpenCitationInPdf?: (citation: CitationItem) => void;
}

const CITE_TAG_RE = /\[([^\[\]]+?),\s*p\.?\s*(\d+)\]/g;

function shortDocName(filename: string): string {
  const base = filename.replace(/\.pdf$/i, "");
  return base.length > 14 ? `${base.slice(0, 12)}…` : base;
}

function linkifyInlineCitations(markdown: string, showDocPrefix: boolean): string {
  // Preserve fenced code blocks and inline code spans while converting [Doc, p. X] to clickable links
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      return segment.replace(CITE_TAG_RE, (_full, rawFile: string, pageStr: string) => {
        const filename = rawFile.trim();
        const encoded = `${encodeURIComponent(filename)}~${pageStr}`;
        const label = showDocPrefix ? `${shortDocName(filename)} · p.${pageStr}` : `p.${pageStr}`;
        return `[${label}](#docmind-cite-${encoded})`;
      });
    })
    .join("");
}

function findMatchingCitation(
  citations: CitationItem[],
  filename: string,
  pageNumber: number
): CitationItem | undefined {
  const lower = filename.toLowerCase();
  return (
    citations.find(
      (c) =>
        (c.filename.toLowerCase() === lower || c.filename.toLowerCase().includes(lower)) &&
        c.page_number === pageNumber
    ) ||
    citations.find((c) => c.page_number === pageNumber) ||
    citations[0]
  );
}

export function ChatWorkspace({
  documents,
  selectedDocIds = null,
  history,
  inlineUploadNotices = [],
  onDismissUploadNotice,
  suggestedQuestions,
  retrievalMode,
  isAsking,
  isUploading = false,
  isRefreshingSuggestions = false,
  chatError,
  onDismissChatError,
  onSendQuestion,
  onStopStreaming,
  onClearChat,
  onLoadSample,
  onUploadFiles,
  onPreviewDocument,
  onRefreshSuggestions,
  onOpenModelModal,
  onSelectCitations,
  onOpenCitationInPdf,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [openInspectors, setOpenInspectors] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isAsking ? "auto" : "smooth" });
  }, [history, isAsking]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "INPUT"
      ) {
        e.preventDefault();
        textareaRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const displayedPrompts = suggestedQuestions;

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isAsking) return;
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    const ok = await onSendQuestion(trimmed);
    if (!ok) {
      setInput((curr) => (curr.trim() ? curr : trimmed));
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const toggleInspector = (id: string) => {
    setOpenInspectors((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderInlineUploadCard = (notice: InlineUploadNotice) => (
    <div
      key={notice.id}
      data-testid="in-chat-upload-suggestions"
      className="animate-fade-in rounded-2xl border border-sky-500/25 bg-[var(--surface)]/80 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
          <FileText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          <span>
            Indexed {notice.documents.length === 1 ? "new PDF" : `${notice.documents.length} PDFs`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {notice.documents.map((doc) => (
            <button
              key={doc.document_id}
              type="button"
              onClick={() => onPreviewDocument?.(doc)}
              title={`Preview ${doc.filename}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--foreground)] hover:border-sky-500/40 cursor-pointer"
            >
              <FileText className="h-3 w-3 text-sky-600 dark:text-sky-400" />
              <span className="max-w-[180px] truncate">{doc.filename}</span>
              <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                {doc.page_count}p
              </span>
            </button>
          ))}
          {onDismissUploadNotice && (
            <button
              type="button"
              onClick={() => onDismissUploadNotice(notice.id)}
              aria-label="Dismiss uploaded document card"
              title="Dismiss"
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {notice.questions.length > 0 && (
        <div className="mt-3">
          <p className="mb-2 text-[11px] font-medium text-[var(--muted-foreground)]">
            Suggested questions for your uploaded document:
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {notice.questions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isAsking}
                onClick={() => void onSendQuestion(q)}
                className="group flex items-start justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)]/75 px-3 py-2.5 text-left text-xs leading-snug text-[var(--foreground)] transition-colors hover:border-sky-500/40 hover:bg-[var(--surface-elevated)] cursor-pointer disabled:opacity-50"
              >
                <span className="line-clamp-2">{q}</span>
                <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0 text-[var(--muted-foreground)] group-hover:text-sky-600 dark:group-hover:text-sky-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label="Chat workspace"
      className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--background)]"
    >
      {/* Floating Clear Chat header only when a conversation exists */}
      {history.length > 0 && (
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-4 sm:px-8">
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            {retrievalMode === "hybrid" ? "Hybrid search (FAISS + BM25)" : "Semantic search (FAISS)"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void onClearChat()}
            disabled={isAsking}
          >
            <Eraser className="h-3.5 w-3.5" />
            Clear chat
          </Button>
        </div>
      )}

      {/* Scrollable Conversation Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div
          className={`mx-auto max-w-[65ch] ${
            history.length === 0 ? "flex min-h-full flex-col justify-center" : ""
          }`}
        >
          {history.length === 0 ? (
            <div className="py-4">
              {documents.length === 0 ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const files = Array.from(e.dataTransfer.files);
                    if (files.length > 0 && onUploadFiles) {
                      void onUploadFiles(files);
                    }
                  }}
                  className={`rounded-2xl transition-colors ${
                    isDragOver
                      ? "border border-dashed border-sky-500/60 bg-[var(--surface)]/70 p-6"
                      : "py-2"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <BrandMark className="h-6 w-6" />
                    <span className="text-xs font-medium text-[var(--muted-foreground)]">
                      DocuMind Assistant
                    </span>
                  </div>

                  <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">
                    Hello! How can I help you today?
                  </h1>
                  <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[var(--muted-foreground)]">
                    Ask a question right away, drop PDFs anywhere or upload from the left panel for
                    page-cited answers, or explore the bundled handbook.
                  </p>

                  <div className="mt-6 flex flex-wrap items-center gap-2.5">
                    <Button
                      size="md"
                      variant="primary"
                      disabled={isUploading}
                      onClick={() => void onLoadSample()}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {isUploading ? "Loading..." : "Try sample PDF"}
                    </Button>
                    <button
                      type="button"
                      disabled={isAsking}
                      onClick={() =>
                        void onSendQuestion("Hello! What can you do and how can I use DocuMind AI?")
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--foreground)] transition-colors hover:border-sky-500/40 hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-50"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      What can you do?
                    </button>
                    <button
                      type="button"
                      disabled={isAsking}
                      onClick={() =>
                        void onSendQuestion(
                          "How does DocuMind prevent hallucinations using hybrid search?"
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-transparent px-3 text-[13px] font-medium text-[var(--muted-foreground)] transition-colors hover:border-sky-500/40 hover:text-[var(--foreground)] cursor-pointer disabled:opacity-50"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      How RAG grounding works
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/65 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <h1 className="text-sm font-semibold tracking-tight text-[var(--foreground)]">
                        Ready to query your {documents.length === 1 ? "document" : "documents"}
                      </h1>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
                      {selectedDocIds === null
                        ? `${documents.length} ${documents.length === 1 ? "PDF" : "PDFs"}`
                        : `${selectedDocIds.length} of ${documents.length} active`}{" "}
                      &middot; {documents.reduce((acc, d) => acc + d.page_count, 0)}p &middot;{" "}
                      {(() => {
                        const c = documents.reduce((acc, d) => acc + d.chunk_count, 0);
                        return `${c} ${c === 1 ? "chunk" : "chunks"}`;
                      })()}
                    </span>
                  </div>

                  {/* Interactive per-document pills instead of a truncated comma-joined line */}
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    {documents.map((doc) => {
                      const isIncluded =
                        selectedDocIds === null || selectedDocIds.includes(doc.document_id);
                      return (
                        <button
                          key={doc.document_id}
                          type="button"
                          onClick={() => onPreviewDocument?.(doc)}
                          title={`Open ${doc.filename} in PDF viewer`}
                          className={`group inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                            isIncluded
                              ? "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--foreground)] hover:border-sky-500/40 dark:hover:border-sky-400/35"
                              : "border-dashed border-[var(--border)] bg-transparent text-[var(--muted-foreground)] opacity-60 hover:opacity-100"
                          }`}
                        >
                          <FileText
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isIncluded
                                ? "text-sky-600 dark:text-sky-400"
                                : "text-[var(--muted-foreground)]"
                            }`}
                          />
                          <span className="max-w-[230px] truncate font-medium sm:max-w-[280px]">
                            {doc.filename}
                          </span>
                          <span className="shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--muted-foreground)]">
                            {doc.page_count}p
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {documents.length > 0 && displayedPrompts.length > 0 && (
                <div className="mt-6">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
                      {!documents.every((d) => d.is_sample)
                        ? "Suggested from your PDFs"
                        : "Suggested questions"}
                    </span>
                    {documents.length > 0 && onRefreshSuggestions && (
                      <button
                        type="button"
                        onClick={() => void onRefreshSuggestions()}
                        disabled={isRefreshingSuggestions || isAsking}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${isRefreshingSuggestions ? "animate-spin" : ""}`}
                        />
                        Refresh
                      </button>
                    )}
                  </div>
                  <div
                    data-testid="suggested-questions-grid"
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                  >
                    {displayedPrompts.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={isAsking}
                        onClick={() => void onSendQuestion(q)}
                        className="group flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]/70 p-3.5 text-left text-[13px] leading-snug text-[var(--foreground)] transition-all hover:border-sky-500/40 hover:bg-[var(--surface)] dark:hover:border-sky-400/35 cursor-pointer disabled:opacity-50"
                      >
                        <span className="line-clamp-3">{q}</span>
                        <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-600 dark:group-hover:text-sky-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-9">
              {history.map((msg, msgIdx) => {
                const anchoredNotices = inlineUploadNotices.filter(
                  (n) => n.afterMessageCount === msgIdx
                );
                if (msg.role === "user") {
                  return (
                    <React.Fragment key={msg.id}>
                      {anchoredNotices.map(renderInlineUploadCard)}
                      <div className="flex justify-end">
                        <div className="max-w-[82%] rounded-2xl bg-[var(--surface-muted)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--foreground)]">
                          {msg.content}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                }

                const isStreamingMsg = msg.id.startsWith("streaming-");
                const inspectorOpen = Boolean(openInspectors[msg.id]);

                const uniqueCitations: CitationItem[] = [];
                const seenKeys = new Set<string>();
                for (const c of msg.citations) {
                  const k = `${c.filename}:${c.page_number}`;
                  if (!seenKeys.has(k)) {
                    seenKeys.add(k);
                    uniqueCitations.push(c);
                  }
                }

                const renderedContent = linkifyInlineCitations(msg.content, documents.length > 1);

                return (
                  <React.Fragment key={msg.id}>
                    {anchoredNotices.map(renderInlineUploadCard)}
                    <article className="group space-y-2.5">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                      <span className="font-medium text-[var(--foreground)]">DocuMind</span>
                      {msg.telemetry?.retrieval_config.llm_model && (
                        <>
                          <span>&middot;</span>
                          <span className="font-mono">{msg.telemetry.retrieval_config.llm_model}</span>
                        </>
                      )}
                    </div>

                    {msg.insufficient_evidence &&
                      (msg.telemetry ? msg.telemetry.indexed_vectors > 0 : documents.length > 0) && (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Not in uploaded PDF &middot; General AI answer
                        </div>
                      )}

                    <div className="text-[14.5px] leading-7 text-[var(--foreground)]">
                      {isStreamingMsg && !msg.content ? (
                        <div className="flex items-center gap-2 py-1 text-xs text-[var(--muted-foreground)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Searching documents and streaming answer...
                        </div>
                      ) : (
                        <>
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              h1: ({ children }) => (
                                <h1 className="mt-4 mb-2 text-lg font-semibold tracking-tight">
                                  {children}
                                </h1>
                              ),
                              h2: ({ children }) => (
                                <h2 className="mt-4 mb-2 text-base font-semibold tracking-tight">
                                  {children}
                                </h2>
                              ),
                              h3: ({ children }) => (
                                <h3 className="mt-3 mb-1.5 text-sm font-semibold">{children}</h3>
                              ),
                              p: ({ children }) => <p className="my-2 leading-7">{children}</p>,
                              ul: ({ children }) => (
                                <ul className="my-2 list-disc space-y-1.5 pl-5">{children}</ul>
                              ),
                              ol: ({ children }) => (
                                <ol className="my-2 list-decimal space-y-1.5 pl-5">{children}</ol>
                              ),
                              li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                              strong: ({ children }) => (
                                <strong className="font-semibold text-[var(--foreground)]">
                                  {children}
                                </strong>
                              ),
                              blockquote: ({ children }) => (
                                <blockquote className="my-2 border-l-2 border-[var(--border)] pl-3 text-[var(--muted-foreground)]">
                                  {children}
                                </blockquote>
                              ),
                              code: ({ children }) => (
                                <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[12px]">
                                  {children}
                                </code>
                              ),
                              a: ({ href, children }) => {
                                if (href?.startsWith("#docmind-cite-")) {
                                  const raw = href.slice("#docmind-cite-".length);
                                  const sep = raw.lastIndexOf("~");
                                  const encodedFile = sep >= 0 ? raw.slice(0, sep) : raw;
                                  const pageNum =
                                    sep >= 0 ? Number(raw.slice(sep + 1)) || 1 : 1;
                                  let decodedFile = encodedFile;
                                  try {
                                    decodedFile = decodeURIComponent(encodedFile);
                                  } catch {
                                    // ignore malformed URI sequence
                                  }
                                  const match = findMatchingCitation(
                                    msg.citations,
                                    decodedFile,
                                    pageNum
                                  );
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (match && onOpenCitationInPdf) {
                                          onOpenCitationInPdf(match);
                                        } else {
                                          onSelectCitations(
                                            msg.citations,
                                            `Focused on ${decodedFile}, page ${pageNum}.`,
                                            match?.chunk_id
                                          );
                                        }
                                      }}
                                      title={`${decodedFile} — Page ${pageNum}`}
                                      className="mx-0.5 inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0 font-mono text-[11px] font-medium leading-5 text-[var(--muted-foreground)] hover:border-zinc-400 hover:text-[var(--foreground)] dark:hover:border-zinc-600 cursor-pointer align-baseline"
                                    >
                                      {children}
                                    </button>
                                  );
                                }
                                return (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline underline-offset-2 hover:opacity-80"
                                  >
                                    {children}
                                  </a>
                                );
                              },
                              table: ({ children }) => (
                                <div className="my-3 overflow-x-auto rounded-md border border-[var(--border)]">
                                  <table className="w-full border-collapse text-left text-xs">
                                    {children}
                                  </table>
                                </div>
                              ),
                              th: ({ children }) => (
                                <th className="border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-medium">
                                  {children}
                                </th>
                              ),
                              td: ({ children }) => (
                                <td className="border-b border-[var(--border)] px-3 py-2">
                                  {children}
                                </td>
                              ),
                            }}
                          >
                            {renderedContent}
                          </ReactMarkdown>
                          {isStreamingMsg && (
                            <span
                              aria-hidden="true"
                              className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-[var(--muted-foreground)] align-text-bottom"
                            />
                          )}
                        </>
                      )}
                    </div>

                    {/* Tidy Two-Zone Answer Footer */}
                    {!isStreamingMsg && (
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border)]/60 pt-2 text-xs text-[var(--muted-foreground)]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {!msg.insufficient_evidence && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              Grounded
                            </span>
                          )}

                          {msg.citations.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectCitations(
                                  msg.citations,
                                  `Showing ${msg.citations.length} retrieved excerpt(s) for this answer.`
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] hover:text-[var(--foreground)] cursor-pointer"
                            >
                              <FileSearch className="h-3.5 w-3.5" />
                              {msg.citations.length}{" "}
                              {msg.citations.length === 1 ? "source" : "sources"}
                            </button>
                          )}

                          {uniqueCitations.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              {uniqueCitations.slice(0, 4).map((c) => (
                                <button
                                  key={c.chunk_id}
                                  type="button"
                                  onClick={() => {
                                    if (onOpenCitationInPdf) {
                                      onOpenCitationInPdf(c);
                                    } else {
                                      onSelectCitations(
                                        msg.citations,
                                        `Focused on ${c.filename}, page ${c.page_number}.`,
                                        c.chunk_id
                                      );
                                    }
                                  }}
                                  className="rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--muted-foreground)] hover:bg-black/[0.05] hover:text-[var(--foreground)] dark:hover:bg-white/[0.07] cursor-pointer"
                                  title={`${c.filename} — Page ${c.page_number}`}
                                >
                                  p.{c.page_number}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3.5 opacity-80 transition-opacity hover:opacity-100">
                          {msg.telemetry && (
                            <button
                              type="button"
                              onClick={() => toggleInspector(msg.id)}
                              aria-expanded={inspectorOpen}
                              aria-label="RAG Pipeline Inspector"
                              className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums hover:text-[var(--foreground)] cursor-pointer"
                            >
                              <Activity className="h-3.5 w-3.5" />
                              {inspectorOpen ? "Hide pipeline" : "Pipeline"} &middot;{" "}
                              {msg.telemetry.retrieval_time_ms}ms / {msg.telemetry.llm_time_ms}ms
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            aria-label="Copy answer"
                            className="inline-flex items-center gap-1 text-[11px] hover:text-[var(--foreground)] cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.telemetry && inspectorOpen && (
                      <PipelineInspector telemetry={msg.telemetry} />
                    )}
                    </article>
                  </React.Fragment>
                );
              })}

              {inlineUploadNotices
                .filter((n) => n.afterMessageCount >= history.length)
                .map(renderInlineUploadCard)}

              {isAsking && !history.some((m) => m.id.startsWith("streaming-")) && (
                <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Searching documents and generating grounded answer...
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Error banner rendered across BOTH empty state and active conversation */}
      {chatError && (
        <div className="bg-[var(--background)] px-4 pb-2 sm:px-8">
          <div
            role="alert"
            className="mx-auto flex max-w-[65ch] flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{chatError}</span>
            </div>
            <div className="flex items-center gap-2">
              {onOpenModelModal && /api key|gemini_api_key|model settings/i.test(chatError) && (
                <Button size="sm" variant="secondary" onClick={onOpenModelModal}>
                  Open Model &amp; API Key
                </Button>
              )}
              {onDismissChatError && (
                <button
                  type="button"
                  onClick={onDismissChatError}
                  aria-label="Dismiss chat error"
                  className="rounded p-1 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Auto-Expanding Prompt Composer with Stop Streaming */}
      <div className="bg-[var(--background)] px-4 pb-4 pt-2 sm:px-8">
        <form onSubmit={(e) => void handleSubmit(e)} className="mx-auto max-w-[65ch]">
          <div className="flex items-end gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 shadow-xs transition-colors focus-within:border-indigo-500/60 dark:focus-within:border-sky-400/50">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                adjustTextareaHeight();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                documents.length > 0
                  ? "Ask a question about your PDFs... (Press / to focus)"
                  : "Say hello, ask anything, or upload a PDF on the left... (Press / to focus)"
              }
              aria-label="Ask a question about your documents"
              className="max-h-36 flex-1 resize-none overflow-y-auto bg-transparent py-1 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
            />
            {isAsking && onStopStreaming ? (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
                className="h-8 w-8 shrink-0 rounded-xl"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                size="icon"
                disabled={isAsking || !input.trim()}
                aria-label="Send question"
                className="h-8 w-8 shrink-0 rounded-xl"
              >
                {isAsking ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </Button>
            )}
          </div>
          <div className="mt-1.5 hidden items-center justify-between px-1 text-[10px] text-[var(--muted-foreground)] sm:flex">
            <span>Enter to send &middot; Shift+Enter for new line</span>
            <span>Press / to focus</span>
          </div>
        </form>
      </div>
    </section>
  );
}
