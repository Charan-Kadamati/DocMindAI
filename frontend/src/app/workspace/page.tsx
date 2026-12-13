"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChatWorkspace, type InlineUploadNotice } from "@/components/chat-workspace";
import { DocumentSidebar } from "@/components/document-sidebar";
import { HeaderNav } from "@/components/header-nav";
import { ModelSettingsModal } from "@/components/model-settings-modal";
import { PdfPreviewModal, type PdfPreviewTarget } from "@/components/pdf-preview-modal";
import { SourcePanel } from "@/components/source-panel";
import {
  askQuestionStream,
  clearConversation,
  deleteDocument,
  fetchHealth,
  fetchSampleMetadata,
  fetchSessionState,
  loadSamplePdf,
  refreshSuggestions,
  resetSession,
  uploadPdfs,
} from "@/lib/api";
import type {
  ChatHistoryItem,
  CitationItem,
  DocumentRecord,
  HealthResponse,
  LLMConfig,
  RetrievalMode,
} from "@/lib/types";

const LLM_SESSION_STORAGE_KEY = "documind_llm_config";
const UI_STATE_STORAGE_PREFIX = "documind_ui_state_v1:";

interface PersistedWorkspaceUiState {
  selectedDocIds?: string[] | null;
  inlineUploadNotices?: InlineUploadNotice[];
}

const DEFAULT_LLM_CONFIG: LLMConfig = {
  provider: "gemini",
  model: "gemini-3.5-flash-lite",
  customApiKey: "",
  baseUrl: "",
};

function WorkspaceContent() {
  const searchParams = useSearchParams();
  const autoSampleRequested = searchParams.get("sample") === "1";
  const autoSampleDoneRef = useRef(false);
  const initialChunkRef = useRef({ chunkSize: 500, chunkOverlap: 100 });
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const hydratedUiSessionRef = useRef<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[] | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [totalChunks, setTotalChunks] = useState(0);
  const [indexedVectors, setIndexedVectors] = useState(0);
  const [history, setHistory] = useState<ChatHistoryItem[]>([]);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);

  const [chunkSize, setChunkSize] = useState(500);
  const [chunkOverlap, setChunkOverlap] = useState(100);
  const [topK, setTopK] = useState(5);
  const [retrievalMode, setRetrievalMode] = useState<RetrievalMode>("hybrid");

  const [llmConfig, setLlmConfig] = useState<LLMConfig>(DEFAULT_LLM_CONFIG);
  const [modelModalOpen, setModelModalOpen] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);

  const [isAsking, setIsAsking] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [activeCitations, setActiveCitations] = useState<CitationItem[]>([]);
  const [evidenceNote, setEvidenceNote] = useState<string | undefined>(undefined);
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>(null);

  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<"evidence" | "pdf">("evidence");
  const [dockedPdfTarget, setDockedPdfTarget] = useState<PdfPreviewTarget | null>(null);
  const [expandedPdfTarget, setExpandedPdfTarget] = useState<PdfPreviewTarget | null>(null);

  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [desktopLeftOpen, setDesktopLeftOpen] = useState(true);
  const [isRefreshingSuggestions, setIsRefreshingSuggestions] = useState(false);
  const [inlineUploadNotices, setInlineUploadNotices] = useState<InlineUploadNotice[]>([]);

  const applySessionPayload = useCallback(
    (
      sessionData: Awaited<ReturnType<typeof fetchSessionState>>,
      sampleData: Awaited<ReturnType<typeof fetchSampleMetadata>>,
      healthData: HealthResponse | null
    ) => {
      const validDocIds = new Set(sessionData.documents.map((doc) => doc.document_id));
      const storageKey = `${UI_STATE_STORAGE_PREFIX}${sessionData.session_id}`;
      const isInitialHydration = hydratedUiSessionRef.current !== sessionData.session_id;
      activeSessionIdRef.current = sessionData.session_id;

      let restoredUi: PersistedWorkspaceUiState | null = null;
      if (isInitialHydration) {
        hydratedUiSessionRef.current = sessionData.session_id;
        try {
          const rawUi = window.sessionStorage.getItem(storageKey);
          if (rawUi) {
            restoredUi = JSON.parse(rawUi) as PersistedWorkspaceUiState;
          }
        } catch {
          restoredUi = null;
        }
      }

      setDocuments(sessionData.documents);
      setSelectedDocIds((prev) => {
        const sourceSelection = isInitialHydration && restoredUi ? restoredUi.selectedDocIds ?? null : prev;
        if (sourceSelection === null || sessionData.documents.length === 0) return null;
        const valid = sourceSelection.filter((id) => validDocIds.has(id));
        return valid.length === 0 || valid.length === sessionData.documents.length ? null : valid;
      });
      setInlineUploadNotices((prev) => {
        const sourceNotices =
          isInitialHydration && restoredUi && Array.isArray(restoredUi.inlineUploadNotices)
            ? restoredUi.inlineUploadNotices
            : prev;
        if (sessionData.chat_history.length === 0) return [];
        return sourceNotices
          .filter((notice) => notice.afterMessageCount <= sessionData.chat_history.length)
          .map((notice) => ({
            ...notice,
            documents: notice.documents.filter((doc) => validDocIds.has(doc.document_id)),
          }))
          .filter((notice) => notice.documents.length > 0);
      });
      setTotalPages(sessionData.total_pages);
      setTotalChunks(sessionData.total_chunks);
      setIndexedVectors(sessionData.indexed_vectors);
      setHistory(sessionData.chat_history);
      if (sessionData.documents.length > 0 && sessionData.suggested_questions.length > 0) {
        setSuggestedQuestions(sessionData.suggested_questions);
      } else if (sessionData.documents.length === 0) {
        setSuggestedQuestions(sampleData.suggested_questions);
      } else {
        setSuggestedQuestions([]);
      }
      if (healthData) {
        setHealth(healthData);
      }
      if (sessionData.chat_history.length > 0) {
        const lastAssistant = [...sessionData.chat_history]
          .reverse()
          .find((m) => m.role === "assistant");
        if (lastAssistant) {
          setActiveCitations(lastAssistant.citations);
          if (lastAssistant.citations.length > 0) {
            setRightPanelOpen(true);
          }
        }
      }
    },
    []
  );

  const syncState = useCallback(async () => {
    try {
      const [sessionData, sampleData, healthData] = await Promise.all([
        fetchSessionState(),
        fetchSampleMetadata(),
        fetchHealth().catch(() => null),
      ]);
      applySessionPayload(sessionData, sampleData, healthData);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to connect to backend.");
    }
  }, [applySessionPayload]);

  useEffect(() => {
    let active = true;

    const loadInitialState = async () => {
      let hasSavedConfig = false;
      try {
        const savedRaw = window.sessionStorage.getItem(LLM_SESSION_STORAGE_KEY);
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw) as Partial<LLMConfig>;
          if (parsed.provider) {
            hasSavedConfig = true;
            setLlmConfig({
              provider: parsed.provider,
              model: parsed.model || DEFAULT_LLM_CONFIG.model,
              customApiKey: parsed.customApiKey || "",
              baseUrl: parsed.baseUrl || "",
            });
          }
        }
      } catch {
        // ignore storage errors
      }

      try {
        const [sessionData, sampleData, healthData] = await Promise.all([
          fetchSessionState(),
          fetchSampleMetadata(),
          fetchHealth().catch(() => null),
        ]);
        if (!active) return;

        if (!hasSavedConfig && healthData?.llm_model) {
          setLlmConfig((prev) =>
            prev.provider === "gemini" && !prev.customApiKey
              ? { ...prev, model: healthData.llm_model }
              : prev
          );
        }

        if (
          autoSampleRequested &&
          !autoSampleDoneRef.current &&
          sessionData.documents.length === 0
        ) {
          autoSampleDoneRef.current = true;
          await loadSamplePdf(
            initialChunkRef.current.chunkSize,
            initialChunkRef.current.chunkOverlap
          );
          const refreshed = await fetchSessionState();
          if (active) {
            applySessionPayload(refreshed, sampleData, healthData);
          }
          return;
        }
        applySessionPayload(sessionData, sampleData, healthData);
      } catch (err) {
        if (active) {
          setUploadError(err instanceof Error ? err.message : "Failed to connect to backend.");
        }
      }
    };

    void loadInitialState();
    return () => {
      active = false;
    };
  }, [applySessionPayload, autoSampleRequested]);

  useEffect(() => {
    const sid = activeSessionIdRef.current;
    if (!sid || hydratedUiSessionRef.current !== sid) return;
    try {
      window.sessionStorage.setItem(
        `${UI_STATE_STORAGE_PREFIX}${sid}`,
        JSON.stringify({
          selectedDocIds,
          inlineUploadNotices,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [selectedDocIds, inlineUploadNotices]);

  const handleSaveLlmConfig = (next: LLMConfig) => {
    setLlmConfig(next);
    setChatError(null);
    try {
      window.sessionStorage.setItem(LLM_SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage failure
    }
  };

  const handleToggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) => {
      const current = prev === null ? documents.map((d) => d.document_id) : prev;
      const next = current.includes(docId)
        ? current.filter((id) => id !== docId)
        : [...current, docId];
      if (next.length === 0) return current; // Keep at least 1 document active
      if (next.length === documents.length) return null;
      return next;
    });
  };

  const handleUploadFiles = async (files: File[]) => {
    setIsUploading(true);
    setUploadError(null);
    setUploadWarnings([]);
    const historyCountAtUpload = history.length;
    try {
      const res = await uploadPdfs(files, chunkSize, chunkOverlap, llmConfig);
      setUploadWarnings(res.warnings);
      if (res.suggested_questions.length > 0) {
        setSuggestedQuestions(res.suggested_questions);
      }
      if (historyCountAtUpload > 0 && res.uploaded_documents.length > 0) {
        setInlineUploadNotices((prev) => [
          ...prev,
          {
            id: `upload-${Date.now()}`,
            afterMessageCount: historyCountAtUpload,
            documents: res.uploaded_documents,
            questions: res.suggested_questions,
          },
        ]);
      }
      setSelectedDocIds((prev) => {
        if (prev === null) return null;
        return [...prev, ...res.uploaded_documents.map((d) => d.document_id)];
      });
      await syncState();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to upload PDF.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleRefreshSuggestions = async () => {
    if (documents.length === 0 || isRefreshingSuggestions) return;
    setIsRefreshingSuggestions(true);
    try {
      const questions = await refreshSuggestions(llmConfig);
      setSuggestedQuestions(questions);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to refresh suggestions.");
    } finally {
      setIsRefreshingSuggestions(false);
    }
  };

  const handleLoadSample = async () => {
    setIsUploading(true);
    setUploadError(null);
    setUploadWarnings([]);
    const historyCountAtUpload = history.length;
    try {
      const res = await loadSamplePdf(chunkSize, chunkOverlap);
      if (historyCountAtUpload > 0 && res.uploaded_documents.length > 0) {
        setInlineUploadNotices((prev) => [
          ...prev,
          {
            id: `sample-${Date.now()}`,
            afterMessageCount: historyCountAtUpload,
            documents: res.uploaded_documents,
            questions: res.suggested_questions,
          },
        ]);
      }
      setSelectedDocIds((prev) => {
        if (prev === null) return null;
        return [...prev, ...res.uploaded_documents.map((d) => d.document_id)];
      });
      await syncState();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to load sample PDF.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    setUploadError(null);
    try {
      await deleteDocument(docId);
      if (dockedPdfTarget?.documentId === docId) {
        setDockedPdfTarget(null);
        setRightPanelTab("evidence");
      }
      await syncState();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to delete document.");
    }
  };

  const handleOpenCitationInPdf = (cite: CitationItem) => {
    const doc = documents.find((d) => d.document_id === cite.document_id);
    setDockedPdfTarget({
      documentId: cite.document_id,
      filename: cite.filename,
      pageNumber: cite.page_number,
      pageCount: doc?.page_count || cite.page_number,
      highlightExcerpt: cite.excerpt,
      similarityScore: cite.similarity_score,
      scoreLabel: cite.score_label,
    });
    setHighlightedChunkId(cite.chunk_id);
    setRightPanelTab("pdf");
    setRightPanelOpen(true);
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleSendQuestion = async (question: string): Promise<boolean> => {
    setIsAsking(true);
    setChatError(null);
    setHighlightedChunkId(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const stamp = Date.now();
    const optimisticUserMsg: ChatHistoryItem = {
      id: `pending-user-${stamp}`,
      role: "user",
      content: question,
      timestamp: new Date().toISOString(),
      citations: [],
      grounded: true,
      insufficient_evidence: false,
    };
    const streamingAssistantId = `streaming-assistant-${stamp}`;
    const streamingAssistantMsg: ChatHistoryItem = {
      id: streamingAssistantId,
      role: "assistant",
      content: "",
      timestamp: new Date().toISOString(),
      citations: [],
      grounded: true,
      insufficient_evidence: false,
    };
    const previousHistory = history;
    setHistory([...previousHistory, optimisticUserMsg, streamingAssistantMsg]);

    let succeeded = true;
    try {
      const res = await askQuestionStream(
        question,
        topK,
        retrievalMode,
        llmConfig,
        {
          onMeta: (meta) => {
            setActiveCitations(meta.citations);
            setEvidenceNote(meta.evidence_note);
            if (meta.citations.length > 0) {
              setRightPanelTab("evidence");
              setRightPanelOpen(true);
            }
            setHistory((prev) =>
              prev.map((m) =>
                m.id === streamingAssistantId
                  ? {
                      ...m,
                      citations: meta.citations,
                      insufficient_evidence: meta.insufficient_evidence,
                    }
                  : m
              )
            );
          },
          onDelta: (deltaText) => {
            setHistory((prev) =>
              prev.map((m) =>
                m.id === streamingAssistantId ? { ...m, content: m.content + deltaText } : m
              )
            );
          },
        },
        {
          documentIds: selectedDocIds,
          signal: controller.signal,
        }
      );
      setHistory(res.history);
      setActiveCitations(res.citations);
      setEvidenceNote(res.evidence_note);
      if (res.citations.length > 0) {
        setRightPanelTab("evidence");
        setRightPanelOpen(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setHistory((prev) =>
          prev
            .filter((m) => !(m.id === streamingAssistantId && !m.content.trim()))
            .map((m) =>
              m.id === streamingAssistantId
                ? { ...m, id: `stopped-${stamp}`, content: `${m.content}\n\n*(Stopped)*` }
                : m
            )
        );
      } else {
        succeeded = false;
        setHistory(previousHistory);
        setChatError(err instanceof Error ? err.message : "Failed to generate answer.");
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsAsking(false);
    }
    return succeeded;
  };

  const handleClearChat = async () => {
    setChatError(null);
    setHighlightedChunkId(null);
    setInlineUploadNotices([]);
    try {
      await clearConversation();
      setHistory([]);
      setActiveCitations([]);
      setEvidenceNote(undefined);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to clear conversation.");
    }
  };

  const handleResetSession = async () => {
    setUploadError(null);
    setChatError(null);
    setHighlightedChunkId(null);
    setDockedPdfTarget(null);
    setExpandedPdfTarget(null);
    setSelectedDocIds(null);
    setInlineUploadNotices([]);
    setRightPanelOpen(false);
    if (activeSessionIdRef.current) {
      try {
        window.sessionStorage.removeItem(`${UI_STATE_STORAGE_PREFIX}${activeSessionIdRef.current}`);
      } catch {
        // ignore storage errors
      }
    }
    try {
      await resetSession();
      setDocuments([]);
      setTotalPages(0);
      setTotalChunks(0);
      setIndexedVectors(0);
      setHistory([]);
      setActiveCitations([]);
      setEvidenceNote(undefined);
      setUploadWarnings([]);
      const sampleData = await fetchSampleMetadata().catch(() => null);
      if (sampleData) {
        setSuggestedQuestions(sampleData.suggested_questions);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to reset session.");
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--background)]">
      <HeaderNav
        health={health}
        llmConfig={llmConfig}
        onOpenModelModal={() => setModelModalOpen(true)}
        onToggleLeftSidebar={() => {
          if (typeof window !== "undefined" && window.innerWidth >= 1024) {
            setDesktopLeftOpen((v) => !v);
          } else {
            setMobileLeftOpen((v) => !v);
          }
        }}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
        rightPanelOpen={rightPanelOpen}
        citationCount={activeCitations.length}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Collapsible Desktop Left Sidebar */}
        {desktopLeftOpen && (
          <div className="hidden w-72 shrink-0 lg:block">
            <DocumentSidebar
            documents={documents}
            selectedDocIds={selectedDocIds}
            totalPages={totalPages}
            totalChunks={totalChunks}
            indexedVectors={indexedVectors}
            chunkSize={chunkSize}
            chunkOverlap={chunkOverlap}
            topK={topK}
            retrievalMode={retrievalMode}
            onToggleDocSelection={handleToggleDocSelection}
            onSelectAllDocs={() => setSelectedDocIds(null)}
            onChangeChunkSize={setChunkSize}
            onChangeChunkOverlap={setChunkOverlap}
            onChangeTopK={setTopK}
            onChangeRetrievalMode={setRetrievalMode}
            onUploadFiles={handleUploadFiles}
            onLoadSample={handleLoadSample}
            onDeleteDocument={handleDeleteDocument}
            onPreviewDocument={(doc) => {
              setDockedPdfTarget({
                documentId: doc.document_id,
                filename: doc.filename,
                pageNumber: 1,
                pageCount: doc.page_count,
              });
              setRightPanelTab("pdf");
              setRightPanelOpen(true);
            }}
            onResetSession={handleResetSession}
            isUploading={isUploading}
            uploadError={uploadError}
            uploadWarnings={uploadWarnings}
            onDismissError={() => setUploadError(null)}
          />
          </div>
        )}

        {/* Mobile Left Sidebar Drawer */}
        {mobileLeftOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-72 max-w-[85vw] shadow-xl">
              <DocumentSidebar
                documents={documents}
                selectedDocIds={selectedDocIds}
                totalPages={totalPages}
                totalChunks={totalChunks}
                indexedVectors={indexedVectors}
                chunkSize={chunkSize}
                chunkOverlap={chunkOverlap}
                topK={topK}
                retrievalMode={retrievalMode}
                onToggleDocSelection={handleToggleDocSelection}
                onSelectAllDocs={() => setSelectedDocIds(null)}
                onChangeChunkSize={setChunkSize}
                onChangeChunkOverlap={setChunkOverlap}
                onChangeTopK={setTopK}
                onChangeRetrievalMode={setRetrievalMode}
                onUploadFiles={handleUploadFiles}
                onLoadSample={handleLoadSample}
                onDeleteDocument={handleDeleteDocument}
                onPreviewDocument={(doc) => {
                  setMobileLeftOpen(false);
                  setDockedPdfTarget({
                    documentId: doc.document_id,
                    filename: doc.filename,
                    pageNumber: 1,
                    pageCount: doc.page_count,
                  });
                  setRightPanelTab("pdf");
                  setRightPanelOpen(true);
                }}
                onResetSession={handleResetSession}
                isUploading={isUploading}
                uploadError={uploadError}
                uploadWarnings={uploadWarnings}
                onDismissError={() => setUploadError(null)}
                onCloseMobile={() => setMobileLeftOpen(false)}
              />
            </div>
            <div
              className="flex-1 bg-black/40"
              onClick={() => setMobileLeftOpen(false)}
            />
          </div>
        )}

        {/* Central Chat Area */}
        <ChatWorkspace
          documents={documents}
          selectedDocIds={selectedDocIds}
          history={history}
          inlineUploadNotices={inlineUploadNotices}
          onDismissUploadNotice={(id) =>
            setInlineUploadNotices((prev) => prev.filter((n) => n.id !== id))
          }
          suggestedQuestions={suggestedQuestions}
          retrievalMode={retrievalMode}
          isAsking={isAsking}
          isUploading={isUploading}
          isRefreshingSuggestions={isRefreshingSuggestions}
          chatError={chatError}
          onDismissChatError={() => setChatError(null)}
          onSendQuestion={handleSendQuestion}
          onStopStreaming={handleStopStreaming}
          onClearChat={handleClearChat}
          onLoadSample={handleLoadSample}
          onUploadFiles={handleUploadFiles}
          onPreviewDocument={(doc) => {
            setDockedPdfTarget({
              documentId: doc.document_id,
              filename: doc.filename,
              pageNumber: 1,
              pageCount: doc.page_count,
            });
            setRightPanelTab("pdf");
            setRightPanelOpen(true);
          }}
          onRefreshSuggestions={handleRefreshSuggestions}
          onOpenModelModal={() => setModelModalOpen(true)}
          onSelectCitations={(citations, note, chunkId) => {
            setActiveCitations(citations);
            setEvidenceNote(note);
            setHighlightedChunkId(chunkId ?? null);
            setRightPanelTab("evidence");
            setRightPanelOpen(true);
          }}
          onOpenCitationInPdf={handleOpenCitationInPdf}
        />

        {/* Collapsible Right Split-View Panel (Evidence + Docked PDF Reader) */}
        {rightPanelOpen && (
          <div
            className={`fixed inset-y-12 right-0 z-30 max-w-[92vw] shadow-lg xl:static xl:z-auto xl:shrink-0 xl:shadow-none ${
              rightPanelTab === "pdf" ? "w-96 xl:w-[460px]" : "w-88 xl:w-96"
            }`}
          >
            <SourcePanel
              citations={activeCitations}
              evidenceNote={evidenceNote}
              highlightedChunkId={highlightedChunkId}
              pdfTarget={dockedPdfTarget}
              panelTab={rightPanelTab}
              onChangeTab={setRightPanelTab}
              onOpenCitationInPdf={handleOpenCitationInPdf}
              onExpandPdfModal={(t) => setExpandedPdfTarget(t)}
              onClose={() => setRightPanelOpen(false)}
            />
          </div>
        )}
      </main>

      {modelModalOpen && (
        <ModelSettingsModal
          open={modelModalOpen}
          config={llmConfig}
          defaultServerModel={health?.llm_model || "gemini-3.5-flash-lite"}
          onSave={handleSaveLlmConfig}
          onClose={() => setModelModalOpen(false)}
        />
      )}

      {expandedPdfTarget && (
        <PdfPreviewModal
          key={`${expandedPdfTarget.documentId}:${expandedPdfTarget.pageNumber}:${
            expandedPdfTarget.highlightExcerpt || ""
          }`}
          target={expandedPdfTarget}
          onClose={() => setExpandedPdfTarget(null)}
        />
      )}
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-[var(--background)] text-xs text-[var(--muted-foreground)]">
          Loading DocuMind workspace...
        </div>
      }
    >
      <WorkspaceContent />
    </Suspense>
  );
}
