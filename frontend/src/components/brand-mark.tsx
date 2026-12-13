import React from "react";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  className?: string;
}

/** Crisp layered-document vector mark unifying Hero and Workspace branding without template badges. */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] text-sky-600 shadow-2xs dark:text-sky-400",
        className
      )}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        className="h-3.5 w-3.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.5 3.5h6l3 3v10a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" />
        <path d="M11.5 3.5v3h3" />
        <path d="M7.5 10.5h5" />
        <path d="M7.5 13.5h3.5" />
      </svg>
    </span>
  );
}
