"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, Moon, PanelRight, Sun } from "lucide-react";
import { useTheme } from "./theme-provider";
import { PROVIDER_CATALOG } from "./model-settings-modal";
import { Button } from "./ui/primitives";
import { cn } from "@/lib/utils";
import type { HealthResponse, LLMConfig } from "@/lib/types";

interface HeaderNavProps {
  health?: HealthResponse | null;
  llmConfig?: LLMConfig;
  onOpenModelModal?: () => void;
  onToggleLeftSidebar?: () => void;
  onToggleRightPanel?: () => void;
  rightPanelOpen?: boolean;
  citationCount?: number;
}

export function HeaderNav({
  health,
  llmConfig,
  onOpenModelModal,
  onToggleLeftSidebar,
  onToggleRightPanel,
  rightPanelOpen,
  citationCount = 0,
}: HeaderNavProps) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();

  const activeProvider = llmConfig?.provider || "gemini";
  const activeModel =
    llmConfig?.model || health?.llm_model || PROVIDER_CATALOG[activeProvider].defaultModel;
  const hasKey =
    activeProvider === "gemini"
      ? Boolean(llmConfig?.customApiKey.trim() || health?.gemini_configured)
      : activeProvider === "openai_compatible"
        ? Boolean(llmConfig?.baseUrl?.trim())
        : Boolean(llmConfig?.customApiKey.trim());
  const isCustomKey = Boolean(llmConfig?.customApiKey.trim());

  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--background)]/95 px-3 backdrop-blur sm:px-4">
      <div className="flex items-center gap-3">
        {onToggleLeftSidebar && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleLeftSidebar}
            aria-label="Toggle documents sidebar"
            className="lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </Button>
        )}

        <Link href="/" className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-900 text-[11px] font-bold tracking-tighter text-white dark:bg-zinc-100 dark:text-zinc-950">
            DM
          </div>
          <span className="text-sm font-semibold tracking-tight text-[var(--foreground)]">
            DocuMind
          </span>
        </Link>

        <span className="hidden h-4 w-px bg-[var(--border)] sm:block" aria-hidden="true" />

        <nav aria-label="Primary" className="flex items-center gap-0.5 sm:gap-1">
          <Link
            href="/"
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium sm:px-2.5",
              pathname === "/"
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            Home
          </Link>
          <Link
            href="/workspace"
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium sm:px-2.5",
              pathname === "/workspace"
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            Workspace
          </Link>
          <Link
            href="/how-it-works"
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium sm:px-2.5",
              pathname === "/how-it-works"
                ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            )}
          >
            How It Works
          </Link>
        </nav>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        {onOpenModelModal ? (
          <button
            type="button"
            onClick={onOpenModelModal}
            aria-label="Configure AI model and API key"
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--foreground)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <span
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                hasKey ? "bg-emerald-500" : "bg-amber-500"
              )}
            />
            <span className="hidden text-[var(--muted-foreground)] sm:inline">
              {PROVIDER_CATALOG[activeProvider].shortLabel}
            </span>
            <span className="hidden text-[var(--border)] sm:inline">/</span>
            <span className="max-w-[130px] truncate sm:max-w-[180px]">{activeModel}</span>
            {isCustomKey && (
              <span className="rounded bg-[var(--surface-muted)] px-1 py-0.5 text-[9px] font-sans font-medium text-[var(--muted-foreground)]">
                BYOK
              </span>
            )}
            <ChevronDown className="h-3 w-3 text-[var(--muted-foreground)]" />
          </button>
        ) : (
          health && (
            <div className="hidden items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--muted-foreground)] md:flex">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  health.gemini_configured ? "bg-emerald-500" : "bg-amber-500"
                )}
              />
              <span>{health.gemini_configured ? health.llm_model : "API key missing"}</span>
            </div>
          )
        )}

        {onToggleRightPanel && (
          <Button
            variant={rightPanelOpen ? "secondary" : "ghost"}
            size="sm"
            onClick={onToggleRightPanel}
            aria-label="Toggle retrieved sources panel"
          >
            <PanelRight className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sources</span>
            {citationCount > 0 && (
              <span className="ml-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                ({citationCount})
              </span>
            )}
          </Button>
        )}

        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {pathname !== "/workspace" && (
          <Link
            href="/workspace"
            className="hidden rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-xs font-medium text-[var(--background)] hover:opacity-90 sm:inline-flex"
          >
            Open Workspace
          </Link>
        )}
      </div>
    </header>
  );
}
