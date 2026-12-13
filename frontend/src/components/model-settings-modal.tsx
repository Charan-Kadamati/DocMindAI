"use client";

import React, { useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";
import { verifyLlmConnection } from "@/lib/api";
import type { LLMConfig, LLMProvider } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/primitives";

export const PROVIDER_CATALOG: Record<
  LLMProvider,
  {
    label: string;
    shortLabel: string;
    defaultModel: string;
    presets: string[];
    placeholderKey: string;
    defaultBaseUrl?: string;
    helper: string;
  }
> = {
  gemini: {
    label: "Google Gemini",
    shortLabel: "Gemini",
    defaultModel: "gemini-3.5-flash-lite",
    presets: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-pro-preview"],
    placeholderKey: "Leave blank to use server .env key, or paste your Gemini key",
    helper: "Uses official google-genai SDK. Leave blank to use the backend's .env key.",
  },
  openai: {
    label: "OpenAI (ChatGPT)",
    shortLabel: "OpenAI",
    defaultModel: "gpt-4o-mini",
    presets: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
    placeholderKey: "sk-...",
    helper: "Uses OpenAI Chat Completions API. Key stays in browser session memory only.",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    shortLabel: "Claude",
    defaultModel: "claude-sonnet-4-20250514",
    presets: ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
    placeholderKey: "sk-ant-...",
    helper: "Uses Anthropic Messages API. Key stays in browser session memory only.",
  },
  openai_compatible: {
    label: "Custom / OpenRouter / Groq",
    shortLabel: "Custom",
    defaultModel: "llama-3.3-70b-versatile",
    presets: ["llama-3.3-70b-versatile", "deepseek/deepseek-chat", "qwen2.5:7b"],
    placeholderKey: "Bearer API key (optional for local Ollama)",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    helper: "Works with Groq, OpenRouter, Together, or local Ollama (/v1 endpoint).",
  },
};

interface ModelSettingsModalProps {
  open: boolean;
  config: LLMConfig;
  defaultServerModel: string;
  onSave: (next: LLMConfig) => void;
  onClose: () => void;
}

export function ModelSettingsModal({
  open,
  config,
  defaultServerModel,
  onSave,
  onClose,
}: ModelSettingsModalProps) {
  const [draft, setDraft] = useState<LLMConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const meta = PROVIDER_CATALOG[draft.provider];

  const handleSelectProvider = (provider: LLMProvider) => {
    const info = PROVIDER_CATALOG[provider];
    setVerifyMsg(null);
    setDraft((prev) => ({
      provider,
      model: provider === "gemini" ? defaultServerModel || info.defaultModel : info.defaultModel,
      customApiKey: prev.provider === provider ? prev.customApiKey : "",
      baseUrl: provider === "openai_compatible" ? prev.baseUrl || info.defaultBaseUrl : undefined,
    }));
  };

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyMsg(null);
    try {
      const res = await verifyLlmConnection(draft);
      setVerifyMsg({ ok: true, text: res.message });
    } catch (err) {
      setVerifyMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Verification failed.",
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleResetDefault = () => {
    const resetConfig: LLMConfig = {
      provider: "gemini",
      model: defaultServerModel || "gemini-3.5-flash-lite",
      customApiKey: "",
    };
    setDraft(resetConfig);
    setVerifyMsg(null);
    onSave(resetConfig);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-settings-title"
    >
      <div className="animate-fade-in w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="model-settings-title" className="text-sm font-semibold text-[var(--foreground)]">
                Model &amp; API Key
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Use the server&apos;s Gemini key or bring your own key for ChatGPT, Claude, or custom endpoints
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close modal">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4 text-xs">
          {/* Provider Selector */}
          <div>
            <label className="mb-1.5 block font-medium text-[var(--foreground)]">Provider</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(PROVIDER_CATALOG) as LLMProvider[]).map((key) => {
                const item = PROVIDER_CATALOG[key];
                const active = draft.provider === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectProvider(key)}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-center text-xs font-medium cursor-pointer",
                      active
                        ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                    )}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Model ID + Quick Presets */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="llm-model-input" className="font-medium text-[var(--foreground)]">
                Model ID
              </label>
              <span className="text-[11px] text-[var(--muted-foreground)]">{meta.label}</span>
            </div>
            <input
              id="llm-model-input"
              type="text"
              value={draft.model}
              onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
              placeholder={meta.defaultModel}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-xs text-[var(--foreground)] focus:border-zinc-500 focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {meta.presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, model: preset }))}
                  className={cn(
                    "rounded border px-2 py-0.5 font-mono text-[10px] cursor-pointer",
                    draft.model === preset
                      ? "border-zinc-400 bg-[var(--surface-muted)] text-[var(--foreground)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Base URL (only for openai_compatible) */}
          {draft.provider === "openai_compatible" && (
            <div>
              <label htmlFor="llm-base-url" className="mb-1.5 block font-medium text-[var(--foreground)]">
                Base URL (OpenAI-compatible)
              </label>
              <input
                id="llm-base-url"
                type="url"
                value={draft.baseUrl || ""}
                onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder="https://api.groq.com/openai/v1"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-xs text-[var(--foreground)] focus:border-zinc-500 focus:outline-none"
              />
            </div>
          )}

          {/* API Key Input */}
          <div>
            <label htmlFor="llm-api-key" className="mb-1.5 block font-medium text-[var(--foreground)]">
              Custom API Key {draft.provider === "gemini" ? "(optional)" : ""}
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 focus-within:border-zinc-500">
              <input
                id="llm-api-key"
                type={showKey ? "text" : "password"}
                value={draft.customApiKey}
                onChange={(e) => setDraft((prev) => ({ ...prev, customApiKey: e.target.value }))}
                placeholder={meta.placeholderKey}
                autoComplete="off"
                className="w-full bg-transparent py-0.5 font-mono text-xs text-[var(--foreground)] placeholder:font-sans placeholder:text-[var(--muted-foreground)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              {meta.helper}
            </p>
          </div>

          {verifyMsg && (
            <div
              role="status"
              className={cn(
                "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
                verifyMsg.ok
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
              )}
            >
              {verifyMsg.ok && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
              <span>{verifyMsg.text}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-5 py-3.5">
          <Button variant="ghost" size="sm" onClick={handleResetDefault}>
            Reset to Server Gemini
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleVerify()}
              disabled={verifying}
            >
              {verifying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Test Connection
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onSave({
                  ...draft,
                  model: draft.model.trim() || meta.defaultModel,
                });
                onClose();
              }}
            >
              Save &amp; Apply
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
