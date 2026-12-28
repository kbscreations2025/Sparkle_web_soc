"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Globe, Link2, Loader2, RotateCcw, Undo2, X } from "lucide-react";
import { WhatsAppIcon } from "../WhatsAppIcon";
import { checkLookbookSlug } from "@/lib/api";
import { whatsappShareHref } from "@/lib/lookbook/media";
import { isLookbookExpired, publicUrl, slugify } from "@/lib/lookbook/slug";
import type { LookbookMeta } from "@/lib/lookbook/types";
import type { EditorSummary } from "@/lib/lookbook/useLookbookEditor";
import { cn } from "@/lib/utils";
import { Field, HALVES, Hint, TextArea, TextInput } from "./controls";

type SharePanelProps = {
  lookbookId: string;
  summary: EditorSummary;
  title: string;
  meta: LookbookMeta;
  setMeta: (patch: Partial<LookbookMeta>) => void;
  shareImage: string | null;
  renameSlug: (slug: string) => Promise<{ ok: boolean; message?: string; suggestion?: string }>;
  setAccess: (access: { pin?: string | null; expiresAt?: string | null }) => Promise<{ ok: boolean; message?: string }>;
  publish: () => Promise<{ ok: boolean; message?: string }>;
  unpublish: () => Promise<{ ok: boolean; message?: string }>;
  busy: "publish" | "unpublish" | null;
};

type SlugCheck = { state: "idle" | "checking" | "free" | "taken" | "short" | "error"; slug: string; suggestion?: string };

/**
 * The link and everything about sharing it: its name, whether it's live,
 * copying it, sending it on WhatsApp, and how its preview reads in a chat.
 */
export function SharePanel({ lookbookId, summary, title, meta, setMeta, shareImage, renameSlug, setAccess, publish, unpublish, busy }: SharePanelProps) {
  const [draft, setDraft] = useState(summary.slug ?? "");
  const [check, setCheck] = useState<SlugCheck>({ state: "idle", slug: summary.slug ?? "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");

  // The server knows the origin only from the request; the browser knows it outright.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the browser after mount
    setOrigin(window.location.origin);
  }, []);

  // A name saved elsewhere (or taken back by an undo) shows here.
  const [savedSlug, setSavedSlug] = useState(summary.slug);
  if (summary.slug !== savedSlug) {
    setSavedSlug(summary.slug);
    setDraft(summary.slug ?? "");
  }

  const wanted = slugify(draft);
  const changed = wanted !== (summary.slug ?? "");

  // Asks the server whether the name is free, a moment after typing stops.
  useEffect(() => {
    if (!changed) return;
    if (wanted.length < 3) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a local verdict, no request needed
      setCheck({ state: "short", slug: wanted });
      return;
    }
    const controller = new AbortController();
    setCheck({ state: "checking", slug: wanted });
    const timer = window.setTimeout(async () => {
      const result = await checkLookbookSlug(wanted, lookbookId, controller.signal);
      if (controller.signal.aborted) return;
      if (result.status !== "success") setCheck({ state: "error", slug: wanted });
      else if (result.free) setCheck({ state: "free", slug: result.slug });
      else setCheck({ state: result.reason === "too_short" ? "short" : "taken", slug: result.slug, suggestion: result.suggestion });
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [wanted, changed, lookbookId]);

  async function saveName(name = wanted) {
    setSaving(true);
    setError("");
    const result = await renameSlug(name);
    setSaving(false);
    if (!result.ok) {
      setError(result.message || "Couldn't change the link.");
      if (result.suggestion) setCheck({ state: "taken", slug: name, suggestion: result.suggestion });
    }
  }

  const live = summary.status === "published";
  const expired = live && isLookbookExpired(summary);
  const url = summary.slug ? publicUrl(summary.slug, origin) : "";
  const shareText = `${meta.title || title}\n${url}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Couldn't copy. Select the link and copy it by hand.");
    }
  }

  async function act(action: () => Promise<{ ok: boolean; message?: string }>) {
    setError("");
    const result = await action();
    if (!result.ok) setError(result.message || "Something went wrong.");
  }

  const statusNote = expired
    ? "The link's last day has passed, so it shows “page not available”. Pick a later day below to open it again."
    : live
    ? summary.hasUnpublishedChanges
      ? "Clients still see the last published version. Update the page to show your latest edits."
      : summary.hasPin
        ? "Anyone with the link and the PIN can open the page. No sign-in needed."
        : "Anyone with the link can open the page. No sign-in needed."
    : "Publish to make the link work. Until then it shows “page not available”.";

  return (
    <div className="space-y-3 p-3 sm:space-y-5 sm:p-4">
      {/* Two halves in the drawer, as on the Card and Page tabs: the page's status beside its link. */}
      <div className={HALVES}>
      {/* Status and the big buttons. On a phone the explanation moves into the ⓘ beside the status. */}
      <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5 sm:space-y-3 sm:p-3.5">
        <div className="flex items-center gap-2">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", live ? (expired || summary.hasUnpublishedChanges ? "bg-amber-400" : "bg-emerald-400") : "bg-white/25")} />
          <p className="text-[12px] font-semibold text-cream sm:text-[13px]">
            {expired ? "Expired · the link is closed" : live ? (summary.hasUnpublishedChanges ? "Live · changes not published yet" : "Live") : "Draft · only you can see it"}
          </p>
          <span className="sm:hidden">
            <Hint text={statusNote} />
          </span>
        </div>
        <p className="hidden text-[11.5px] leading-relaxed text-faint sm:block">{statusNote}</p>
        <div className="flex flex-wrap gap-2">
          {(!live || summary.hasUnpublishedChanges) && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => act(publish)}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-gold px-3 text-[12px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50 sm:h-9 sm:px-3.5 sm:text-[12.5px]"
            >
              {busy === "publish" ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
              {live ? "Update page" : "Publish"}
            </button>
          )}
          {live && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => act(unpublish)}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-muted transition-colors hover:text-cream disabled:opacity-50 sm:h-9"
            >
              {busy === "unpublish" ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />}
              Unpublish
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3">
      {/* The link's name */}
      <Field label="Link name" hint="Lower case, with hyphens for spaces. You can change it later; once published, the old link keeps working.">
        <div className="flex h-9 items-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.03] focus-within:border-gold/40">
          <span className="shrink-0 select-none pl-2.5 text-[12px] text-faint">/l/</span>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && changed && check.state === "free") void saveName();
            }}
            spellCheck={false}
            aria-label="Link name"
            className="h-full min-w-0 flex-1 bg-transparent px-1 text-[13px] text-cream outline-none"
          />
          {changed && (
            <button type="button" title="Undo" onClick={() => setDraft(summary.slug ?? "")} className="px-2 text-faint hover:text-cream">
              <RotateCcw size={12} />
            </button>
          )}
        </div>
        {changed && (
          <div className="mt-2 space-y-2">
            {wanted !== draft.trim() && wanted && <p className="text-[11px] text-faint">Will be: /l/{wanted}</p>}
            <SlugVerdict check={check} onUse={(suggestion) => setDraft(suggestion)} />
            <button
              type="button"
              disabled={check.state !== "free" || saving}
              onClick={() => void saveName()}
              className="flex h-8 items-center gap-1.5 rounded-md bg-gold/15 px-3 text-[12px] font-semibold text-gold transition-colors hover:bg-gold/25 disabled:opacity-40"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              Save link name
            </button>
          </div>
        )}
        {summary.previousSlugs.length > 0 && (
          <p className="mt-2 text-[11px] leading-snug text-faint">
            Still redirecting here: {summary.previousSlugs.slice(0, 4).map((slug) => `/l/${slug}`).join(", ")}
          </p>
        )}
      </Field>

      {/* Sharing */}
      {summary.slug && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-2">
            <Link2 size={13} className="shrink-0 text-faint" />
            <span className="min-w-0 flex-1 truncate text-[12px] text-cream">{url}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={copy}
              title={copied ? "Copied" : "Copy link"}
              aria-label={copied ? "Copied" : "Copy link"}
              className="flex h-9 items-center justify-center rounded-lg border border-white/[0.08] text-cream hover:border-gold/30"
            >
              {copied ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
            </button>
            <a
              href={whatsappShareHref(shareText)}
              target="_blank"
              rel="noopener noreferrer"
              title="Share on WhatsApp"
              aria-label="Share on WhatsApp"
              className="flex h-9 items-center justify-center rounded-lg bg-[#25D366] text-[#06230F] hover:opacity-90"
            >
              <WhatsAppIcon size={18} />
            </a>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              title="Open page"
              aria-label="Open page"
              className="flex h-9 items-center justify-center rounded-lg border border-white/[0.08] text-cream hover:border-gold/30"
            >
              <ExternalLink size={16} />
            </a>
          </div>
          {!live && <p className="text-[11px] text-amber-500/90">Not published yet: the link shows “page not available” until you publish.</p>}
        </div>
      )}
      </div>
      </div>

      <AccessSettings summary={summary} setAccess={setAccess} />

      {/* How it looks in a chat: the preview card beside the words it shows */}
      <div className="space-y-3 border-t border-white/[0.06] pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Link preview</p>
        <div className={HALVES}>
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#E7FFDB] text-[#111B21]">
          {shareImage && (
            // eslint-disable-next-line @next/next/no-img-element -- preview of the preview
            <img src={shareImage} alt="" className="aspect-[1.91] w-full object-contain" style={{ background: "#0d0d0d" }} />
          )}
          <div className="space-y-0.5 px-3 py-2">
            <p className="line-clamp-1 text-[13px] font-semibold">{meta.title || title}</p>
            {meta.description && <p className="line-clamp-2 text-[12px] text-[#54656F]">{meta.description}</p>}
            <p className="text-[11px] text-[#667781]">{origin.replace(/^https?:\/\//, "")}</p>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="Title in the preview" hint="Empty uses the lookbook's name.">
            <TextInput value={meta.title} onChange={(value) => setMeta({ title: value })} placeholder={title} />
          </Field>
          <Field label="Description">
            <TextArea value={meta.description} onChange={(value) => setMeta({ description: value })} placeholder="A line about the collection" rows={2} />
          </Field>
          <p className="text-[11px] leading-snug text-faint">The preview uses the page&apos;s first photo, shown whole. Publish again after changing these.</p>
        </div>
        </div>
      </div>

      {error && (
        <p className="flex items-start gap-1.5 text-[12px] text-red-400">
          <X size={13} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  );
}

/** The day a moment falls on here, as a date field wants it. */
const dayOf = (moment: Date) => new Date(moment.getTime() - moment.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** Who the link opens for: a PIN, and a last day. Both count at once, without publishing again. */
function AccessSettings({ summary, setAccess }: Pick<SharePanelProps, "summary" | "setAccess">) {
  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const lastDay = summary.expiresAt ? dayOf(new Date(summary.expiresAt)) : "";
  const today = dayOf(new Date());
  /** A date still being typed: "2027" passes through the years 2, 20 and 202 on its way. */
  const [typing, setTyping] = useState<string | null>(null);

  async function save(access: Parameters<SharePanelProps["setAccess"]>[0], done: string) {
    setSaving(true);
    const result = await setAccess(access);
    setSaving(false);
    if (result.ok) setPin("");
    setNote({ ok: result.ok, text: result.ok ? done : result.message || "Couldn't change that." });
  }

  const small = "h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors disabled:opacity-40";
  return (
    <div className="space-y-3 border-t border-white/[0.06] pt-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Who can open it</p>
      <div className={HALVES}>
        <Field label={summary.hasPin ? "PIN · on" : "PIN"} hint="4 to 8 digits that visitors type before the page opens. It can't be shown again later, so note it down; you can always set a new one.">
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (pin.length >= 4 && !saving) void save({ pin }, `PIN set to ${pin}. Send it along with the link.`);
            }}
          >
            <input
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric"
              autoComplete="off"
              aria-label="PIN"
              placeholder={summary.hasPin ? "New PIN" : "No PIN"}
              className="h-7 min-w-24 flex-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11.5px] text-cream outline-none placeholder:text-faint focus:border-gold/40"
            />
            <button type="submit" disabled={pin.length < 4 || saving} className={cn(small, "bg-gold/15 text-gold hover:bg-gold/25")}>
              {summary.hasPin ? "Change" : "Set"}
            </button>
            {summary.hasPin && (
              <button type="button" disabled={saving} onClick={() => void save({ pin: null }, "PIN removed. Anyone with the link can open the page.")} className={cn(small, "text-muted hover:text-cream")}>
                Remove
              </button>
            )}
          </form>
        </Field>
        <Field label="Last day" hint="The link works to the end of this day, then shows “page not available”.">
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={typing ?? lastDay}
              min={today}
              disabled={saving}
              aria-label="Last day"
              onBlur={() => setTyping(null)}
              onChange={(event) => {
                const day = event.target.value;
                setTyping(day);
                if (day >= today) void save({ expiresAt: new Date(`${day}T23:59:59.999`).toISOString() }, "Saved. The link closes after that day.").then(() => setTyping(null));
              }}
              className="h-7 min-w-0 flex-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11.5px] text-cream outline-none focus:border-gold/40"
            />
            {summary.expiresAt && (
              <button type="button" disabled={saving} onClick={() => void save({ expiresAt: null }, "Saved. The link stays open.")} className={cn(small, "text-muted hover:text-cream")}>
                Remove
              </button>
            )}
          </div>
        </Field>
      </div>
      {note && (
        <p role="status" className={cn("text-[11.5px]", note.ok ? "text-emerald-500" : "text-red-400")}>
          {note.text}
        </p>
      )}
    </div>
  );
}

function SlugVerdict({ check, onUse }: { check: SlugCheck; onUse: (slug: string) => void }) {
  switch (check.state) {
    case "checking":
      return (
        <p className="flex items-center gap-1.5 text-[11.5px] text-faint">
          <Loader2 size={12} className="animate-spin" /> Checking…
        </p>
      );
    case "free":
      return (
        <p className="flex items-center gap-1.5 text-[11.5px] text-emerald-500">
          <Check size={12} /> /l/{check.slug} is free
        </p>
      );
    case "taken":
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-red-400">
          <X size={12} /> Taken.
          {check.suggestion && (
            <button type="button" onClick={() => onUse(check.suggestion!)} className="rounded-full border border-gold/40 px-2 py-0.5 font-medium text-gold hover:bg-gold/10">
              Use {check.suggestion}
            </button>
          )}
        </div>
      );
    case "short":
      return <p className="text-[11.5px] text-faint">Use at least 3 letters or numbers.</p>;
    case "error":
      return <p className="text-[11.5px] text-red-400">Couldn&apos;t check that name. Try again.</p>;
    default:
      return null;
  }
}
