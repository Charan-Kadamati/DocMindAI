import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-md text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-indigo-600 text-white hover:bg-indigo-500 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400",
        secondary:
          "bg-[var(--surface-muted)] text-[var(--foreground)] hover:bg-zinc-200/80 dark:hover:bg-zinc-800 border border-[var(--border)]",
        outline:
          "border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--foreground)] hover:bg-[var(--surface-muted)]",
        ghost:
          "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]",
        danger:
          "text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20",
      },
      size: {
        sm: "h-7 px-2.5 text-xs",
        md: "h-8 px-3 text-[13px]",
        lg: "h-9 px-4 text-sm",
        icon: "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export function Badge({
  children,
  variant = "neutral",
  className,
}: {
  children: React.ReactNode;
  variant?: "neutral" | "blue" | "green" | "amber" | "red";
  className?: string;
}) {
  const styles: Record<string, string> = {
    neutral: "bg-[var(--surface-muted)] text-[var(--muted-foreground)] border-[var(--border)]",
    blue: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
    green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    amber: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    red: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}
