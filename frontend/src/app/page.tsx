import React from "react";
import Link from "next/link";
import { ArrowRight, Highlighter, Layers, Sparkles, Zap } from "lucide-react";
import { HeaderNav } from "@/components/header-nav";
import { LandingPreview } from "@/components/landing-preview";

const HIGHLIGHTS = [
  {
    icon: Layers,
    accent:
      "text-indigo-600 bg-indigo-500/10 border-indigo-500/20 dark:text-indigo-300 dark:bg-indigo-400/10 dark:border-indigo-400/20",
    title: "Hybrid FAISS + BM25",
    detail: "Dense semantic vectors paired with exact lexical search via Reciprocal Rank Fusion.",
  },
  {
    icon: Highlighter,
    accent:
      "text-sky-600 bg-sky-500/10 border-sky-500/20 dark:text-sky-300 dark:bg-sky-400/10 dark:border-sky-400/20",
    title: "Exact Page Highlights",
    detail: "Click any inline citation to inspect highlighted passages on the rendered PDF page.",
  },
  {
    icon: Zap,
    accent:
      "text-emerald-600 bg-emerald-500/10 border-emerald-500/20 dark:text-emerald-300 dark:bg-emerald-400/10 dark:border-emerald-400/20",
    title: "Live Streaming & BYOK",
    detail: "Real-time Gemini answers, or bring ChatGPT, Claude, and OpenAI-compatible keys.",
  },
];

export default function LandingPage() {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-[var(--background)] text-[var(--foreground)]">
      {/* Subtle atmospheric backdrop glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(14,165,233,0.12),rgba(99,102,241,0.06)_45%,transparent_75%)] dark:bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(56,189,248,0.12),rgba(99,102,241,0.07)_45%,transparent_75%)]"
      />

      <HeaderNav />

      <main className="relative flex-1">
        <section className="mx-auto max-w-5xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 sm:pb-12">
          <div className="animate-fade-in mx-auto max-w-3xl text-center">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[44px] sm:leading-[1.12]">
              Ask your PDFs anything.{" "}
              <span className="block bg-gradient-to-r from-indigo-600 via-sky-600 to-emerald-600 bg-clip-text text-transparent dark:from-sky-300 dark:via-cyan-200 dark:to-emerald-300">
                Verify every claim on the exact page.
              </span>
            </h1>

            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[var(--muted-foreground)] sm:text-base">
              Upload technical PDFs, stream citation-backed answers in real time, and inspect
              highlighted source pages side-by-side.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/workspace"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white shadow-sm shadow-indigo-600/15 transition-colors hover:bg-indigo-500 dark:bg-sky-500 dark:text-slate-950 dark:shadow-sky-500/15 dark:hover:bg-sky-400"
              >
                <span>Open Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/workspace?sample=1"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-4 text-sm font-medium text-[var(--foreground)] transition-colors hover:border-sky-500/40 hover:bg-[var(--surface)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Try with Sample PDF</span>
              </Link>
            </div>
          </div>

          <LandingPreview />

          {/* Minimal 3-Column Feature Strip */}
          <div className="mx-auto mt-7 grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-3">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 p-4"
                >
                  <div className={`mt-0.5 rounded-lg border p-2 ${item.accent}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-xs font-semibold text-[var(--foreground)]">{item.title}</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border)] px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 text-xs text-[var(--muted-foreground)] sm:flex-row">
          <span>DocuMind AI &middot; FastAPI, PyMuPDF, all-MiniLM-L6-v2, FAISS &amp; BM25</span>
          <Link href="/how-it-works" className="hover:text-[var(--foreground)]">
            Pipeline Architecture &amp; Telemetry &rarr;
          </Link>
        </div>
      </footer>
    </div>
  );
}
