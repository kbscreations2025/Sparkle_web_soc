"use client";

import { useId, useState, type ComponentProps, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SpellCheckedTextarea } from "./SpellCheckedTextarea";
import { skillName, skillRows, type ChatSkill } from "@/lib/chatSkills";
import { ideaRows, type IdeaRow, type Ideas } from "@/lib/ideas";
import { cn } from "@/lib/utils";

/** Every name that gives the same thing, "Top view, top side view, …". It breaks after a comma, never inside a name. */
const namesOf = ({ label, also }: IdeaRow) =>
  also?.length ? [label, ...also].map((name) => name.replace(/ /g, "\u00a0")).join(", ") : label;

/**
 * A text box with a list over it of what can be typed: ideas in plain words
 * or, once the text starts with "/", the chat's skills in their place.
 *
 * The list hangs above the nearest `group/composer relative` box, and shows
 * while the cursor is in it.
 */
export function SuggestingTextarea({
  value,
  onChange,
  onKeyDown,
  disabled,
  skills = [],
  hasPicture = false,
  ideas,
  ...box
}: Omit<ComponentProps<typeof SpellCheckedTextarea>, "command" | "openList" | "waiting" | "onCorrecting"> & {
  /** Tools that can be run from here by typing "/". */
  skills?: readonly ChatSkill[];
  /** A picture is attached for a skill to use. */
  hasPicture?: boolean;
  /** What to offer in plain words. Omit for a box with nothing to suggest. */
  ideas?: Ideas;
}) {
  /** The line the arrow keys are on, or -1. Ideas start on none, so Enter still sends what was typed. */
  const [highlighted, setHighlighted] = useState(-1);
  /** Esc closes the list until something is typed, and so does picking an idea. */
  const [closed, setClosed] = useState(false);
  /** The group of ideas being looked through. */
  const [open, setOpen] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const listId = useId();

  const naming = skills.length > 0 && value.trimStart().startsWith("/");
  const offer: ReturnType<typeof ideaRows> = naming ? { rows: skillRows(value, skills, hasPicture) } : ideaRows(value, ideas, open);
  // One list at a time. What is being typed comes first, then a spelling to correct, then everything else.
  const comesFirst = naming || Boolean(offer.finishes);
  const rows = disabled || closed || (correcting && !comesFirst) ? [] : offer.rows;
  // Names that share a line have to wrap, so their column gets a set width. Any other list is as wide as its longest name.
  const sharing = rows.some((row) => row.also?.length);
  // Clamped: the text can also change from outside, when a failed turn is put back in the box.
  const at = Math.min(naming ? Math.max(highlighted, 0) : highlighted, rows.length - 1);

  /** The keys the open list answers to. True when it took this one. */
  function listTookKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!rows.length || event.shiftKey) return false;
    const row: IdeaRow | undefined = rows[at];
    // Enter on a skill typed in full is meant to send it, unless it has options to pick from first.
    const typedInFull = naming && !row?.more && row?.text.trim() === value.trim().toLowerCase();
    // Until the arrows are in the list they still move the cursor through the text.
    const atEnd = event.currentTarget.selectionStart === value.length;
    if (event.key === "ArrowDown" && (row || atEnd)) highlight((at + 1) % rows.length);
    else if (event.key === "ArrowUp" && (row || !value)) highlight((Math.max(at, 0) + rows.length - 1) % rows.length);
    else if (event.key === "Escape") setClosed(true);
    else if (row && (event.key === "Tab" || (event.key === "Enter" && !typedInFull))) pick(row);
    else return false;
    event.preventDefault();
    return true;
  }

  /** Moves to a line, scrolling the list where it is longer than its box. */
  function highlight(index: number) {
    setHighlighted(index);
    document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: "nearest" });
  }

  /** The list as it opens: every group, nothing highlighted. */
  function startOver() {
    setHighlighted(-1);
    setClosed(false);
    setOpen(null);
  }

  function type(next: string) {
    startOver();
    onChange(next);
  }

  function pick(row: IdeaRow) {
    if (row.opens !== undefined) {
      setHighlighted(-1);
      setOpen(row.opens);
      return;
    }
    type(row.text);
    // A description goes on to its next suggestions. Anywhere else the text is ready to send.
    if (!naming && !ideas?.next) setClosed(true);
  }

  return (
    <div className="contents" onFocus={startOver}>
      {rows.length > 0 && (
        <ul
          // A group opens at its first line, wherever the list was scrolled to.
          key={open}
          id={listId}
          role="listbox"
          aria-label={naming ? "Skills" : "Ideas"}
          // Focus stays in the box, so typing goes on narrowing the list.
          onMouseDown={(event) => event.preventDefault()}
          // Shown only with the cursor in the box, so a failed "/clean" put back there doesn't open it.
          // Shorter on phones, where the keyboard would otherwise leave its first lines out of view.
          className={cn(
            "absolute inset-x-0 bottom-full z-30 mb-1.5 hidden max-h-[min(17rem,40dvh)] max-md:max-h-[min(13rem,40dvh)] slim-scrollbar overflow-y-auto overscroll-contain rounded-lg border border-white/10 bg-surface-raised/70 py-1 shadow-lg backdrop-blur-xl group-has-[textarea:focus]/composer:grid",
            sharing ? "grid-cols-[3fr_2fr_auto]" : "grid-cols-[auto_1fr_auto]"
          )}
        >
          {offer.title && (
            <li role="presentation" className="col-span-full px-2.5 pb-1 pt-1.5 text-[10px] text-muted">
              {offer.title}
            </li>
          )}
          {rows.map((row, index) => (
            <li
              key={row.label}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === at}
              onClick={() => pick(row)}
              // Not on enter: a line scrolled under a resting mouse would take the highlight back from the keys.
              onMouseMove={() => setHighlighted(index)}
              className={cn(
                "col-span-full grid cursor-pointer grid-cols-subgrid items-baseline gap-x-2 px-2.5 py-1.5 transition-colors touch:py-2",
                index === at && (naming ? "bg-skill/[0.08]" : "bg-gold/[0.10]")
              )}
            >
              <span className={cn("text-[11px] font-medium", sharing ? "leading-snug" : "whitespace-nowrap", naming ? "text-skill" : "text-cream")}>
                {row.opens === null && <ChevronLeft size={12} className="-ml-1 mr-0.5 inline align-[-2px] text-faint" />}
                {namesOf(row)}
              </span>
              <span className="text-[10px] leading-snug text-muted">{row.hint}</span>
              {row.more && <ChevronRight size={12} className="self-center text-faint" />}
            </li>
          ))}
        </ul>
      )}

      <SpellCheckedTextarea
        {...box}
        value={value}
        onChange={type}
        disabled={disabled}
        command={skillName(value, skills)}
        openList={
          rows.length
            ? { "aria-autocomplete": "list", "aria-controls": listId, "aria-activedescendant": at < 0 ? undefined : `${listId}-${at}` }
            : undefined
        }
        waiting={rows.length > 0 && comesFirst}
        onCorrecting={setCorrecting}
        onKeyDown={(event) => {
          if (!listTookKey(event)) onKeyDown?.(event);
        }}
      />
    </div>
  );
}
