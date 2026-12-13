"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckSquare,
  FileSearch,
  FileText,
  Highlighter,
  Layers,
  Sparkles,
  Zap,
} from "lucide-react";
import { HeaderNav } from "@/components/header-nav";
import { fetchHealth } from "@/lib/api";
import type { HealthResponse } from "@/lib/types";

const HIGHLIGHTS = [
  {
    icon: Layers,
    accent: "text-indigo-600 bg-indigo-500/10 border-indigo-500/20 dark:text-indigo-300 dark:bg-indigo-400/10 dark:border-indigo-400/20",
    title: "Hybrid FAISS + BM25",
    detail: "Dense semantic vectors paired with exact lexical search.",
  },
  {
    icon: Highlighter,
    accent: "text-sky-600 bg-sky-500/10 border-sky-500/20 dark:text-sky-300 dark:bg-sky-400/10 dark:border-sky-400/20",
    title: "Exact Page Highlights",
    detail: "Click any inline citation to inspect highlighted PDF pages.",
  },
  {
    icon: Zap,
    accent: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20 dark:text-emerald-300 dark:bg-emerald-400/10 dark:border-emerald-400/20",
    title: "Live Streaming & BYOK",
    detail: "Real-time Gemini answers, or bring ChatGPT & Claude keys.",
  },
];

export default function LandingPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    void fetchHealth().then(setHealth).catch(() => null);
  }, []);

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      {/* Soft atmospheric backdrop glow — balanced in light and dark modes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(14,165,233,0.16),rgba(99,102,241,0.08)_45%,transparent_75%)] dark:bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(56,189,248,0.18),rgba(99,102,241,0.10)_45%,transparent_75%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-500/10 via-sky-500/10 to-emerald-500/10 blur-3xl dark:from-indigo-500/15 dark:via-sky-400/15 dark:to-emerald-400/15"
      />

      <HeaderNav health={health} />

      <main className="relative">
        {/* Centered Simple Hero */}
        <section className="mx-auto max-w-5xl px-4 pt-14 pb-12 sm:px-6 sm:pt-20 sm:pb-16">
          <div className="animate-fade-in mx-auto max-w-2xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/25 bg-sky-500/10 px-3.5 py-1 font-mono text-[11px] font-medium text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]" />
              <span>Hybrid RAG &middot; FAISS + BM25 &middot; Grounded PDF Q&amp;A</span>
            </div>

            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-5xl sm:leading-[1.12]">
              Ask your PDFs anything.{" "}
              <span className="bg-gradient-to-r from-indigo-600 via-sky-600 to-emerald-600 bg-clip-text text-transparent dark:from-sky-300 dark:via-cyan-200 dark:to-emerald-300">
                Verify every claim on the exact page.
              </span>
            </h1>

            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-400">
              Upload technical PDFs, stream citation-backed answers in real time, and inspect
              highlighted source pages side-by-side.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/workspace"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-sky-600 px-6 text-sm font-medium text-white shadow-md shadow-sky-600/20 transition-all hover:brightness-110 dark:from-sky-400 dark:to-emerald-400 dark:text-slate-950 dark:shadow-sky-500/20"
              >
                <span>Open Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/workspace?sample=1"
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-5 text-sm font-medium text-slate-800 backdrop-blur-sm transition-colors hover:border-sky-500/40 hover:bg-white dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-100 dark:hover:border-sky-400/40 dark:hover:bg-white/[0.08]"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Try with Sample PDF</span>
              </Link>

              <Link
                href="/how-it-works"
                className="inline-flex h-11 items-center px-3 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                How It Works
              </Link>
            </div>
          </div>

          {/* Clean 3-Pane Preview Card */}
          <div className="mx-auto mt-12 max-w-4xl overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 shadow-xl shadow-slate-900/5 backdrop-blur-sm dark:border-sky-400/15 dark:bg-[#0d1322]/90 dark:shadow-2xl dark:shadow-black/50">
            {/* Minimal Window Bar */}
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-100/70 px-4 py-2.5 text-[11px] text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
              <div className="flex items-center gap-2 font-mono">
                <span className="inline-block h-2 w-2 rounded-full bg-sky-500" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">DocuMind</span>
                <span>/</span>
                <span>workspace</span>
              </div>
              <Link
                href="/workspace?sample=1"
                className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
              >
                <span>Launch interactive session</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {/* 3-Pane Preview Strip */}
            <div className="grid divide-y divide-slate-200/80 dark:divide-white/10 md:grid-cols-12 md:divide-x md:divide-y-0">
              {/* Left Sidebar Preview */}
              <div className="space-y-3 bg-slate-50/70 p-4 dark:bg-white/[0.02] md:col-span-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span>Documents</span>
                  <span className="font-mono tabular-nums">1 &middot; 5p</span>
                </div>
                <div className="flex items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-2 text-xs dark:border-sky-400/20 dark:bg-sky-400/10">
                  <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                      NovaSphere_Handbook.pdf
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      5 chunks &middot; scoped
                    </div>
                  </div>
                </div>
              </div>

              {/* Center Grounded Answer Preview */}
              <div className="space-y-3 p-5 md:col-span-5">
                <div className="flex justify-end">
                  <span className="rounded-xl bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-950 dark:bg-indigo-400/15 dark:text-indigo-100">
                    What are the production SLAs?
                  </span>
                </div>
                <div className="space-y-2 text-xs leading-relaxed">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-sans font-medium text-slate-900 dark:text-slate-100">
                      DocuMind
                    </span>
                    <span>&middot;</span>
                    <span>{health?.llm_model || "gemini-3.5-flash-lite"}</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200">
                    NovaSphere targets <strong>99.95%</strong> monthly availability, P95 retrieval
                    under <strong>120 ms</strong>, and <strong>15 MB</strong> max PDF upload{" "}
                    <Link
                      href="/workspace?sample=1"
                      className="inline-flex items-center rounded border border-sky-500/30 bg-sky-500/10 px-1 font-mono text-[10px] font-medium text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300"
                    >
                      p.1
                    </Link>
                    .
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-sans text-emerald-700 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Grounded
                    </span>
                    <span className="inline-flex items-center gap-1 font-sans">
                      <FileSearch className="h-3 w-3" />5 sources
                    </span>
                    <span className="tabular-nums">12.6ms</span>
                  </div>
                </div>
              </div>

              {/* Right Docked Highlighted PDF Reader Preview */}
              <div className="space-y-2.5 bg-slate-50/50 p-4 dark:bg-white/[0.015] md:col-span-4">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    Split-View PDF
                  </span>
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
                    Highlight &middot; p.1
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-white p-3 text-[11px] leading-relaxed text-slate-600 dark:border-white/10 dark:bg-[#090d16] dark:text-slate-400">
                  <p className="font-mono text-[10px] font-medium text-slate-900 dark:text-slate-200">
                    2. Production Service Level Agreements
                  </p>
                  <p className="mt-1.5">
                    Monthly API Availability SLA:{" "}
                    <mark className="rounded-xs bg-amber-300/70 px-0.5 text-slate-950 dark:bg-amber-400/35 dark:text-amber-100">
                      99.95% uptime measured across regional health probes
                    </mark>
                    . Retrieval P95 under 120 ms.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Minimal 3-Column Feature Strip */}
          <div className="mx-auto mt-10 grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-3">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-white/70 p-4 backdrop-blur-sm dark:border-white/10 dark:bg-white/[0.025]"
                >
                  <div className={`mt-0.5 rounded-lg border p-2 ${item.accent}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
