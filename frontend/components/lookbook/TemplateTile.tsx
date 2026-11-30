"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2, X, LayoutTemplate } from "lucide-react";
import { createLookbookTemplate, type LookbookTemplate } from "@/lib/api";
import { normalizeDesign } from "@/lib/lookbook/defaults";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { LookbookRenderer } from "./LookbookRenderer";

/** The width a page is laid out at before it is scaled down to a card: a phone. */
const PREVIEW_WIDTH = 390;
const PREVIEW_HEIGHT = 560;

/**
 * A template as a card: the page drawn small and still, from the top, with its
 * pictures shown as the quiet stand-ins the builder uses for an empty slot.
 */
export function TemplateTile({
  template,
  onUse,
  onDelete,
}: {
  template: LookbookTemplate;
  onUse: () => void;
  /** Present for an admin only. */
  onDelete?: () => void;
}) {
  const design = useMemo(() => normalizeDesign(template.design), [template.design]);
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const update = () => setScale(node.clientWidth / PREVIEW_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <li className="group relative overflow-hidden rounded-xl border border-white/[0.08] bg-surface-raised transition-colors hover:border-gold/30">
      <button type="button" onClick={onUse} className="block w-full text-left">
        <div ref={frame} className="relative w-full overflow-hidden bg-black/[0.04]" style={{ height: PREVIEW_HEIGHT * scale }}>
          <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, transform: `scale(${scale})` }}>
            <LookbookRenderer design={design} mode="thumbnail" screenHeight={PREVIEW_HEIGHT} />
          </div>
        </div>
        <div className="space-y-0.5 px-3.5 py-3">
          <p className="truncate text-[13px] font-semibold text-cream">{template.name}</p>
          <p className="truncate text-[11.5px] text-faint">{template.description || "Use this design"}</p>
        </div>
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={`Delete template ${template.name}`}
          onClick={onDelete}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/70 focus:opacity-100 group-hover:opacity-100 touch:opacity-100"
        >
          <Trash2 size={13} />
        </button>
      )}
    </li>
  );
}

/** An admin names the template; the server takes the pictures out. */
export function SaveAsTemplateDialog({
  lookbookId,
  defaultName,
  onClose,
  onSaved,
}: {
  lookbookId: string;
  defaultName: string;
  onClose: () => void;
  onSaved?: (template: LookbookTemplate) => void;
}) {
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  useEscapeKey(onClose, !busy);

  async function save() {
    setBusy(true);
    setError("");
    const result = await createLookbookTemplate({ lookbookId, name: name.trim(), description: description.trim() });
    setBusy(false);
    if (result.status === "success" && result.template) {
      onSaved?.(result.template);
      setDone(true);
      return;
    }
    setError(result.message || "Couldn't save the template. Try again.");
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Save as template"
        onClick={(event) => event.stopPropagation()}
        className="animate-drawer-up w-full overflow-hidden rounded-t-2xl border border-white/[0.08] bg-surface-raised shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div>
            <p className="text-[15px] font-semibold text-cream">Save as template</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-faint">
              Everyone in your organization can start a lookbook from this design. Photos, clips, your logo and contact details are left out; the words, layout, fonts and colours stay.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="text-faint hover:text-cream">
            <X size={16} />
          </button>
        </div>
        {done ? (
          <div className="space-y-3 p-5">
            <p className="text-[13px] text-cream">Saved. It now shows under Templates on the Live Lookbook page.</p>
            <button type="button" onClick={onClose} className="h-10 w-full rounded-lg bg-gold text-[13px] font-semibold text-black hover:opacity-90">
              Done
            </button>
          </div>
        ) : (
          <form
            className="space-y-3 p-5"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Template name"
              maxLength={120}
              aria-label="Template name"
              autoFocus
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-[14px] text-cream outline-none placeholder:text-faint focus:border-gold/50"
            />
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="A short line about it (optional)"
              maxLength={300}
              aria-label="Description"
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-[14px] text-cream outline-none placeholder:text-faint focus:border-gold/50"
            />
            {error && <p className="text-[12px] text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-gold text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <LayoutTemplate size={15} />}
              Save template
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
