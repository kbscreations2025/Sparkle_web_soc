"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A labelled row of single-choice chips — Sketch Style, Visual Style, and the
 * option groups inside the Jewelry Builder.
 *
 * Every generation tool had its own copy of this markup, which is how the
 * chips drifted into three slightly different paddings and two different
 * selected-states. One component means a chip looks the same wherever it is.
 */
export function OptionChips<TId extends string>({
  label,
  options,
  value,
  onChange,
  size = "md",
}: {
  label?: ReactNode;
  options: readonly { id: TId; label: string; icon?: ReactNode }[];
  value: TId | "";
  /** Called with the id picked. Chips are single-choice; re-picking is the caller's to interpret. */
  onChange: (id: TId) => void;
  /** "sm" for the dense lists inside the builder, "md" for a form section. */
  size?: "sm" | "md";
}) {
  return (
    <div className="space-y-2">
      {label && <p className="text-xs font-semibold uppercase tracking-wider text-cream">{label}</p>}
      <div className={cn("flex flex-wrap", size === "sm" ? "gap-1.5" : "gap-2")}>
        {options.map((option) => (
          <Chip
            key={option.id}
            label={option.label}
            leading={option.icon}
            active={option.id === value}
            size={size}
            onClick={() => onChange(option.id)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * One chip. Exported so the builder can render its raw string options without
 * first mapping them into `{ id, label }` pairs it has no other use for.
 *
 * `min-h-8` on the larger size is not decoration: a chip is a touch target,
 * and the text-only height of these lands under the 32px where taps start
 * being missed on a phone.
 */
export function Chip({
  label,
  active,
  onClick,
  size = "md",
  leading,
  trailing,
  title,
  ariaLabel,
  className,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  size?: "sm" | "md";
  /** An icon before the label — the builder's "Trending" choice. */
  leading?: ReactNode;
  /** A mark after the label — the builder's flame on an option in fashion now. */
  trailing?: ReactNode;
  /** A hover note. The chip is still announced by `label`, not by this. */
  title?: string;
  /** What a screen reader says instead of `label`, when the icons add meaning ("Bezel, trending now"). */
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel ?? (title ? label : undefined)}
      title={title}
      className={cn(
        "rounded-lg border font-medium transition-colors",
        size === "sm" ? "px-2 py-1 text-[10px]" : "min-h-8 px-3 py-1.5 text-xs",
        (leading || trailing) && "inline-flex items-center gap-1",
        active
          ? "border-gold/30 bg-gold/10 text-gold"
          : "border-white/[0.07] bg-white/[0.03] text-muted hover:border-white/[0.14] hover:text-cream",
        className
      )}
    >
      {leading}
      {label}
      {trailing}
    </button>
  );
}
