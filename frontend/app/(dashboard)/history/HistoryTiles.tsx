"use client";

import { memo, useCallback, useEffect, useImperativeHandle, useState, type ReactNode, type Ref, type RefObject } from "react";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import Link from "next/link";
import { Copy, Download, Loader2, MessageCircle, Newspaper, Trash2 } from "lucide-react";
import type { HistoryItem, MarketingKitSummary } from "@/lib/api";
import { downloadImage, downloadName } from "@/lib/image";
import { TOOL_SHORT_LABELS, historyToolOf, toolBadgeStyle } from "@/lib/nav";
import { KIT_SHORT_LABEL, describeKit, kitBadgeStyle, kitHref } from "@/lib/marketingKits";
import { cn } from "@/lib/utils";
import { AssetThumb, TileImage } from "@/components/studio/AssetThumb";
import { TILE_PILL, TILE_PILL_BUTTON, TileActionsMenu, firstName } from "@/components/studio/TileActionsMenu";

/*
 * The History page's grid tiles — one generation, one saved kit — and the
 * skeleton that stands in for them while they load.
 *
 * Kept to the least chrome that still tells tiles apart: the tool badge top
 * left; top right the size, the chat button (the action used most) and one
 * ⋮ menu for download and delete — the lightbox has the same, full size, one
 * tap away; who made it, by first name,
 * bottom left. The same on every screen — a phone's tile is as small as a
 * desktop's at ten to a row.
 */

/** Row gap between tiles, kept as one constant since both the CSS grid and the row-height estimate must agree. */
export const GRID_GAP = 10;

/**
 * The narrowest a tile may get — what its chrome needs across the top (a
 * short tool badge, the size, the chat button and the ⋮) with a little
 * picture between. The size slider stops short of it: on a narrower grid,
 * fewer to a row.
 */
export const MIN_TILE_WIDTH = 124;

/**
 * The same floor on a phone, lower so three fit across (a 390px phone has
 * about 360px of grid). The chips on a tile scale with its width and the
 * action pill has its own minimum, so a tile this narrow still carries
 * its chrome — the creator's name just ends in "…" sooner.
 */
export const MIN_TILE_WIDTH_PHONE = 100;

/** The small dark chips over a picture — size, name, count. */
const TILE_CHIP =
  "rounded-full bg-black/55 px-[0.6em] py-[0.2em] text-[clamp(6px,6cqw,11px)] font-medium leading-tight text-white/85";

/** A badge's faint tint over a pale ground, so its colour reads on any photo without blurring what is behind it. */
const onPhoto = <T extends { background: string }>(style: T) => ({
  ...style,
  background: `linear-gradient(${style.background}, ${style.background}), rgb(255 255 255 / 0.8)`,
});

/** Rows kept ready past the screen: mounted, and their results already fetched, so their pictures have a head start. */
const PREFETCH_ROWS = 6;

export type RowVirtualizer = Virtualizer<HTMLDivElement, Element>;

/**
 * The results grid's rows, only those near the screen mounted.
 *
 * A component of its own so that scrolling re-renders the rows and nothing
 * else: the virtualizer re-renders whichever component holds it, and in the
 * page that was every filter and the header too, at each row scrolled past.
 */
export function VirtualRows({
  ref,
  count,
  columns,
  gridWidth,
  scrollRef,
  flush,
  onNearEnd,
  renderRow,
}: {
  ref: Ref<RowVirtualizer>;
  count: number;
  columns: number;
  gridWidth: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  /**
   * Re-render synchronously as it scrolls. Off while a jump or a new tile
   * size settles: those mount and measure rows inside React's commit, where
   * a synchronous re-render is refused.
   */
  flush: boolean;
  /** The bottom of the screen is within PREFETCH_ROWS of the end. */
  onNearEnd: () => void;
  renderRow: (index: number) => ReactNode;
}) {
  /*
   * Rows are keyed by size as well as position: row 12 at eight to a row is
   * a different row from row 12 at five, and keying them apart means a new
   * size starts the virtualizer afresh — the rows on screen re-mount and are
   * measured at once, the rest are estimated for the new size — instead of
   * placing rows by heights measured at the old one.
   */
  const getRowKey = useCallback((index: number) => `${columns}:${index}`, [columns]);

  const rowVirtualizer = useVirtualizer<HTMLDivElement, Element>({
    count,
    getItemKey: getRowKey,
    getScrollElement: () => scrollRef.current,
    // A row is one square tile tall, and a tile's width follows from the
    // grid's width and the column count — so rows not yet measured are
    // placed where they will actually be, now that the count can change
    // under the reader.
    estimateSize: () => (gridWidth > 0 ? (gridWidth - GRID_GAP * (columns - 1)) / columns : 200),
    overscan: PREFETCH_ROWS,
    gap: GRID_GAP,
    useFlushSync: flush,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  useImperativeHandle(ref, () => rowVirtualizer, [rowVirtualizer]);

  // Infinite scroll driven by the virtualizer itself, rather than a separate
  // sentinel/IntersectionObserver.
  //
  // The visible range, not the rendered one. The virtualizer also mounts
  // rows past the screen (overscan), and counting those made opening History
  // chain pages 2–4 straight away on a wide screen. Those requests and their
  // thumbnails competed with the first screen's, on exactly the slow
  // connections where that hurts.
  useEffect(() => {
    const visibleEnd = rowVirtualizer.range?.endIndex ?? virtualRows[virtualRows.length - 1]?.index;
    if (visibleEnd === undefined || visibleEnd < count - PREFETCH_ROWS) return;
    onNearEnd();
  }, [virtualRows, count, onNearEnd, rowVirtualizer]);

  return (
    <div style={{ position: "relative", height: rowVirtualizer.getTotalSize() }}>
      {virtualRows.map((virtualRow) => (
        <div
          key={virtualRow.key}
          data-index={virtualRow.index}
          ref={rowVirtualizer.measureElement}
          style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${virtualRow.start}px)` }}
        >
          <div className="grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GRID_GAP }}>
            {renderRow(virtualRow.index)}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * What a tile shows when the run produced words instead of pictures.
 *
 * An excerpt rather than an icon: these results are told apart by what they
 * say, and a grid of identical document glyphs would make a page of them
 * unreadable.
 *
 * Clipped by `line-clamp` alone. A fade at the bottom would read better,
 * but it has to be painted in the tile's own background colour — and that
 * colour comes from a `bg-white/*` tint that the light theme flips to a
 * black one, so a single hardcoded gradient is a smudge in one theme or
 * the other. The ellipsis says the same thing and cannot be wrong.
 *
 * `text-muted` rather than an explicit tint, unlike the lightbox: this tile
 * sits on the page, whose ground flips with the theme, so the token that
 * flips with it is the right one.
 */
function TextResultCover({ text }: { text?: string | null }) {
  return (
    <div className="h-full w-full bg-white/[0.04] p-2.5 pt-7 md:p-3 md:pt-8">
      <p className="line-clamp-6 text-[9px] leading-relaxed text-muted md:text-[10px]">
        {text?.trim() || "No text was recorded for this run."}
      </p>
    </div>
  );
}

/**
 * Kits that are a set of pictures rather than a deck: their tiles open the
 * results viewer and the chat, like an image tile, instead of an editor.
 */
export const OPENS_AS_RESULT = new Set(["campaign", "festive", "charms", "on_model"]);

type KitResultActions = {
  /** The run behind a Campaign Kit or Festive Poster tile, by kit id, once loaded. */
  items: Record<string, HistoryItem>;
  canContinue: (item: HistoryItem) => boolean;
  canView: (item: HistoryItem) => boolean;
  onOpen: (item: HistoryItem) => void;
  onContinue: (item: HistoryItem) => void;
};

/**
 * The saved kits, as the same tiles the results grid uses.
 *
 * Same square geometry, same column count, same chrome — badge top-left,
 * actions top-right, caption along the bottom. Switching tabs changes what
 * is in the grid, not what a grid looks like, and a second card style would
 * make the two halves read as two different pages.
 */
export function KitsGrid({
  kits,
  loading,
  columns,
  large,
  onDelete,
  ...actions
}: {
  kits: MarketingKitSummary[] | null;
  loading: boolean;
  columns: number;
  /** Tiles too wide for the small copies of the pictures. */
  large: boolean;
  onDelete: (kit: MarketingKitSummary) => void;
} & KitResultActions) {
  if (loading || kits === null) return <SkeletonGrid rows={2} columns={columns} />;

  if (kits.length === 0) {
    return (
      <p className="px-2 py-10 text-center text-sm text-faint">
        No kits yet — a Brand Story, Affinity deck, Collection Story, Campaign Kit or Poster is saved here to
        reopen and edit.
      </p>
    );
  }

  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GRID_GAP }}>
      {kits.map((kit) => (
        <KitTile key={kit.id} kit={kit} large={large} onDelete={onDelete} {...actions} />
      ))}
    </div>
  );
}

function KitTile({
  kit,
  large,
  onDelete,
  items,
  canContinue,
  canView,
  onOpen,
  onContinue,
}: { kit: MarketingKitSummary; large: boolean; onDelete: (kit: MarketingKitSummary) => void } & KitResultActions) {
  // Campaign Kit and Festive Poster open the results viewer once their run
  // has loaded; until then (and for every other kind) the tile opens the kit.
  const item = OPENS_AS_RESULT.has(kit.kind) ? items[kit.id] : undefined;
  const cover = item?.outputs[0];
  const chat = Boolean(item && (canContinue(item) || canView(item)));
  const picture = kit.previewUrl ? (
    <span className="block h-full w-full bg-white/[0.06]">
      <TileImage src={kit.previewUrl} large={large} className="group-hover:scale-[1.05]" />
    </span>
  ) : (
    /* A kit whose save failed has no picture to show. */
    <span className="flex h-full w-full items-center justify-center bg-white/[0.04]">
      <Newspaper size={22} className="text-faint" />
    </span>
  );

  return (
    <div
      title={kit.title || "Untitled kit"}
      className="group relative aspect-square overflow-hidden [container-type:inline-size] rounded-lg border border-white/[0.06] transition-colors hover:border-white/20 md:rounded-xl"
    >
      {item ? (
        <button
          type="button"
          onClick={() => onOpen(item)}
          className="absolute inset-0 block cursor-pointer"
          aria-label={`Preview ${kit.title || "this kit"}`}
        >
          {picture}
        </button>
      ) : (
        <Link href={kitHref(kit)} className="absolute inset-0" aria-label={kit.title || "Untitled kit"}>
          {picture}
        </Link>
      )}

      <div className="pointer-events-none absolute left-1.5 right-1.5 top-1.5 flex items-center justify-between gap-1 md:left-2 md:right-2 md:top-2">
        {/* The same badge the results tiles carry, in Marketing Kit's own
            colour, so a kit is recognisable at a glance in either tab. */}
        <span className="flex min-w-0 items-center">
          <span
            title={describeKit(kit)}
            className="min-w-0 truncate rounded-full px-[0.55em] py-[0.15em] text-[clamp(6px,6cqw,11px)] font-semibold leading-tight"
            style={onPhoto(kitBadgeStyle(kit.kind))}
          >
            {KIT_SHORT_LABEL[kit.kind] ?? describeKit(kit)}
          </span>
          {/* How many pieces — beside the badge as a results tile shows its
              image count. A Brand Story carries none: it is one narrative. */}
          {kit.kind !== "brand_story" && kit.pieceCount > 1 && (
            <span
              title={describeKit(kit)}
              className={cn(TILE_CHIP, "ml-0.5 hidden shrink-0 items-center gap-[0.2em] py-[0.1em] @[150px]:flex")}
            >
              <Copy className="h-[1em] w-[1em]" /> {kit.pieceCount}
            </span>
          )}
        </span>

        {/* The same chat button and ⋮ an image tile has. A teammate's kit is
            readable but not theirs to remove — the server refuses it, so no
            Delete. */}
        {(chat || cover || kit.isOwn !== false) && (
        <div className={cn(TILE_PILL, "pointer-events-auto")}>
          {item && chat && (
            <TileChatButton own={canContinue(item)} ownerName={item.userName} onOpen={() => onContinue(item)} />
          )}
          <TileActionsMenu
            inPill
            title={kit.title || "Untitled kit"}
            actions={[
              item &&
                cover && {
                  icon: Download,
                  label: "Download",
                  onSelect: () => downloadImage(cover.url, downloadName(cover.url, `${item.tool}-${item.id}`, cover.type)),
                },
              kit.isOwn !== false && { icon: Trash2, label: "Delete", onSelect: () => onDelete(kit), danger: true },
            ]}
          />
        </div>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-end justify-between gap-1 md:bottom-2 md:left-2 md:right-2">
        {/* Who made it, in the same corner and the same chip the results
            tiles use for it — the kit's own name is the badge above and the
            tooltip on the tile, so this corner stays the one place you look
            to see whose work a tile is. First name only: the whole of it
            crowds a small tile, and the tooltip has the rest. */}
        <span title={kit.userName} className={cn(TILE_CHIP, "min-w-0 truncate")}>
          {firstName(kit.userName)}
        </span>
        <span className={cn(TILE_CHIP, "shrink-0")}>{timeAgoShort(kit.updatedAt)}</span>
      </div>

      {/* A kit whose save failed is shown rather than hidden — the run
          happened, and the reason is the only thing that explains why there
          is nothing to open. */}
      {kit.status === "failed" && (
        <p className="pointer-events-none absolute inset-x-1.5 bottom-8 md:bottom-10 truncate rounded bg-error/80 px-1.5 py-0.5 text-[clamp(7px,6.5cqw,11px)] font-medium text-white md:inset-x-2">
          {kit.error || "Could not be saved"}
        </p>
      )}
    </div>
  );
}

/**
 * Opens a tile's chat — Continue on the viewer's own run, View (read-only) on
 * a colleague's. Out beside the ⋮ rather than inside it, being what a tile
 * is most often opened for.
 */
function TileChatButton({ own, ownerName, onOpen }: { own: boolean; ownerName: string; onOpen: () => void }) {
  const label = own ? "Continue chat" : `View ${ownerName}'s chat (read-only)`;
  // A chat icon either way — it opens a chat; whether it can be added to is
  // what the tooltip and the page it opens say.
  const Icon = MessageCircle;
  // Spins from the click until the chat's page takes over (this page then goes away with it), so the wait
  // for the next page never looks like nothing happened. shortcut: let go after 10s in case nothing opened.
  const [opening, setOpening] = useState(false);
  return (
    <button
      type="button"
      title={label}
      aria-label={opening ? "Opening the chat…" : label}
      aria-busy={opening}
      disabled={opening}
      onClick={(event) => {
        // The tile is clickable; opening the chat must not also open it.
        event.stopPropagation();
        setOpening(true);
        window.setTimeout(() => setOpening(false), 10_000);
        onOpen();
      }}
      className={TILE_PILL_BUTTON}
    >
      {opening ? <Loader2 size="1em" className="animate-spin" /> : <Icon size="1em" />}
    </button>
  );
}

/** A short relative date for a kit row — the grid's tiles use their own. */
function timeAgoShort(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Same shape as a real tile, so the grid doesn't jump when results replace it.
 *
 * Laid out by CSS breakpoints rather than by `useResponsiveColumns`, and that
 * is the whole point: the hook cannot know the viewport until it has mounted
 * and measured, so it necessarily returns its 2-column default for the first
 * paint. That is precisely the frame the skeleton occupies — which is why the
 * loader used to appear as two oversized boxes and then snap to six small
 * ones. Media queries are resolved before the first paint, so there is no
 * wrong frame to correct.
 *
 * The breakpoints below must stay in step with the hook's, or the skeleton
 * would hand over to a grid of a different shape.
 */
const SKELETON_GRID_COLUMNS = "grid-cols-2 sm:grid-cols-4 lg:grid-cols-6";

export function SkeletonGrid({ rows, columns, count }: { rows: number; columns?: number; count?: number }) {
  // A size the person picked with the slider is known exactly, so the
  // stand-in takes the same shape as the grid it hands over to. `count`
  // overrides rows × columns, for a run of placeholders that is not a whole
  // number of rows.
  if (columns) {
    return (
      <div className="grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: GRID_GAP }}>
        {Array.from({ length: count ?? columns * rows }).map((_, i) => (
          <div key={i} className="aspect-square animate-pulse rounded-lg bg-white/[0.04] md:rounded-xl" />
        ))}
      </div>
    );
  }

  // Enough tiles for the widest layout; the surplus is hidden at narrower
  // ones so every breakpoint shows the same number of *rows* rather than the
  // same number of tiles.
  const perRowWide = 6;
  const total = perRowWide * rows;

  return (
    <div className={cn("grid", SKELETON_GRID_COLUMNS)} style={{ gap: GRID_GAP }}>
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "aspect-square animate-pulse rounded-lg bg-white/[0.04] md:rounded-xl",
            // Beyond what fits in two columns, then in four.
            i >= 2 * rows && i < 4 * rows && "hidden sm:block",
            i >= 4 * rows && "hidden lg:block"
          )}
        />
      ))}
    </div>
  );
}

type HistoryTileProps = {
  item: HistoryItem;
  toolLabel: string;
  canContinue: boolean;
  /** A colleague's result, and the viewer holds org.conversations.read: open its chat to read. */
  canView: boolean;
  /** Their own result, or a colleague's with org.results.delete. */
  canDelete: boolean;
  deleting: boolean;
  /** Too wide for the small copy of its picture. */
  large: boolean;
  onOpen: (item: HistoryItem) => void;
  onContinue: (item: HistoryItem) => void;
  onDelete: (item: HistoryItem) => void;
};

/**
 * Memoized so a page full of tiles doesn't all re-render every time one
 * unrelated tile's `deleting` state flips, or a new page of results appends —
 * `onOpen`/`onContinue`/`onDelete` are stable across renders (see the parent's
 * `useCallback`s), and `item` keeps its object identity for every row that
 * hasn't itself changed, so the comparator below bails out on those tiles.
 */
export const HistoryTile = memo(
  function HistoryTile({
    item,
    toolLabel,
    canContinue,
    canView,
    canDelete,
    deleting,
    large,
    onOpen,
    onContinue,
    onDelete,
  }: HistoryTileProps) {
    const cover = item.outputs[0];

    return (
      <div
        // Not clipped itself — the quality badge sits out on the corner's
        // border — only the picture inside is, to the tile's rounding.
        className="group relative aspect-square cursor-pointer [container-type:inline-size] rounded-lg border border-white/[0.06] transition-colors hover:border-white/20 md:rounded-xl"
        onClick={() => onOpen(item)}
      >
        <div className={cn("absolute inset-0 overflow-hidden rounded-[inherit]", cover && "bg-white/[0.06]")}>
        {/* The small copy, not the original: a full page of results is tens
            of megabytes at full size and under a megabyte here. The original
            is still what the download link and the lightbox below point at.
            A video result is a poster frame rather than a broken image.

            A run that made words rather than pictures — Image to Text, and
            Marketing Kit's writing halves — has no cover at all, and shows
            an excerpt instead. It used to render nothing, which did not
            hide the run so much as punch a hole in the grid: the tile was
            still counted into its row, so the row came up one short. */}
        {cover ? (
          <AssetThumb
            output={cover}
            alt={toolLabel}
            large={large}
            className="group-hover:scale-[1.05]"
          />
        ) : (
          <TextResultCover text={item.text} />
        )}
        </div>

        <div className="absolute left-1.5 right-1.5 top-1.5 flex items-center justify-between gap-1 md:left-2 md:right-2 md:top-2">
          {/* The tool's short form — "Clean", "T2I" — since the colour already
              says which tool at a glance; the full name is on hover, and in
              the lightbox. */}
          <span className="flex min-w-0 items-center">
          <span className="relative flex min-w-0">
            <span
              title={toolLabel}
              className="min-w-0 truncate rounded-full px-[0.55em] py-[0.15em] text-[clamp(6px,6cqw,11px)] font-semibold leading-tight"
              style={onPhoto(toolBadgeStyle(historyToolOf(item)))}
            >
              {TOOL_SHORT_LABELS[historyToolOf(item)] ?? toolLabel}
            </span>
            {/* The output size — "4K", "1K", the video's resolution. Same
                fact the lightbox prints beside the model name, up here too
                so a grid can be scanned for it without opening anything.
                Pinned to the tool badge's top-right corner, like a count on
                an icon, so it costs the row no width. Absent on a text
                result, which has no size. */}
            {item.quality && (
              <span className="pointer-events-none absolute left-[calc(100%-8px)] -top-1 z-10 whitespace-nowrap rounded-full bg-black/80 px-[0.35em] text-[clamp(5px,4.4cqw,8px)] font-semibold leading-[1.5] text-white/90 ring-1 ring-white/30 md:left-[calc(100%-10px)] md:-top-1.5">
                {item.quality}
              </span>
            )}
          </span>
          {/* How many images this run produced, beside the tool that made
              them — information about the tile, so with the badge rather than
              the controls. Clear of the size pinned on the badge's corner. */}
          {item.outputs.length > 1 && (
            <span
              title={`${item.outputs.length} images`}
              // The same dark chip as the creator's name below.
              className={cn(TILE_CHIP, "ml-0.5 mt-2 flex shrink-0 items-center gap-[0.2em] py-[0.1em]")}
            >
              <Copy className="h-[1em] w-[1em]" /> {item.outputs.length}
            </span>
          )}
          </span>

          <div className="flex shrink-0 items-center">

            {/* The chat — the action people reach for most — and a ⋮ for
                the rest, sharing one pill. Continue for their own run; View
                for a colleague's, the same destination opened read-only. */}
            {(canContinue || canView || cover || canDelete || deleting) && (
              <div className={TILE_PILL}>
                {(canContinue || canView) && (
                  <TileChatButton own={canContinue} ownerName={item.userName} onOpen={() => onContinue(item)} />
                )}
                <TileActionsMenu
                  inPill
                  title={`${toolLabel} · ${item.userName}`}
                  busy={deleting}
                  actions={[
                    // Absent on a text result — there is no file to save. The
                    // full-size original, never the grid thumbnail, under its
                    // real extension, so a clip arrives as a playable .mp4.
                    cover && {
                      icon: Download,
                      label: "Download",
                      onSelect: () => downloadImage(cover.url, downloadName(cover.url, `${item.tool}-${item.id}`, cover.type)),
                    },
                    // Own results, or a colleague's with org.results.delete — on
                    // any other tile the server would refuse, so it isn't offered.
                    canDelete && { icon: Trash2, label: "Delete", onSelect: () => onDelete(item), danger: true },
                  ]}
                />
              </div>
            )}
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-end justify-between gap-1 md:bottom-2 md:left-2 md:right-2">
          {/* First name only — the whole of it crowded the chip on a small
              tile. The tooltip has the rest. */}
          <span title={item.userName} className={cn(TILE_CHIP, "pointer-events-auto min-w-0 max-w-[34%] shrink-0 truncate")}>
            {firstName(item.userName)}
          </span>
          {/* The label this was searched by — on the tile so a page of
              matches can be told apart without opening each one. Its own row,
              the width of the tile: these are long ("2026-11-18 12-21-50
              (B,Radius8…)") and sharing a row with the creator cut them to a
              few letters. Fixed colours, not theme tokens: it sits on a photo,
              and the theme's gold flips to dark brown in the light theme,
              which is mud on black glass. */}
          {item.designNo && (
            <span
              title={`Design no. ${item.designNo}`}
              className="pointer-events-auto ml-auto block min-w-0 truncate rounded-md bg-black/70 px-[0.55em] py-[0.2em] text-[clamp(7px,7.8cqw,14px)] font-semibold leading-tight text-white shadow-sm ring-1 ring-white/15"
            >
              {item.designNo}
            </span>
          )}
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.item === next.item &&
    prev.toolLabel === next.toolLabel &&
    prev.canContinue === next.canContinue &&
    prev.canView === next.canView &&
    prev.canDelete === next.canDelete &&
    prev.deleting === next.deleting &&
    prev.large === next.large
);
