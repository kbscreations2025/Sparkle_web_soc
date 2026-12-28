"use client";

import type { SyntheticEvent } from "react";
import { Play } from "lucide-react";
import type { HistoryOutput } from "@/lib/api";
import { smallUrlFor } from "@/lib/thumbnail";
import { cn } from "@/lib/utils";

/** Hidden only while there is something to wait for: a picture already in the browser's cache shows at once. */
const hideUntilLoaded = (img: HTMLImageElement | null) => {
  if (img && !img.complete) img.style.opacity = "0";
};
const reveal = (event: SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.style.opacity = "";
};

/** The widest tile, in CSS pixels, that the small copy still looks sharp on. */
export const SMALL_TILE_WIDTH = 320;

/**
 * A grid tile's picture, faded in as it arrives rather than popping up. The
 * box behind it is the caller's. Set on the element, not in state, so a page
 * of pictures arriving re-renders nothing.
 *
 * Draws the small copy of the thumbnail it is given, or the thumbnail itself
 * on a `large` tile and wherever there is no small copy.
 */
export function TileImage({ src, alt = "", large = false, className }: { src: string; alt?: string; large?: boolean; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small grid tile, lazy-loaded natively; next/image adds no value at this size
    <img
      ref={hideUntilLoaded}
      src={large ? src : smallUrlFor(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={reveal}
      onError={(event) => {
        const img = event.currentTarget;
        // The attribute, as written: `img.src` reads back resolved, and may never equal it.
        if (img.getAttribute("src") === src) reveal(event);
        else img.src = src;
      }}
      className={cn("h-full w-full object-cover [transition:opacity_300ms_ease-out,scale_500ms_ease-out]", className)}
    />
  );
}

/**
 * One result as a grid tile, whatever kind of result it is.
 *
 * An image tile is its thumbnail. A video tile is its poster frame — and
 * where there isn't one, the clip itself with `preload="metadata"`, which
 * paints the first frame without fetching the whole file. What it must
 * never be is an `<img>` pointed at an mp4: that renders as a broken image,
 * which is exactly what falling back to `url` would produce.
 */
export function AssetThumb({ output, alt = "", large, className }: { output: HistoryOutput; alt?: string; large?: boolean; className?: string }) {
  if (output.type !== "video") {
    return <TileImage src={output.thumbnailUrl ?? output.url} alt={alt} large={large} className={className} />;
  }

  return (
    <span className="relative block h-full w-full">
      {output.thumbnailUrl ? (
        <TileImage src={output.thumbnailUrl} alt={alt} large={large} className={className} />
      ) : (
        <video src={output.url} preload="metadata" muted playsInline className={cn("h-full w-full object-cover", className)} />
      )}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white/90">
          <Play size={12} className="translate-x-px" fill="currentColor" />
        </span>
      </span>
    </span>
  );
}
