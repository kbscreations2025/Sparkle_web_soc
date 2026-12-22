"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { Bold, Heading, Italic, Link2, List, ListOrdered, RemoveFormatting, Strikethrough, Underline } from "lucide-react";
import { RICH_TEXT_CLASS, TEXT_COLORS, cleanHtml, textToHtml, toLink } from "@/lib/richText";
import { cn } from "@/lib/utils";

const STATES = ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"] as const;

function ToolButton({ label, active, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      // Keeps the text selected while the button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn("flex h-7 w-7 items-center justify-center rounded-md transition-colors", active ? "bg-gold/15 text-gold" : "text-muted hover:bg-white/[0.07] hover:text-cream")}
    >
      {children}
    </button>
  );
}

/**
 * A message box with formatting, like an email's. `value` is the HTML of lib/richText.ts.
 * shortcut: runs on document.execCommand, deprecated but in every browser; move to an editor library if it needs tables or inline pictures.
 */
export function RichTextEditor({ value, onChange, label, placeholder, className }: { value: string; onChange: (html: string) => void; label: string; placeholder: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  /** What this box last reported, to tell a new value from outside (a template) from its own. */
  const reported = useRef("");
  /** The selection to link, kept while the address is typed. */
  const linking = useRef<Range | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [badLink, setBadLink] = useState(false);

  useEffect(() => {
    if (!box.current || value === reported.current) return;
    reported.current = value;
    box.current.innerHTML = cleanHtml(value);
  }, [value]);

  /** Lights up the buttons that apply where the cursor is. */
  const readState = useCallback(() => {
    if (!box.current?.contains(document.getSelection()?.anchorNode ?? null)) return;
    setActive([...STATES.filter((name) => document.queryCommandState(name)), ...(document.queryCommandValue("formatBlock") === "h3" ? ["heading"] : [])]);
  }, []);

  useEffect(() => {
    document.addEventListener("selectionchange", readState);
    return () => document.removeEventListener("selectionchange", readState);
  }, [readState]);

  function report() {
    if (!box.current) return;
    // What the browser leaves behind once everything is deleted; cleared so the placeholder shows.
    if (/^(<div>)?<br>(<\/div>)?$/.test(box.current.innerHTML)) box.current.innerHTML = "";
    reported.current = cleanHtml(box.current.innerHTML);
    onChange(reported.current);
  }

  function run(command: string, argument?: string) {
    box.current?.focus();
    document.execCommand(command, false, argument);
    // Bold with nothing selected moves no selection, so nothing else would say it's on.
    readState();
    report();
  }

  function openLink() {
    const selection = document.getSelection();
    const inside = selection?.rangeCount && box.current?.contains(selection.anchorNode);
    linking.current = inside ? selection.getRangeAt(0).cloneRange() : null;
    setBadLink(false);
    setLink("");
  }

  function applyLink() {
    const href = toLink(link ?? "");
    if (!href) return setBadLink(true);
    box.current?.focus();
    if (linking.current) {
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(linking.current);
    }
    setLink(null);
    // Nothing selected: the address itself becomes the text.
    if (document.getSelection()?.isCollapsed) run("insertHTML", `<a href="${textToHtml(href).replace(/"/g, "&quot;")}">${textToHtml(link!.trim())}</a>&nbsp;`);
    else run("createLink", href);
  }

  function onPaste(event: ClipboardEvent) {
    const html = event.clipboardData.getData("text/html");
    const text = event.clipboardData.getData("text/plain");
    // A picture on its own is a screenshot, which the dialog takes.
    if (!html && !text) return;
    if (!text && event.clipboardData.files.length) return;
    event.preventDefault();
    run("insertHTML", html ? cleanHtml(html) : textToHtml(text.replace(/\r\n?/g, "\n")));
  }

  return (
    <div className={cn("flex flex-col rounded-lg border border-white/10 bg-surface-raised transition-colors focus-within:border-gold/50", className)}>
      <div role="toolbar" aria-label="Formatting" className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-white/10 px-1.5 py-1">
        <ToolButton label="Heading" active={active.includes("heading")} onClick={() => run("formatBlock", active.includes("heading") ? "div" : "h3")}><Heading size={14} /></ToolButton>
        <ToolButton label="Bold" active={active.includes("bold")} onClick={() => run("bold")}><Bold size={14} /></ToolButton>
        <ToolButton label="Italic" active={active.includes("italic")} onClick={() => run("italic")}><Italic size={14} /></ToolButton>
        <ToolButton label="Underline" active={active.includes("underline")} onClick={() => run("underline")}><Underline size={14} /></ToolButton>
        <ToolButton label="Strikethrough" active={active.includes("strikeThrough")} onClick={() => run("strikeThrough")}><Strikethrough size={14} /></ToolButton>
        <ToolButton label="Bulleted list" active={active.includes("insertUnorderedList")} onClick={() => run("insertUnorderedList")}><List size={14} /></ToolButton>
        <ToolButton label="Numbered list" active={active.includes("insertOrderedList")} onClick={() => run("insertOrderedList")}><ListOrdered size={14} /></ToolButton>
        <ToolButton label="Add a link" active={link !== null} onClick={() => (link === null ? openLink() : setLink(null))}><Link2 size={14} /></ToolButton>
        {/* The theme's own colour isn't one of the kept ones, so it is saved as no colour at all. */}
        <ToolButton label="Normal text colour" onClick={() => box.current && run("foreColor", getComputedStyle(box.current).color)}>
          <span className="h-3.5 w-3.5 rounded-full border border-black/15 bg-cream" />
        </ToolButton>
        {TEXT_COLORS.map((color) => (
          <ToolButton key={color.value} label={`${color.label} text`} onClick={() => run("foreColor", color.value)}>
            <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: color.value }} />
          </ToolButton>
        ))}
        <ToolButton label="Clear formatting" onClick={() => { run("removeFormat"); run("unlink"); if (active.includes("heading")) run("formatBlock", "div"); }}><RemoveFormatting size={14} /></ToolButton>
      </div>
      {link !== null && (
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-2.5 py-1.5">
          <input
            autoFocus
            value={link}
            onChange={(event) => { setLink(event.target.value); setBadLink(false); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); applyLink(); }
              if (event.key === "Escape") { event.stopPropagation(); setLink(null); }
            }}
            placeholder="Web or email address"
            aria-label="Link address"
            aria-invalid={badLink}
            className="min-w-0 flex-1 bg-transparent text-xs text-cream outline-none placeholder:text-faint"
          />
          {badLink && <span role="alert" className="text-[10px] text-error">That isn&apos;t an address</span>}
          <button type="button" onClick={applyLink} className="rounded-md px-2 py-1 text-[11px] font-semibold text-gold hover:bg-gold/15">Add link</button>
        </div>
      )}
      <div
        ref={box}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={report}
        onPaste={onPaste}
        onDrop={(event) => { if (event.dataTransfer.files.length) event.preventDefault(); }}
        className={cn(RICH_TEXT_CLASS, "min-h-0 flex-1 cursor-text overflow-y-auto px-3 py-2 outline-none empty:before:text-faint empty:before:content-[attr(data-placeholder)]")}
      />
    </div>
  );
}
