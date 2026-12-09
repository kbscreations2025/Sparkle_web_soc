"use client";

import { useState } from "react";
import Image from "next/image";
import { Download, Loader2, Maximize2, Pencil } from "lucide-react";
import { doubleTap } from "@/lib/doubleTap";
import { downloadImage } from "@/lib/image";

/**
 * The large preview every results screen shares — whatever a tool is showing
 * off, this is where it goes: the latest image, a "Generating…" spinner while
 * a run or a refinement is in flight, or an empty prompt before anything
 * exists yet.
 */
export function GenerationStage({
  src,
  alt = "Result",
  busy,
  busyLabel = "Generating…",
  emptyLabel = "Nothing generated yet",
  downloadName,
  onExpand,
  onAnnotate,
  checkerboard,
}: {
  src: string | null;
  alt?: string;
  busy?: boolean;
  busyLabel?: string;
  emptyLabel?: string;
  /** Filename offered when downloading `src`. Omit to hide the download button. */
  downloadName?: string;
  /** Omit to hide the expand button — usually opens the image in a lightbox. */
  onExpand?: (src: string) => void;
  /** Omit to hide the annotate button. */
  onAnnotate?: (src: string) => void;
  /**
   * Draw the image over a checkerboard, so a transparent result reads as
   * transparent — on the plain stage a cutout's clear background would just
   * look like the app's own backdrop.
   */
  checkerboard?: boolean;
}) {
  /**
   * The picture that has finished loading. When `src` changes (a thumbnail was clicked) the old picture
   * stays on screen until the new one arrives, which on a slow connection looks like nothing happened —
   * so until `loaded` catches up with `src`, a loader says the picture is on its way.
   */
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = Boolean(src) && !busy && loaded !== src;

  return (
    <div
      // Double-click or double-tap the result to open it full size — the
      // same gesture as every other picture in the app.
      {...(src && !busy && onExpand ? doubleTap(src, () => onExpand(src)) : {})}
      className="relative flex h-full min-h-[320px] items-center justify-center overflow-hidden"
      style={
        checkerboard && src
          ? { background: "repeating-conic-gradient(#e6e1d9 0% 25%, #faf8f5 0% 50%) 50% / 22px 22px" }
          : undefined
      }
    >
      {src && (
        <Image
          src={src}
          alt={alt}
          fill
          sizes="(max-width: 1024px) 100vw, 65vw"
          // Dims rather than disappears while a refinement runs, so the
          // previous result stays visible as a reference for what's changing.
          className={busy ? "object-contain opacity-40 blur-[1px]" : loading ? "object-contain opacity-40" : "object-contain"}
          onLoad={() => setLoaded(src)}
          // A picture that will not load must not leave the loader spinning for ever.
          onError={() => setLoaded(src)}
          // One already in the cache (or painted before the page woke up) can finish before `onLoad` is attached.
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0) setLoaded(src);
          }}
        />
      )}

      {loading && (
        <div role="status" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
          <Loader2 size={28} className="animate-spin text-gold" />
          <p className="text-[12px] font-medium text-cream">Loading image…</p>
        </div>
      )}

      {busy && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/10">
          <Loader2 size={28} className="animate-spin text-gold" />
          <p className="text-[12px] text-cream">{busyLabel}</p>
        </div>
      )}

      {!src && !busy && <p className="px-6 text-center text-[12px] text-faint">{emptyLabel}</p>}

      {src && !busy && (
        <div className="absolute right-3 top-3 flex items-center gap-2">
          {onAnnotate && (
            <button
              type="button"
              onClick={() => onAnnotate(src)}
              title="Annotate — draw, add shapes or text to point out changes"
              className="flex h-8 items-center gap-1 rounded-full bg-black/55 px-2.5 text-[11px] font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/75"
            >
              <Pencil size={12} /> Annotate
            </button>
          )}
          {onExpand && (
            <button
              type="button"
              onClick={() => onExpand(src)}
              title="Expand"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
            >
              <Maximize2 size={13} />
            </button>
          )}
          {downloadName && (
            <button
              type="button"
              // `src` is inline bytes on a fresh result and a stored url on
              // one that came back through the queue; only the helper
              // saves both — a plain `download` anchor ignores the second.
              onClick={() => downloadImage(src, downloadName)}
              title="Download"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
            >
              <Download size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
