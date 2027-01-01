"use client";

import type { ReactNode } from "react";
import { SuggestingTextarea } from "./SuggestingTextarea";
import type { Ideas } from "@/lib/ideas";

/**
 * The box a tool's prompt is written into: a heading, a spell-checked
 * textarea, and a footer holding whatever settings belong to the run.
 *
 * Six pages had their own copy of this markup, which is why one of them was
 * still a plain textarea with no spell check long after the others had one.
 * The footer is a slot rather than fixed controls because that is the only
 * part that genuinely differs — an image count here, a model select there,
 * nothing at all on the video page, whose settings live in a card of their
 * own.
 */
export function PromptCard({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
  aside,
  footerStart,
  footerEnd,
  onIssueCount,
  onPasteImage,
  topSlot,
  ideas,
}: {
  /** The heading above the box. A node, so a page can grey out "(optional)". */
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  /** Sits opposite the heading — e.g. Text to Image's spelling count. */
  aside?: ReactNode;
  /**
   * Sits inside the box, above the textarea — e.g. the Jewelry Builder's
   * picked-so-far chips, which describe what the textarea will be joined
   * with rather than something typed into it. Kept inside this box rather
   * than as its own section elsewhere on the page, since it's the box's
   * content, not a separate decision.
   */
  topSlot?: ReactNode;
  /**
   * The row under the textarea: `footerStart` sits left, `footerEnd` right.
   * Omit both for a box with no settings of its own.
   */
  footerStart?: ReactNode;
  footerEnd?: ReactNode;
  onIssueCount?: (count: number) => void;
  /**
   * Diverts a pasted image away from the text entirely, to wherever the
   * caller wants it instead — e.g. Lifestyle's jewellery slot, so pasting a
   * photo here doesn't silently drop an unrenderable image into the prompt
   * text. Left unset, a pasted image behaves as plain paste always has:
   * nothing captured, browser default.
   */
  onPasteImage?: (file: File) => void;
  /** What to offer in plain words, listed above the box while the cursor is in it — see lib/ideas.ts. */
  ideas?: Ideas;
}) {
  return (
    <div className="space-y-1">
      {/* Wraps on a narrow screen rather than squeezing a busy heading and its aside into one line. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-cream">{label}</p>
        {aside}
      </div>

      <div className="group/composer relative rounded-xl border border-white/[0.08] bg-surface-raised transition-colors focus-within:border-gold/30">
        {topSlot && <div className="border-b border-white/[0.06] px-3 py-2">{topSlot}</div>}

        <SuggestingTextarea
          value={value}
          onChange={onChange}
          rows={rows}
          placeholder={placeholder}
          onIssueCount={onIssueCount}
          onPasteImage={onPasteImage}
          ideas={ideas}
        />

        {(footerStart || footerEnd) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-white/[0.06] bg-surface-raised/60 px-3 py-2.5">
            {/* An empty span holds the left end, so a footer with only a
                model select still finds its right edge. */}
            {footerStart ?? <span />}
            {footerEnd}
          </div>
        )}
      </div>
    </div>
  );
}

/** Whole descriptions to start from, shown under a box that is still empty: a click fills it in. */
export function StarterIdeas({ ideas, onPick }: { ideas: readonly string[]; onPick: (idea: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {ideas.map((idea) => (
        <button
          key={idea}
          type="button"
          onClick={() => onPick(idea)}
          className="rounded-full border border-white/[0.10] px-2.5 py-1 text-[10.5px] text-faint transition-colors hover:border-gold/30 hover:text-cream"
        >
          {idea}
        </button>
      ))}
    </div>
  );
}
