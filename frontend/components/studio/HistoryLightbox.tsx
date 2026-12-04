"use client";

import { useState, type CSSProperties } from "react";
import { Check, Download, Eye, Loader2, MessageCircle, Pencil, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import { DESIGN_NO_MAX, type HistoryItem, type HistoryOutput } from "@/lib/api";
import { downloadFilesAsZip, downloadImage, downloadName } from "@/lib/image";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { useImageZoom } from "@/lib/useImageZoom";
import { historyToolOf, toolBadgeStyle } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { AssetThumb } from "./AssetThumb";
import { BrandStoryResult } from "./BrandStoryResult";
import { looksLikeBrandStory } from "@/lib/brandStory";
import { kitHref } from "@/lib/marketingKits";

/**
 * One control in the header's action pill.
 *
 * 36px on a phone, 32px from `md` up — the opposite of how these usually
 * scale, and deliberate: a thumb needs the target and a cursor does not.
 * They were 28px everywhere, which is small to hit while holding a phone,
 * and five of them sat in a row.
 */
const LIGHTBOX_ACTION =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.10] md:h-7 md:w-7";

/**
 * The detail view for one History tile: every output image of that
 * generation as a thumbnail strip, plus the run's metadata (tool, model,
 * quality, when, who). Distinct from the plain `Lightbox` used mid-tool —
 * that one shows a single in-progress result, this one is a read-only look
 * back at a finished run.
 */
export function HistoryLightbox({
  item,
  toolLabel,
  modelLabel,
  canContinue,
  canView,
  canDelete = true,
  deleting,
  onClose,
  onDelete,
  onContinue,
  onDesignNoSave,
}: {
  item: HistoryItem | null;
  toolLabel: string;
  /** The Sparkle-labelled model name, resolved by the caller — falls back to whatever the server sent. */
  modelLabel?: string | null;
  /** Whether this generation is the viewer's own, in a tool that can resume a thread. */
  canContinue?: boolean;
  /** A colleague's result the viewer may open to read (org.conversations.read). Uses `onContinue`. */
  canView?: boolean;
  /** Their own result, or a colleague's with org.results.delete. */
  canDelete?: boolean;
  deleting?: boolean;
  onClose: () => void;
  onDelete: (item: HistoryItem) => void;
  onContinue?: () => void;
  /**
   * Saves a new design number for this result's thread — given only where the
   * viewer may change it (their own). Resolves to the number as stored, or
   * throws with the reason it wasn't. Without it the number is read-only.
   */
  onDesignNoSave?: (next: string) => Promise<string | null>;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  /**
   * Which asset's full-size original has finished decoding.
   *
   * Tracked by asset id rather than a boolean: stepping through the strip
   * swaps the picture without remounting anything, and a flag would still
   * read "loaded" for a moment while showing the next image's placeholder.
   */
  const [loadedAssetId, setLoadedAssetId] = useState<string | null>(null);
  // Narrower range than the mid-tool Lightbox: this is a read-only look at a
  // stored result, so it never zooms out below the fitted size.
  const zoom = useImageZoom({ min: 1, max: 4, buttonStep: 1.25, resetKey: item?.id });
  const { scale, frameRef } = zoom;

  // Each generation opens on its first image. Reset during render (React's
  // documented pattern for "state that depends on a changed prop") rather than
  // an effect, so switching items never paints the old index for a frame
  // before an effect catches up. The zoom resets itself off the same key.
  const [openItemId, setOpenItemId] = useState(item?.id);
  if (item?.id !== openItemId) {
    setOpenItemId(item?.id);
    setActiveIndex(0);
  }

  useEscapeKey(onClose, Boolean(item));

  if (!item) return null;

  const active = item.outputs[activeIndex];
  const timeLabel = timeAgo(item.createdAt);
  const fullSizeShown = Boolean(active && loadedAssetId === active.assetId);

  const save = (output: HistoryOutput, index: number) =>
    downloadImage(output.url, downloadName(output.url, `${item.tool}-${item.id}-${index + 1}`, output.type));

  /**
   * Every image in one zip, named after the run — one save instead of one
   * per image. A failed image is left out rather than abandoning the set.
   */
  async function downloadAll() {
    const base = `${item!.tool}-${item!.id}`;
    const files = item!.outputs.map((output, i) => ({
      src: output.url,
      filename: downloadName(output.url, `${base}-${i + 1}`, output.type),
    }));
    await downloadFilesAsZip(files, base);
  }

  return (
    <div
      ref={frameRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-2 backdrop-blur-xl md:p-3 lg:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="relative flex max-h-[94vh] max-w-[96vw] flex-col items-center"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 md:mb-2 md:gap-4">
          {/*
            On a phone the close button leaves the pill and sits alone at the
            top right, where a thumb expects it — it is the most-used control
            here and was the last of five in a row of 28px targets, which is
            an awkward thing to hit while holding a phone.
          */}
          <div className="flex w-full items-center justify-between gap-1.5 md:w-auto md:justify-start">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* The same colour the tile carried, so the badge doesn't
                  change identity between the grid and the view it opens. */}
              <span
                className="flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold md:px-2.5 md:py-1 md:text-[11px]"
                style={toolBadgeStyle(historyToolOf(item))}
              >
                {toolLabel}
              </span>
              {(modelLabel || item.quality) && (
                <span className="flex-shrink-0 rounded-full border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-faint md:px-2.5 md:py-1 md:text-[11px]">
                  {[modelLabel, item.quality].filter(Boolean).join(" · ")}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white/85 transition-colors hover:bg-white/[0.10] md:hidden"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex w-full flex-shrink-0 items-center justify-between gap-2 md:w-auto md:justify-end md:gap-3">
            <p className="whitespace-nowrap text-[10px] text-faint md:text-[11px]">
              {timeLabel} · by {item.userName}
              {item.outputs.length > 1 ? ` · ${activeIndex + 1}/${item.outputs.length}` : ""}
            </p>
            <div className="flex items-center gap-0.5 rounded-full border border-white/15 bg-white/[0.04] p-1 md:gap-1 md:p-0.5">
              {canContinue && (
                <button
                  type="button"
                  onClick={onContinue}
                  aria-label="Continue this conversation"
                  title="Continue this conversation"
                  className={LIGHTBOX_ACTION}
                >
                  <MessageCircle size={15} />
                </button>
              )}
              {canView && (
                <button
                  type="button"
                  onClick={onContinue}
                  aria-label={`View ${item.userName}'s chat (read-only)`}
                  title={`View ${item.userName}'s chat (read-only)`}
                  className={LIGHTBOX_ACTION}
                >
                  <Eye size={15} />
                </button>
              )}
              {item.outputs.length > 1 && (
                <button
                  type="button"
                  onClick={downloadAll}
                  aria-label={`Download all ${item.outputs.length}`}
                  title={`Download all ${item.outputs.length}`}
                  className={cn(LIGHTBOX_ACTION, "w-auto gap-1 px-2.5 text-[11px] font-medium")}
                >
                  <Download size={15} /> All
                </button>
              )}
              {/* Absent rather than inert on a text result — there is no
                  file to save, and a button that does nothing when pressed
                  reads as broken. */}
              {active && (
                <button
                  type="button"
                  onClick={() => save(active, activeIndex)}
                  aria-label="Download this one"
                  title={item.outputs.length > 1 ? "Download this one" : "Download"}
                  className={LIGHTBOX_ACTION}
                >
                  <Download size={15} />
                </button>
              )}
              {/* Own results, or a colleague's with org.results.delete. */}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(item)}
                  disabled={deleting}
                  aria-label="Delete"
                  title="Delete"
                  className={cn(
                    LIGHTBOX_ACTION,
                    // The one destructive control here, so it reads as one on
                    // hover rather than looking like another way to save.
                    "hover:bg-error/20 hover:text-error disabled:cursor-not-allowed disabled:opacity-40"
                  )}
                >
                  {deleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                </button>
              )}
              {/* On a phone this lives at the top right instead — see above. */}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                title="Close"
                className={cn(LIGHTBOX_ACTION, "hidden md:flex")}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>

        {/*
          Column on a wide screen, row underneath on a narrow one.

          A 64px strip down the left costs a phone a fifth of its width, and
          takes it from the picture — which is the whole point of opening
          this. Below the image there is height to spare, and a horizontal
          strip is the shape a phone already expects to swipe through.
          `flex-col-reverse` keeps the image first in the reading order while
          putting the strip after it on screen.
        */}
        <div className="flex min-h-0 flex-1 flex-col-reverse items-stretch gap-3 md:flex-row">
          {item.outputs.length > 1 && (
            <div className="flex shrink-0 flex-row gap-2 overflow-x-auto md:flex-col md:overflow-y-auto md:overflow-x-visible">
              {item.outputs.map((output, i) => (
                <button
                  key={output.assetId}
                  type="button"
                  onClick={() => {
                    setActiveIndex(i);
                    zoom.reset();
                  }}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-md border-2 transition-colors ${
                    i === activeIndex ? "border-gold" : "border-transparent hover:border-white/30"
                  }`}
                >
                  {/* The small copy — this strip is 64px tiles, and the pane
                      beside it is already loading the full-size original. */}
                  <AssetThumb output={output} />
                </button>
              ))}
            </div>
          )}

          <div
            className="flex min-h-0 flex-1 items-center justify-center overflow-hidden"
            {...zoom.panHandlers}
          >
            {active ? (
              active.type === "video" ? (
                /* A clip plays here rather than being zoomed — the zoom
                   controls below are for a still, and dragging a scaled
                   video would fight its own scrubber. */
                <video
                  src={active.url}
                  poster={active.thumbnailUrl ?? undefined}
                  controls
                  playsInline
                  className="max-h-[66vh] max-w-[96vw] rounded md:max-h-[84vh] md:max-w-[90vw]"
                />
              ) : (
                /*
                 * The box is sized before the picture arrives, from the
                 * dimensions the asset already carries — so the dialog opens
                 * at its final size instead of springing open around the
                 * image a moment later.
                 *
                 * What fills it meanwhile is the thumbnail, not a grey
                 * rectangle: the grid this was opened from has already
                 * fetched it, so it paints from cache on the same frame the
                 * dialog appears, and the full-size original fades in over
                 * the top of it.
                 */
                <div
                  className={cn("relative select-none overflow-hidden rounded", FITTED_IMAGE)}
                  style={fittedBox(active)}
                >
                  {!fullSizeShown && active.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- placeholder layer, sized by its container
                    <img
                      src={active.thumbnailUrl}
                      alt=""
                      aria-hidden
                      draggable={false}
                      // Scaled up very slightly so the blur doesn't leave a
                      // soft edge inside the frame.
                      className="absolute inset-0 h-full w-full scale-[1.03] object-contain blur-[3px]"
                    />
                  )}
                  {!fullSizeShown && <span aria-hidden className="absolute inset-0 animate-pulse bg-white/[0.06]" />}

                  {/* eslint-disable-next-line @next/next/no-img-element -- transform-scaled, so next/image's fill sizing doesn't apply */}
                  <img
                    src={active.url}
                    alt="Generated result"
                    draggable={false}
                    onLoad={() => setLoadedAssetId(active.assetId)}
                    className={cn(
                      "absolute inset-0 h-full w-full object-contain",
                      fullSizeShown ? "opacity-100" : "opacity-0"
                    )}
                    style={{
                      ...zoom.imageStyle,
                      // The fade is the only thing that should animate while
                      // dragging — a transition on the transform would make
                      // the pan lag behind the cursor.
                      transition: zoom.dragging
                        ? "opacity 200ms ease"
                        : "transform 120ms ease, opacity 200ms ease",
                    }}
                    // Double-click toggles between fitted and 2x.
                    onDoubleClick={() => (scale > 1 ? zoom.reset() : zoom.zoomBy(2))}
                  />
                </div>
              )
            ) : (
              /* A run that produced words. The full text, scrollable and
                 selectable — this is the only place it can be read in full,
                 since the tile shows an excerpt.

                 Styled to match the tile it was opened from — same
                 `text-muted` on the same pale ground — so the excerpt and
                 the full text read as one thing seen at two sizes.

                 The one deviation is the background. The tile uses a 4%
                 white tint, which works there because it sits on the page's
                 own surface; here it would sit on the black scrim and stay
                 black, with dark `text-muted` vanishing into it. So the
                 panel brings its own ground: `bg-surface-raised` is the
                 same colour the tile's tint resolves to, and it flips with
                 the theme exactly as the text token does.

                 A Brand Story is the exception: it gets the same editorial
                 layout it has in the tool, from the same component, so a
                 narrative read here and one reopened in Marketing Kit a
                 month later are the same thing. Recognised by its own
                 headings rather than by the tool key — History carries the
                 text but not which Marketing Kit surface wrote it, and
                 Affinity's stored output is JSON, which finds no headings
                 and correctly falls through to the plain panel. */
              <div className="max-h-[66vh] w-[min(96vw,64rem)] overflow-y-auto md:max-h-[84vh] md:w-[min(90vw,64rem)]">
                {looksLikeBrandStory(item.text) ? (
                  <BrandStoryResult text={item.text} />
                ) : item.kitId ? (
                  /* A catalog deck. Its pictures live on the kit, not on the
                     generation, so this points at the deck rather than
                     rendering the model's JSON — which is what the stored
                     text actually is for an Affinity run. */
                  <div className="rounded-lg border border-white/15 bg-surface-raised p-5 text-center">
                    <p className="mb-3 text-[13px] text-muted">
                      This run produced a catalog deck. Open it to read, edit and export it.
                    </p>
                    <a
                      href={kitHref({ id: item.kitId, kind: item.kitKind ?? "collection_story" })}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/15 px-3 text-xs font-semibold text-gold transition-colors hover:bg-gold/25"
                    >
                      Open the deck
                    </a>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 rounded-lg border border-white/15 bg-surface-raised p-4 md:flex-row md:p-5">
                    {/* What the text is about — the image the run was given,
                        not the words it produced. Absent for a run recorded
                        before input assets were saved, or a tool with no
                        image input. */}
                    {item.inputAssets && item.inputAssets.length > 0 && (
                      <div className="flex shrink-0 flex-row gap-2 md:flex-col">
                        {item.inputAssets.map((asset) => (
                          <div
                            key={asset.assetId}
                            className="h-24 w-24 shrink-0 overflow-hidden rounded-md border border-white/10 md:h-32 md:w-32"
                          >
                            <AssetThumb output={asset} />
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-muted">
                      {item.text?.trim() || "No text was recorded for this run."}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

      {/* Zoom is for a still. A video has its own controls and text has
          nothing to magnify, so the bar is absent rather than inert. */}
      {/* The design number sits at the right of this row, level with the
          zoom bar, which stays centred: an empty spacer balances it on the
          left. Keyed by thread, so opening another result starts a fresh
          editor rather than carrying over a half-typed value. */}
      <div className="mt-2 flex w-full items-center gap-2">
        <div className="min-w-0 flex-1" />
      {active?.type !== "video" && active && (
        <div className="flex items-center gap-0.5 rounded-full border border-white/15 bg-black/60 px-1 py-0.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={zoom.zoomOut}
            disabled={zoom.atMin}
            title="Zoom out"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            onClick={zoom.reset}
            title="Reset to 100%"
            className="w-9 select-none rounded-full text-center text-[9px] font-medium tabular-nums text-white/70 transition-colors hover:bg-white/15 hover:text-white"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={zoom.zoomIn}
            disabled={zoom.atMax}
            title="Zoom in"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ZoomIn size={12} />
          </button>
        </div>
      )}
        <div className="flex min-w-0 flex-1 justify-end">
          <DesignNoChip key={item.conversationId} value={item.designNo ?? null} onSave={onDesignNoSave} />
        </div>
      </div>
      </div>
    </div>
  );
}

/**
 * The result's design number in the header — and, on the viewer's own work,
 * the place to add, fix or clear it. Click to edit; Enter saves, Escape backs
 * out without closing the viewer. A colleague's result shows the number, or
 * nothing at all when it has none.
 */
function DesignNoChip({ value, onSave }: { value: string | null; onSave?: (next: string) => Promise<string | null> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!onSave && !value) return null;

  const chip =
    "flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold md:px-2.5 md:py-1 md:text-[11px]";

  if (!editing) {
    const label = value ? `#${value}` : "+ Design no.";
    return onSave ? (
      <button
        type="button"
        onClick={() => {
          setDraft(value ?? "");
          setError("");
          setEditing(true);
        }}
        title={value ? "Edit design number" : "Add a design number"}
        className={cn(
          chip,
          "flex items-center gap-1 transition-colors",
          value ? "bg-gold/80 text-black hover:bg-gold" : "border border-dashed border-white/20 text-faint hover:text-cream"
        )}
      >
        {label}
        {value && <Pencil size={10} />}
      </button>
    ) : (
      <span className={cn(chip, "bg-gold/80 text-black")}>{label}</span>
    );
  }

  async function save() {
    if (!onSave || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft.trim());
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <span className="flex flex-shrink-0 items-center gap-1">
      <input
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") {
            // Only the editor — not the whole viewer, whose Escape listens on window.
            event.stopPropagation();
            setEditing(false);
          }
        }}
        maxLength={DESIGN_NO_MAX}
        placeholder="Design no."
        aria-label="Design number"
        className="w-28 rounded-full border border-gold/40 bg-white/[0.05] px-2.5 py-0.5 text-[11px] text-cream outline-none placeholder:text-faint md:py-1"
      />
      <button
        type="button"
        onClick={save}
        disabled={saving}
        aria-label="Save design number"
        title="Save"
        className="flex h-6 w-6 items-center justify-center rounded-full text-gold transition-colors hover:bg-white/[0.10] disabled:opacity-50"
      >
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        aria-label="Cancel"
        title="Cancel"
        className="flex h-6 w-6 items-center justify-center rounded-full text-faint transition-colors hover:bg-white/[0.10] hover:text-cream"
      >
        <X size={12} />
      </button>
      {error && <span className="text-[10px] text-error">{error}</span>}
    </span>
  );
}

/**
 * The size the picture will end up at, computed before it has loaded.
 *
 * The same box the browser would settle on for `max-h/max-w` plus
 * `object-contain`, worked out from the stored dimensions instead of from
 * the bytes: width is whichever of the two limits binds first, and height
 * follows from the aspect ratio, so it can never exceed the height cap.
 *
 * A row from before dimensions were recorded has none, and falls back to
 * 4:3. That is a guess, and a wrongly-shaped box still resizes once — but
 * only those rows, and only by the difference.
 */
function fittedBox(asset: HistoryOutput): CSSProperties {
  const ratio = asset.width && asset.height ? asset.width / asset.height : 4 / 3;

  // The ratio goes out as a custom property so the caps themselves can live in
  // classes and vary by breakpoint — an inline style cannot carry a media
  // query, and the two viewports have very different room to give.
  return { aspectRatio: String(ratio), ["--ar" as string]: String(ratio) };
}

/**
 * How much of the screen the picture may take.
 *
 * It was 80vw by 70vh at every size, which left a wide margin of scrim on
 * every side — on a phone a square image was pinned to 80vw and used barely
 * a third of the height, with the rest of the screen black.
 *
 * The caps are what is left after the chrome: the header, the thumbnail strip
 * (below the image on a phone, beside it from `md`) and the zoom bar. `width`
 * takes whichever limit binds first so the box is correct before the image
 * has loaded, and height follows from the ratio.
 */
const FITTED_IMAGE =
  "w-[min(96vw,calc(66vh*var(--ar)))] max-w-[96vw] max-h-[66vh] " +
  "md:w-[min(90vw,calc(84vh*var(--ar)))] md:max-w-[90vw] md:max-h-[84vh]";

/** Coarse "N units ago" — history doesn't need second-level precision. */
function timeAgo(iso: string) {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const units: [string, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [label, size] of units) {
    const value = Math.floor(seconds / size);
    if (value >= 1) return `${value} ${label}${value > 1 ? "s" : ""} ago`;
  }
  return "just now";
}
