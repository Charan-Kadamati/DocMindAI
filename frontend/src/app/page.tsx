"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChatWorkspace } from "@/components/chat-workspace";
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

const DEFAULT_LLM_CONFIG: LLMConfig = {
  provider: "gemini",
  model: "gemini-3.5-flash-lite",
  customApiKey: "",
};

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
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
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);

  const [isRefreshingSuggestions, setIsRefreshingSuggestions] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const applySessionPayload = useCallback(
    (
      sessionData: Awaited<ReturnType<typeof fetchSessionState>>,
      sampleData: Awaited<ReturnType<typeof fetchSampleMetadata>>,
      healthData: HealthResponse | null
    ) => {
      setDocuments(sessionData.documents);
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

      const latestAssistant = [...sessionData.chat_history]
        .reverse()
        .find((m) => m.role === "assistant");
      if (latestAssistant) {
        setActiveCitations(latestAssistant.citations || []);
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
      setChatError(err instanceof Error ? err.message : "Failed to connect to backend.");
    }
  }, [applySessionPayload]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchSessionState(),
      fetchSampleMetadata(),
      fetchHealth().catch(() => null),
    ])
      .then(([sessionData, sampleData, healthData]) => {
        if (!cancelled) {
          try {
            const savedRaw = window.sessionStorage.getItem(LLM_SESSION_STORAGE_KEY);
            if (savedRaw) {
              const parsed = JSON.parse(savedRaw) as Partial<LLMConfig>;
              if (parsed.provider && parsed.model) {
                setLlmConfig({
                  provider: parsed.provider,
                  model: parsed.model,
                  customApiKey: parsed.customApiKey || "",
                  baseUrl: parsed.baseUrl,
                });
              }
            }
          } catch {
            // ignore invalid sessionStorage state
          }
          applySessionPayload(sessionData, sampleData, healthData);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setChatError(err instanceof Error ? err.message : "Failed to connect to backend.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applySessionPayload]);

  const handleSaveLlmConfig = (next: LLMConfig) => {
    setLlmConfig(next);
    setChatError(null);
    try {
      window.sessionStorage.setItem(LLM_SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage failure
    }
  };

  const handleUploadFiles = async (files: File[]) => {
    setIsUploading(true);
    setUploadError(null);
    setUploadWarnings([]);
    try {
      const res = await uploadPdfs(files, chunkSize, chunkOverlap, llmConfig);
      setUploadWarnings(res.warnings);
      if (res.suggested_questions.length > 0) {
        setSuggestedQuestions(res.suggested_questions);
      }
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
    try {
      await loadSamplePdf(chunkSize, chunkOverlap);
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
      await syncState();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to delete document.");
    }
  };

  const handleSendQuestion = async (question: string) => {
    setIsAsking(true);
    setChatError(null);
    setHighlightedChunkId(null);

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

    try {
      const res = await askQuestionStream(question, topK, retrievalMode, llmConfig, {
        onMeta: (meta) => {
          setActiveCitations(meta.citations);
          setEvidenceNote(meta.evidence_note);
          if (meta.citations.length > 0) {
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
      });
      setHistory(res.history);
      setActiveCitations(res.citations);
      setEvidenceNote(res.evidence_note);
      setRightPanelOpen(true);
    } catch (err) {
      setHistory(previousHistory);
      setChatError(err instanceof Error ? err.message : "Failed to generate answer.");
    } finally {
      setIsAsking(false);
    }
  };

  const handleClearChat = async () => {
    setChatError(null);
    setHighlightedChunkId(null);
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
        onToggleLeftSidebar={() => setMobileLeftOpen((v) => !v)}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
        rightPanelOpen={rightPanelOpen}
        citationCount={activeCitations.length}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Sidebar */}
        <div className="hidden w-72 shrink-0 lg:block">
          <DocumentSidebar
            documents={documents}
            totalPages={totalPages}
            totalChunks={totalChunks}
            indexedVectors={indexedVectors}
            chunkSize={chunkSize}
            chunkOverlap={chunkOverlap}
            topK={topK}
            retrievalMode={retrievalMode}
            onChangeChunkSize={setChunkSize}
            onChangeChunkOverlap={setChunkOverlap}
            onChangeTopK={setTopK}
            onChangeRetrievalMode={setRetrievalMode}
            onUploadFiles={handleUploadFiles}
            onLoadSample={handleLoadSample}
            onDeleteDocument={handleDeleteDocument}
            onPreviewDocument={(doc) =>
              setPdfPreviewTarget({
                documentId: doc.document_id,
                filename: doc.filename,
                pageNumber: 1,
                pageCount: doc.page_count,
              })
            }
            onResetSession={handleResetSession}
            isUploading={isUploading}
            uploadError={uploadError}
            uploadWarnings={uploadWarnings}
            onDismissError={() => setUploadError(null)}
          />
        </div>

        {/* Mobile Left Sidebar Drawer */}
        {mobileLeftOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-72 max-w-[85vw] shadow-xl">
              <DocumentSidebar
                documents={documents}
                totalPages={totalPages}
                totalChunks={totalChunks}
                indexedVectors={indexedVectors}
                chunkSize={chunkSize}
                chunkOverlap={chunkOverlap}
                topK={topK}
                retrievalMode={retrievalMode}
                onChangeChunkSize={setChunkSize}
                onChangeChunkOverlap={setChunkOverlap}
                onChangeTopK={setTopK}
                onChangeRetrievalMode={setRetrievalMode}
                onUploadFiles={handleUploadFiles}
                onLoadSample={handleLoadSample}
                onDeleteDocument={handleDeleteDocument}
                onPreviewDocument={(doc) => {
                  setMobileLeftOpen(false);
                  setPdfPreviewTarget({
                    documentId: doc.document_id,
                    filename: doc.filename,
                    pageNumber: 1,
                    pageCount: doc.page_count,
                  });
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
          history={history}
          suggestedQuestions={suggestedQuestions}
          retrievalMode={retrievalMode}
          isAsking={isAsking}
          isRefreshingSuggestions={isRefreshingSuggestions}
          chatError={chatError}
          onSendQuestion={handleSendQuestion}
          onClearChat={handleClearChat}
          onLoadSample={handleLoadSample}
          onRefreshSuggestions={handleRefreshSuggestions}
          onOpenModelModal={() => setModelModalOpen(true)}
          onSelectCitations={(citations, note, chunkId) => {
            setActiveCitations(citations);
            setEvidenceNote(note);
            setHighlightedChunkId(chunkId ?? null);
            setRightPanelOpen(true);
          }}
        />

        {/* Collapsible Right Source Panel */}
        {rightPanelOpen && (
          <div className="fixed inset-y-12 right-0 z-30 w-88 max-w-[90vw] shadow-lg xl:static xl:z-auto xl:w-96 xl:shrink-0 xl:shadow-none">
            <SourcePanel
              citations={activeCitations}
              evidenceNote={evidenceNote}
              highlightedChunkId={highlightedChunkId}
              onOpenCitationInPdf={(cite) => {
                const doc = documents.find((d) => d.document_id === cite.document_id);
                setPdfPreviewTarget({
                  documentId: cite.document_id,
                  filename: cite.filename,
                  pageNumber: cite.page_number,
                  pageCount: doc?.page_count || cite.page_number,
                  highlightExcerpt: cite.excerpt,
                  similarityScore: cite.similarity_score,
                  scoreLabel: cite.score_label,
                });
              }}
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

      {pdfPreviewTarget && (
        <PdfPreviewModal
          key={`${pdfPreviewTarget.documentId}:${pdfPreviewTarget.pageNumber}:${
            pdfPreviewTarget.highlightExcerpt || ""
          }`}
          target={pdfPreviewTarget}
          onClose={() => setPdfPreviewTarget(null)}
        />
      )}
    </div>
  );
}
