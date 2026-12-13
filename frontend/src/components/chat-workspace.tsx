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
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { ChatHistoryItem, CitationItem, DocumentRecord, RetrievalMode } from "@/lib/types";
import { PipelineInspector } from "./pipeline-inspector";
import { Button } from "./ui/primitives";

interface ChatWorkspaceProps {
  documents: DocumentRecord[];
  history: ChatHistoryItem[];
  suggestedQuestions: string[];
  retrievalMode: RetrievalMode;
  isAsking: boolean;
  isRefreshingSuggestions?: boolean;
  chatError: string | null;
  onSendQuestion: (question: string) => Promise<void>;
  onClearChat: () => Promise<void>;
  onLoadSample: () => Promise<void>;
  onRefreshSuggestions?: () => Promise<void>;
  onOpenModelModal?: () => void;
  onSelectCitations: (citations: CitationItem[], note?: string, chunkId?: string) => void;
}

export function ChatWorkspace({
  documents,
  history,
  suggestedQuestions,
  retrievalMode,
  isAsking,
  isRefreshingSuggestions = false,
  chatError,
  onSendQuestion,
  onClearChat,
  onLoadSample,
  onRefreshSuggestions,
  onOpenModelModal,
  onSelectCitations,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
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

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isAsking) return;
    setInput("");
    await onSendQuestion(trimmed);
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

  return (
    <section
      aria-label="Chat workspace"
      className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--background)]"
    >
      {/* Floating Clear Chat button only when a conversation exists */}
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
      <div className="flex-1 overflow-y-auto px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-2xl">
          {history.length === 0 ? (
            <div className="pt-8 sm:pt-16">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Hybrid RAG &middot; FAISS + BM25
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-[30px]">
                Ask your documents anything.
              </h1>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[var(--muted-foreground)]">
                Upload PDFs on the left and query them with grounded citations. Switch between
                Google Gemini, ChatGPT, Claude, or custom endpoints anytime from the header.
              </p>

              {documents.length === 0 && (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-xs">
                  <span className="text-[var(--muted-foreground)]">
                    Start immediately with the bundled 5-page NovaSphere handbook:
                  </span>
                  <Button size="sm" variant="primary" onClick={() => void onLoadSample()}>
                    Load Sample PDF
                  </Button>
                </div>
              )}

              {displayedPrompts.length > 0 && (
                <div className="mt-8">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
                      {documents.length > 0 && !documents.every((d) => d.is_sample)
                        ? "Suggested from your PDFs"
                        : "Suggested questions"}
                    </span>
                    {documents.length > 0 && onRefreshSuggestions && (
                      <button
                        type="button"
                        onClick={() => void onRefreshSuggestions()}
                        disabled={isRefreshingSuggestions || isAsking}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${isRefreshingSuggestions ? "animate-spin" : ""}`}
                        />
                        Refresh
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]">
                    {displayedPrompts.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={isAsking}
                        onClick={() => void onSendQuestion(q)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[13px] text-[var(--foreground)] hover:bg-[var(--surface)] cursor-pointer disabled:opacity-50"
                      >
                        <span>{q}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-9">
              {history.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl bg-[var(--surface-muted)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--foreground)]">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const isStreamingMsg = msg.id.startsWith("streaming-");
                const inspectorOpen = Boolean(openInspectors[msg.id]);

                // Deduplicate quick page pills per (filename, page_number)
                const uniqueCitations: CitationItem[] = [];
                const seenKeys = new Set<string>();
                for (const c of msg.citations) {
                  const k = `${c.filename}:${c.page_number}`;
                  if (!seenKeys.has(k)) {
                    seenKeys.add(k);
                    uniqueCitations.push(c);
                  }
                }

                return (
                  <article key={msg.id} className="space-y-2.5">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                      <span className="flex h-5 w-5 items-center justify-center rounded bg-zinc-900 font-mono text-[9px] font-bold text-white dark:bg-zinc-100 dark:text-zinc-950">
                        DM
                      </span>
                      <span className="font-medium text-[var(--foreground)]">DocuMind</span>
                      {msg.telemetry?.retrieval_config.llm_model && (
                        <>
                          <span>&middot;</span>
                          <span className="font-mono">{msg.telemetry.retrieval_config.llm_model}</span>
                        </>
                      )}
                    </div>

                    {msg.insufficient_evidence && (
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
                                <h1 className="mt-4 mb-2 text-lg font-semibold tracking-tight">{children}</h1>
                              ),
                              h2: ({ children }) => (
                                <h2 className="mt-4 mb-2 text-base font-semibold tracking-tight">{children}</h2>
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
                                <strong className="font-semibold text-[var(--foreground)]">{children}</strong>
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
                              table: ({ children }) => (
                                <div className="my-3 overflow-x-auto rounded-md border border-[var(--border)]">
                                  <table className="w-full border-collapse text-left text-xs">{children}</table>
                                </div>
                              ),
                              th: ({ children }) => (
                                <th className="border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-medium">
                                  {children}
                                </th>
                              ),
                              td: ({ children }) => (
                                <td className="border-b border-[var(--border)] px-3 py-2">{children}</td>
                              ),
                            }}
                          >
                            {msg.content}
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

                    {/* Minimal clickable page references */}
                    {uniqueCitations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {uniqueCitations.slice(0, 5).map((c) => (
                          <button
                            key={c.chunk_id}
                            type="button"
                            onClick={() =>
                              onSelectCitations(
                                msg.citations,
                                `Focused on ${c.filename}, page ${c.page_number}.`,
                                c.chunk_id
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)] hover:border-zinc-400 hover:text-[var(--foreground)] dark:hover:border-zinc-600 cursor-pointer"
                            title={`${c.filename} — Page ${c.page_number}`}
                          >
                            <span>p.{c.page_number}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Quiet editorial actions row */}
                    {!isStreamingMsg && (
                      <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-[var(--muted-foreground)]">
                        {!msg.insufficient_evidence && (
                          <span className="inline-flex items-center gap-1.5">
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
                            className="inline-flex items-center gap-1 hover:text-[var(--foreground)] cursor-pointer"
                          >
                            <FileSearch className="h-3.5 w-3.5" />
                            {msg.citations.length} sources
                          </button>
                        )}

                        {msg.telemetry && (
                          <button
                            type="button"
                            onClick={() => toggleInspector(msg.id)}
                            aria-expanded={inspectorOpen}
                            aria-label="RAG Pipeline Inspector"
                            className="inline-flex items-center gap-1 font-mono text-[11px] hover:text-[var(--foreground)] cursor-pointer"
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
                          className="inline-flex items-center gap-1 hover:text-[var(--foreground)] cursor-pointer"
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
                    )}

                    {msg.telemetry && inspectorOpen && (
                      <PipelineInspector telemetry={msg.telemetry} />
                    )}
                  </article>
                );
              })}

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
            className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{chatError}</span>
            </div>
            {onOpenModelModal && /api key|gemini_api_key|model settings/i.test(chatError) && (
              <Button size="sm" variant="secondary" onClick={onOpenModelModal}>
                Open Model &amp; API Key
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Floating Prompt Composer */}
      <div className="bg-[var(--background)] px-4 pb-4 pt-2 sm:px-8">
        <form onSubmit={(e) => void handleSubmit(e)} className="mx-auto max-w-2xl">
          <div className="flex items-end gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 shadow-xs focus-within:border-zinc-400 dark:focus-within:border-zinc-600">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                documents.length > 0
                  ? "Ask a question about your PDFs... (Press / to focus)"
                  : "Upload a PDF or load the sample document first..."
              }
              aria-label="Ask a question about your documents"
              className="max-h-36 flex-1 resize-none bg-transparent py-1 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
            />
            <Button
              type="submit"
              variant="primary"
              size="icon"
              disabled={isAsking || !input.trim()}
              aria-label="Send question"
              className="h-8 w-8 shrink-0 rounded-xl"
            >
              {isAsking ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
