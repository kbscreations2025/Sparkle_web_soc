"use client";

import { useEffect, useMemo, useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, ImagePlus, Trash2 } from "lucide-react";
import { safeColor, withAlpha } from "@/lib/lookbook/media";
import type { ResolvedTheme } from "@/lib/lookbook/theme";
import type { CardStyle, LookbookCard, Media } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { CardContext, useIsSelected, useOutline, useRender, type MediaSlot } from "./context";
import { Txt } from "./EditableText";
import { Reveal } from "./motion";
import type { Path } from "@/lib/lookbook/edit";

/** A card's colours: its own where it set them, the page's otherwise, the accent's on an accent card. */
export function cardColors(style: CardStyle, theme: ResolvedTheme) {
  const { colors } = theme;
  if (style.background === "accent") {
    return {
      background: colors.accent,
      text: safeColor(style.textColor, colors.accentText),
      heading: safeColor(style.headingColor, colors.accentText),
      muted: withAlpha(colors.accentText, 0.75),
      ink: colors.accentText,
      buttonBg: colors.accentText,
      buttonFg: colors.accent,
      line: withAlpha(colors.accentText, 0.25),
    };
  }
  const background =
    style.background === "surface" ? colors.surface : style.background === "custom" ? safeColor(style.bgColor, colors.surface) : null;
  const text = safeColor(style.textColor, colors.text);
  return {
    background,
    text,
    heading: safeColor(style.headingColor, colors.heading),
    muted: style.textColor ? withAlpha(text, 0.72) : colors.muted,
    ink: colors.accent,
    buttonBg: colors.accent,
    buttonFg: colors.accentText,
    line: withAlpha(text, 0.16),
  };
}

export const cardRadius = (style: CardStyle, theme: ResolvedTheme) => style.radius ?? theme.radius;

/** Buttons follow the page's corners: square stays square, round goes pill. */
export const buttonRadius = (radius: number) => (radius >= 18 ? 999 : radius);

/**
 * The frame every card sits in: its width on the page, its background and
 * padding, its entrance, and in the builder, its selection outline and tools.
 *
 * `bare` cards (the hero, the spacer) lay out their own padding and
 * background, because theirs isn't a plain box.
 */
export function CardFrame({
  card,
  bare = false,
  reveal = true,
  children,
}: {
  card: LookbookCard;
  bare?: boolean;
  /** False for a card that animates its own parts (the gallery staggers its tiles). */
  reveal?: boolean;
  children: ReactNode;
}) {
  const { theme, mode, editor } = useRender();
  const { style } = card;
  const colors = cardColors(style, theme);
  const radius = cardRadius(style, theme);
  const editing = mode === "edit" && editor !== null;
  const selected = useIsSelected(card.id) && editing;
  const section = useSleep(mode === "public");

  // The content's width as a CSS length, before the page's side margins are added back.
  const contentWidth =
    style.width === "full"
      ? undefined
      : style.width === "wide"
        ? `${theme.maxWidth}px`
        : style.width === "custom"
          ? // vw is a share of the page's own width (a container unit), so the builder's phone preview answers to it too.
            style.customWidthUnit === "vw"
            ? `${clampNumber(style.customWidth, 30, 100)}cqw`
            : `${clampNumber(style.customWidth, 280, 2400)}px`
          : `${Math.min(theme.maxWidth, 780)}px`;
  const vars = {
    "--lb-scale": String(Math.min(2, Math.max(0.6, style.textScale || 1))),
    "--lb-t": colors.text,
    "--lb-h": colors.heading,
    "--lb-m": colors.muted,
    "--lb-ink": colors.ink,
    "--lb-btn-bg": colors.buttonBg,
    "--lb-btn-fg": colors.buttonFg,
    "--lb-line": colors.line,
    "--lb-r": `${radius}px`,
    "--lb-pad-y": `${clampNumber(style.paddingY, 0, 240)}px`,
    "--lb-pad-x": `${clampNumber(style.paddingX, 0, 160)}px`,
    color: colors.text,
    textAlign: style.align,
    marginTop: clampNumber(style.spaceAbove, 0, 240) || undefined,
  } as CSSProperties;

  const box: CSSProperties = bare
    ? {}
    : {
        background: colors.background ?? undefined,
        borderRadius: colors.background ? radius : undefined,
        padding: "var(--lb-pad-y) var(--lb-pad-x)",
      };

  const body = <div style={box}>{children}</div>;

  return (
    <CardContext.Provider value={card}>
      <section
        ref={section}
        id={`lb-${card.id}`}
        data-card={card.type}
        style={vars}
        className={cn(
          "lb-card relative",
          editing && "lb-card-editable",
          selected && "lb-card-selected",
          editing && card.hidden && "lb-card-hidden"
        )}
        onClickCapture={editing ? () => editor.select(card.id) : undefined}
      >
        <div
          className="mx-auto w-full"
          style={{
            maxWidth: contentWidth ? `calc(${contentWidth} + 2 * var(--lb-edge))` : undefined,
            paddingInline: style.width === "full" ? undefined : "var(--lb-edge)",
          }}
        >
          {reveal ? (
            // Keyed on its settings so the builder replays a card's entrance when they change.
            <Reveal key={mode === "edit" ? JSON.stringify(card.animation) : undefined} animation={card.animation}>
              {body}
            </Reveal>
          ) : (
            body
          )}
        </div>
        {editing && <CardTools card={card} selected={selected} />}
      </section>
    </CardContext.Provider>
  );
}

/**
 * Lets a card far off the screen sleep: the browser neither draws it nor keeps its layers and decoded
 * pictures, so a phone only ever carries the few cards near the screen, whatever is on the page and in
 * whatever order. It wakes two screens before it is seen, in time for its pictures to load on a slow
 * connection. Asleep it keeps its exact height, so nothing on the page moves, and it can still be
 * searched and read aloud ("auto", not "hidden").
 */
function useSleep(enabled: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        // The latest: a busy phone may report a card leaving and coming back in one go.
        const { isIntersecting, boundingClientRect } = entries[entries.length - 1];
        element.style.containIntrinsicHeight = isIntersecting ? "" : `auto ${boundingClientRect.height}px`;
        element.style.contentVisibility = isIntersecting ? "" : "auto";
      },
      { rootMargin: "200% 0px" }
    );
    // Not at once: some cards settle their height just after they first appear, and it is that height they sleep at.
    let settled = window.setTimeout(() => observer.observe(element), 1500);
    // Turned on its side, a phone gives every card a new height: all awake, then measured afresh.
    let width = window.innerWidth;
    const turned = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      element.style.contentVisibility = "";
      element.style.containIntrinsicHeight = "";
      observer.unobserve(element);
      window.clearTimeout(settled);
      settled = window.setTimeout(() => observer.observe(element), 1500);
    };
    window.addEventListener("resize", turned);
    return () => {
      window.removeEventListener("resize", turned);
      window.clearTimeout(settled);
      observer.disconnect();
      element.style.contentVisibility = "";
      element.style.containIntrinsicHeight = "";
    };
  }, [enabled]);
  return ref;
}

function clampNumber(value: unknown, min: number, max: number) {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.min(max, Math.max(min, n));
}

/** The builder's per-card tools, on the card itself: move, copy, hide, remove. */
function CardTools({ card, selected }: { card: LookbookCard; selected: boolean }) {
  const { editor } = useRender();
  const cards = useOutline();
  if (!editor) return null;
  const index = cards.findIndex((entry) => entry.id === card.id);
  const tool = "flex h-7 w-7 items-center justify-center rounded-md text-white/85 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-30";
  return (
    <>
      {card.hidden && (
        <span className="lb-ui absolute left-3 top-3 z-20 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
          Hidden
        </span>
      )}
      <div
        className={cn(
          "lb-ui absolute right-2 top-2 z-20 flex items-center gap-0.5 rounded-lg bg-[#16140F]/90 p-0.5 shadow-lg backdrop-blur transition-opacity",
          selected ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className={tool} title="Move up" disabled={index <= 0} onClick={() => editor.moveCard(card.id, -1)}>
          <ArrowUp size={14} />
        </button>
        <button type="button" className={tool} title="Move down" disabled={index >= cards.length - 1} onClick={() => editor.moveCard(card.id, 1)}>
          <ArrowDown size={14} />
        </button>
        <button type="button" className={tool} title="Duplicate" onClick={() => editor.duplicateCard(card.id)}>
          <Copy size={13} />
        </button>
        <button type="button" className={tool} title={card.hidden ? "Show on the page" : "Hide from the page"} onClick={() => editor.toggleHidden(card.id)}>
          {card.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
        <button type="button" className={cn(tool, "hover:bg-red-500/30")} title="Delete card" onClick={() => editor.removeCard(card.id)}>
          <Trash2 size={13} />
        </button>
      </div>
    </>
  );
}

/* ── Type ────────────────────────────────────────────────────────────── */

type TextPartProps = {
  value: string;
  path: Path;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
};

export function Eyebrow({ value, path, placeholder = "Small heading", className, style }: TextPartProps) {
  return <Txt as="p" value={value} path={path} placeholder={placeholder} className={cn("lb-eyebrow", className)} style={style} />;
}

export function DisplayTitle({ value, path, placeholder = "Title", className, style }: TextPartProps) {
  return <Txt as="h1" value={value} path={path} placeholder={placeholder} multiline className={cn("lb-display", className)} style={style} />;
}

export function Title({ value, path, placeholder = "Title", className, style }: TextPartProps) {
  return <Txt as="h2" value={value} path={path} placeholder={placeholder} multiline className={cn("lb-title", className)} style={style} />;
}

export function Lead({ value, path, placeholder = "A line or two", className, style }: TextPartProps) {
  return <Txt as="p" value={value} path={path} placeholder={placeholder} multiline className={cn("lb-lead", className)} style={style} />;
}

export function Body({ value, path, placeholder = "Write something", className, style }: TextPartProps) {
  return <Txt as="p" value={value} path={path} placeholder={placeholder} multiline className={cn("lb-body", className)} style={style} />;
}

/** Where text sits across its column: the card's alignment, as flexbox needs it. */
export const justifyFor = (align: CardStyle["align"]) => (align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center");

/** The small heading and title above a card's pictures, where its owner has switched them on. */
export function CardHeading({ card, placeholder, className, style }: { card: { showHeading: boolean; eyebrow: string; title: string; style: CardStyle }; placeholder: string; className?: string; style?: CSSProperties }) {
  if (!card.showHeading) return null;
  return (
    <div className={cn("flex flex-col gap-2", className)} style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align, ...style }}>
      <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
      <Title value={card.title} path={["title"]} placeholder={placeholder} />
    </div>
  );
}

/* ── Shared by the picture cards ─────────────────────────────────────── */

/** A card's items as they show: the public page leaves out the ones without a picture; the builder keeps them, to fill in. */
export function useShownItems<Item extends { media: Media | null }>(items: Item[]): Item[] {
  const { mode } = useRender();
  return useMemo(() => (mode === "public" ? items.filter((item) => item.media) : items), [mode, items]);
}

/** Opens the picker for one of a card's slots, or "…:add" for new photos. */
export function usePickPhoto(cardId: string) {
  const { editor } = useRender();
  return (slot: MediaSlot) => {
    editor?.select(cardId);
    editor?.pickMedia({ cardId, slot, kind: "image" });
  };
}

/** A click on a button, or on words being edited, belongs to them and not to the card around them. */
export function onControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, [contenteditable='true']"));
}

/** Where a pointer is on the element, in layout pixels, not screen ones: the builder's phone preview may be drawn scaled. */
export function pointOf(event: PointerEvent<HTMLDivElement>) {
  const element = event.currentTarget;
  const rect = element.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (rect.width ? element.offsetWidth / rect.width : 1),
    y: (event.clientY - rect.top) * (rect.height ? element.offsetHeight / rect.height : 1),
  };
}

export const pad2 = (value: number) => String(value).padStart(2, "0");

/** A 3D gallery's height, as a share of one screen, and the least it may be. Never the whole screen, so the page can always be scrolled past it. */
export const WORLD_HEIGHTS = { s: { share: 0.55, min: "20rem" }, m: { share: 0.72, min: "24rem" }, l: { share: 0.86, min: "28rem" } } as const;

/** The small controls that float over a card's pictures: white, whatever the page's colours. */
export const CHROME: CSSProperties = { background: "rgba(255, 255, 255, 0.94)", color: "#1a1a1a", boxShadow: "0 6px 20px -8px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.06)" };

/** The builder's "Add photos" button over a card, larger while the card is empty. */
export function AddPhotosButton({ large = false, className, style, onAdd }: { large?: boolean; className?: string; style?: CSSProperties; onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAdd();
      }}
      className={cn(
        "lb-ui flex items-center gap-1.5 rounded-full font-medium transition-opacity hover:opacity-90",
        large ? "px-4 py-2.5 text-[13px]" : "px-3 py-1.5 text-[11.5px]",
        className
      )}
      style={{ ...CHROME, ...style }}
    >
      <ImagePlus size={large ? 16 : 13} />
      Add photos
    </button>
  );
}

/** A card with no photo yet: its number, large. In the builder a click on it adds the photo. `className` (its size) goes first, or `cn` drops the line height. */
export function EmptyCard({ number, className, color, background, onPick }: { number: string; className: string; color: string; background: string; onPick?: () => void }) {
  const face = (
    <>
      <span className={cn(className, "font-bold leading-none tracking-tight")} style={{ color, fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
        {number}
      </span>
      {onPick && (
        <span className="text-[11px] font-medium" style={{ color: "#8a8580", fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
          Add a photo
        </span>
      )}
    </>
  );
  return onPick ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onPick();
      }}
      className="absolute inset-0 flex flex-col items-center justify-center gap-2"
      style={{ background }}
    >
      {face}
    </button>
  ) : (
    <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background }}>
      {face}
    </div>
  );
}
