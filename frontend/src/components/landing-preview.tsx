"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

interface SampleScenario {
  id: string;
  label: string;
  question: string;
  answerPrefix: string;
  answerHighlight: string;
  answerSuffix: string;
  pageNumber: number;
  sectionHeading: string;
  excerptBefore: string;
  excerptMarked: string;
  excerptAfter: string;
}

const SAMPLE_SCENARIOS: SampleScenario[] = [
  {
    id: "slas",
    label: "Production SLAs",
    question: "What are NovaSphere's production SLAs?",
    answerPrefix: "NovaSphere targets ",
    answerHighlight: "99.95% monthly availability, P95 retrieval under 120 ms, and 15 MB max PDF upload",
    answerSuffix: ".",
    pageNumber: 1,
    sectionHeading: "2. Production Service Level Agreements (SLAs)",
    excerptBefore: "Monthly API Availability SLA: ",
    excerptMarked: "99.95% uptime measured across regional health probes",
    excerptAfter: ". Retrieval P95 under 120 ms.",
  },
  {
    id: "chunking",
    label: "Chunk Overlap",
    question: "Why use 500-token chunks with 100 overlap?",
    answerPrefix: "Meridian Search splits page text into ",
    answerHighlight: "500-token chunks with 100 overlapping tokens (20%)",
    answerSuffix: " so clauses across boundaries keep full context.",
    pageNumber: 2,
    sectionHeading: "2.2 Overlapping Sliding-Window Chunking",
    excerptBefore: "Splits extracted page text using a ",
    excerptMarked: "default chunk size of 500 tokens and a default overlap of 100 tokens",
    excerptAfter: " (20% overlap).",
  },
  {
    id: "faiss",
    label: "FAISS IndexFlatIP",
    question: "Why select FAISS IndexFlatIP?",
    answerPrefix: "Exact inner product delivers ",
    answerHighlight: "100% recall under 100,000 chunks",
    answerSuffix: " and rebuilds strictly from validated float32 numpy arrays.",
    pageNumber: 3,
    sectionHeading: "3.2 FAISS Index Selection and Security Policy",
    excerptBefore: "Prohibits untrusted .faiss binaries; validated float32 arrays are ",
    excerptMarked: "reconstructed into IndexFlatIP in memory",
    excerptAfter: " with 100% exact recall.",
  },
];

export function LandingPreview() {
  const [activeId, setActiveId] = useState<string>(SAMPLE_SCENARIOS[0].id);
  const [pulsePdf, setPulsePdf] = useState(false);

  const active = SAMPLE_SCENARIOS.find((item) => item.id === activeId) ?? SAMPLE_SCENARIOS[0];

  const handleInspectCitation = () => {
    setPulsePdf(true);
    window.setTimeout(() => setPulsePdf(false), 600);
  };

  return (
    <div className="mx-auto mt-10 max-w-4xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-lg shadow-slate-950/5 dark:shadow-2xl dark:shadow-black/50">
      {/* Minimal Window Bar */}
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex items-center gap-2 font-mono">
          <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span className="font-semibold text-[var(--foreground)]">
            NovaSphere_AI_Engineering_Handbook.pdf
          </span>
          <span className="hidden sm:inline">&middot; 5 pages</span>
        </div>
        <Link
          href="/workspace?sample=1"
          className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
        >
          <span>Load in Workspace</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>

      {/* 3-Pane Interactive Sample Preview */}
      <div className="grid divide-y divide-[var(--border)] md:grid-cols-12 md:divide-x md:divide-y-0">
        {/* Left Sample Prompt Switcher */}
        <div className="space-y-2 bg-[var(--surface)]/70 p-4 md:col-span-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
            Sample Queries
          </div>
          <div className="space-y-1.5" role="tablist" aria-label="Sample preview queries">
            {SAMPLE_SCENARIOS.map((item) => {
              const isSelected = item.id === active.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveId(item.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                    isSelected
                      ? "border-sky-500/40 bg-sky-500/10 font-medium text-[var(--foreground)] dark:border-sky-400/35 dark:bg-sky-400/10"
                      : "border-transparent text-[var(--muted-foreground)] hover:border-[var(--border)] hover:bg-[var(--surface-elevated)] hover:text-[var(--foreground)]"
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] opacity-75">
                    p.{item.pageNumber}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center Grounded Answer Preview */}
        <div className="space-y-3 p-5 md:col-span-5">
          <div className="flex justify-end">
            <span className="rounded-xl bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-950 dark:bg-indigo-400/15 dark:text-indigo-100">
              {active.question}
            </span>
          </div>
          <div className="space-y-2 text-xs leading-relaxed">
            <div className="flex items-center justify-between font-mono text-[11px] text-[var(--muted-foreground)]">
              <span className="font-sans font-medium text-[var(--foreground)]">DocuMind</span>
              <span>sample excerpt</span>
            </div>
            <p className="text-[var(--muted-foreground)]">
              {active.answerPrefix}
              <strong className="font-semibold text-[var(--foreground)]">
                {active.answerHighlight}
              </strong>
              {active.answerSuffix}{" "}
              <button
                type="button"
                onClick={handleInspectCitation}
                title={`Highlight passage on page ${active.pageNumber}`}
                className="inline-flex cursor-pointer items-center rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/35 dark:bg-sky-400/15 dark:text-sky-300"
              >
                p.{active.pageNumber}
              </button>
            </p>
          </div>
        </div>

        {/* Right Highlighted PDF Excerpt Preview */}
        <div className="space-y-2.5 bg-[var(--surface)]/50 p-4 md:col-span-4">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--foreground)]">Source Excerpt</span>
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
              Page {active.pageNumber}
            </span>
          </div>
          <div
            className={cn(
              "rounded-lg border bg-white p-3 text-[11px] leading-relaxed text-slate-600 transition-all dark:bg-[#090d16] dark:text-slate-400",
              pulsePdf
                ? "border-sky-500 ring-2 ring-sky-500/25 dark:border-sky-400"
                : "border-[var(--border)]"
            )}
          >
            <p className="font-mono text-[10px] font-medium text-slate-900 dark:text-slate-200">
              {active.sectionHeading}
            </p>
            <p className="mt-1.5">
              {active.excerptBefore}
              <mark className="rounded-xs bg-amber-300/70 px-0.5 text-slate-950 dark:bg-amber-400/35 dark:text-amber-100">
                {active.excerptMarked}
              </mark>
              {active.excerptAfter}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
