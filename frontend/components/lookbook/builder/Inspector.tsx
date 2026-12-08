"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  CaseUpper,
  CircleDashed,
  Columns2,
  Columns3,
  Cylinder,
  Ellipsis,
  Expand,
  Fan,
  Frame,
  GalleryVerticalEnd,
  GalleryHorizontal,
  ImagePlus,
  Layers,
  Link2,
  Mail,
  LayoutDashboard,
  LayoutGrid,
  List,
  LoaderPinwheel,
  Maximize,
  MessageCircle,
  Minus,
  MoveHorizontal,
  MoveVertical,
  Newspaper,
  Orbit,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Phone,
  Play,
  Plus,
  Quote,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  Rows2,
  Rows3,
  Scan,
  Shrink,
  Smartphone,
  Sparkle,
  SlidersHorizontal,
  Square,
  Table,
  Type,
  X,
  Layers2,
  Shuffle,
} from "lucide-react";
import { uid } from "@/lib/lookbook/defaults";
import { ASPECT_LABELS, customShapeParts, thumbOf } from "@/lib/lookbook/media";
import { move } from "@/lib/lookbook/edit";
import { cn } from "@/lib/utils";
import { useEscapeKey } from "@/lib/useEscapeKey";
import type { ResolvedTheme } from "@/lib/lookbook/theme";
import {
  CARD_HINTS,
  CARD_LABELS,
  MEDIA_CARDS,
  ORBIT_MAX_CARDS,
  VARIANTS,
  type CardAnimation,
  type CardStyle,
  type ContactButton,
  type ContactKind,
  type LookbookCard,
  type Media,
  type MediaKind,
  type PresetAspect,
} from "@/lib/lookbook/types";
import type { MediaSlot } from "../context";
import { ColorField, Field, HALVES, Hint, LAYOUT_ITEM, NumberInput, Range, Section, Segmented, Select, TextArea, TextInput, Toggle } from "./controls";
import { CARD_ICONS } from "./cardMeta";
import { WhatsAppIcon } from "../WhatsAppIcon";

type InspectorProps = {
  card: LookbookCard;
  theme: ResolvedTheme;
  update: (update: (card: LookbookCard) => LookbookCard, coalesce?: string) => void;
  pickMedia: (slot: MediaSlot, kind: MediaKind) => void;
  /** Replays this card's entrance in the preview. */
  onReplay: () => void;
  /** Words on this card were just clicked into: which (`field`, e.g. "title") and when (`n`). */
  reveal?: { field: string; n: number } | null;
};

const ASPECTS: PresetAspect[] = ["auto", "1:1", "4:5", "3:4", "2:3", "3:2", "16:9", "9:16"];

/** The controls that live in the Style section, which starts folded and so is opened first. */
const STYLE_FIELDS = ["Title colour", "Text colour"];
/** The brief ring on a control that clicked words led to. Spelled out here so Tailwind keeps the classes. */
const REVEAL_RING = ["ring-2", "ring-gold/70", "ring-offset-2", "ring-offset-surface", "bg-gold/[0.06]"];

/**
 * Which control (by its label) styles the words at `field` on this card: a title's colour, the
 * hero button's target, the price switch; any other words, the card's text colour.
 */
function controlFor(card: LookbookCard, field: string): string {
  if (field === "title") return "Title colour";
  if (field === "buttonLabel" && card.type === "hero") return "Button";
  if (field === "price" && card.type === "spotlight") return "Show the price";
  if ((field === "rows" || field === "priceLabel") && card.type === "specs") return "Show prices";
  return "Text colour";
}

/** The small picture beside each layout's short name, keyed "<card type>:<layout id>". */
const VARIANT_ICONS: Record<string, ReactNode> = {
  "hero:overlay": <Layers />,
  "hero:split": <Columns2 />,
  "hero:stacked": <Rows2 />,
  "hero:framed": <Frame />,
  "gallery:grid": <LayoutGrid />,
  "gallery:masonry": <LayoutDashboard />,
  "gallery:carousel": <GalleryHorizontal />,
  "gallery:editorial": <Newspaper />,
  "spotlight:image-left": <PanelLeft />,
  "spotlight:image-right": <PanelRight />,
  "spotlight:image-top": <PanelTop />,
  "spotlight:centered": <AlignCenter />,
  "before_after:slider": <MoveHorizontal />,
  "before_after:side-by-side": <Columns2 />,
  "showcase:arc": <GalleryVerticalEnd />,
  "showcase:list": <List />,
  "stories:story": <RectangleVertical />,
  "stories:phone": <Smartphone />,
  "stack:offset": <Layers2 />,
  "stack:pile": <Shuffle />,
  "infinite:cloud": <Orbit />,
  "infinite:grid": <LayoutGrid />,
  "orbit:ring": <CircleDashed />,
  "orbit:wheel": <LoaderPinwheel />,
  "reel:dock": <Columns3 />,
  "reel:fan": <Fan />,
  "passage:corridor": <Scan />,
  "passage:tube": <Cylinder />,
  "video:full": <Maximize />,
  "video:framed": <Frame />,
  "video:phone": <Smartphone />,
  "story:classic": <AlignLeft />,
  "story:quote": <Quote />,
  "story:columns": <Columns2 />,
  "story:dropcap": <CaseUpper />,
  "specs:table": <Table />,
  "specs:list": <List />,
  "specs:cards": <LayoutGrid />,
  "contact:stacked": <Rows3 />,
  "contact:inline": <Columns3 />,
  "contact:panel": <PanelBottom />,
  "spacer:space": <MoveVertical />,
  "spacer:line": <Minus />,
  "spacer:ornament": <Sparkle />,
  "spacer:dots": <Ellipsis />,
};


/** "Custom" is always last and always this icon, so it reads the same wherever it appears. */
const CUSTOM_ICON = <SlidersHorizontal />;

/** Everything about the selected card that isn't typed straight onto the page. */
export function Inspector({ card, theme, update, pickMedia, onReplay, reveal = null }: InspectorProps) {
  const Icon = CARD_ICONS[card.type];
  const set = (patch: Partial<LookbookCard>, key?: string) => update((current) => ({ ...current, ...patch }) as LookbookCard, key && `${card.id}:${key}`);
  const setStyle = (patch: Partial<CardStyle>, key?: string) =>
    update((current) => ({ ...current, style: { ...current.style, ...patch } }), key && `${card.id}:style:${key}`);
  const setAnimation = (patch: Partial<CardAnimation>, key?: string) =>
    update((current) => ({ ...current, animation: { ...current.animation, ...patch } }), key && `${card.id}:anim:${key}`);
  const { style, animation } = card;
  const customShape = style.aspect.startsWith("custom:");
  const [shapeW, shapeH] = customShapeParts(style.aspect);
  // The hero overlay with a set height: its Pictures section is just Fit and Shade (no Shape).
  const showShade = card.type === "hero" && style.variant === "overlay";
  const shadeOnly = showShade && card.height !== "auto";
  const swatches = [theme.colors.bg, theme.colors.surface, theme.colors.text, theme.colors.heading, theme.colors.accent, "#FFFFFF", "#000000"];

  // Words on the page were clicked into: show the control that styles them, opening its section,
  // scrolling it into view and ringing it briefly so the eye lands on it.
  const root = useRef<HTMLDivElement>(null);
  const revealLabel = reveal ? controlFor(card, reveal.field) : null;
  const styleSignal = revealLabel && STYLE_FIELDS.includes(revealLabel) ? reveal?.n : undefined;
  useEffect(() => {
    if (!reveal || !revealLabel) return;
    // A frame for a just-opened section to draw before looking for the control in it.
    const frame = requestAnimationFrame(() => {
      const target = root.current?.querySelector<HTMLElement>(`[data-field="${revealLabel}"]`);
      if (!target) return;
      target.scrollIntoView({ block: "center", behavior: "smooth" });
      target.classList.add(...REVEAL_RING);
      window.setTimeout(() => target.classList.remove(...REVEAL_RING), 1400);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, revealLabel]);

  return (
    <div ref={root}>
      {/* Pinned on a large screen. Below that the drawer's top strip shows the card's name instead. */}
      <div className="sticky top-0 z-10 hidden items-center lg:flex gap-1.5 border-b border-white/[0.06] bg-surface px-3 py-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gold/10 text-gold">
          <Icon size={13} />
        </span>
        <p className="min-w-0 truncate text-[12px] font-semibold text-cream">{CARD_LABELS[card.type]}</p>
        <Hint text={`${CARD_HINTS[card.type]}. Click any text on the page to change it.`} />
      </div>

      <Section title="Layout">
        {/* One row where there's room (the tablet and phone drawer), wrapping in the slim desktop
            panel. Every button is the same size everywhere. */}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2.5">
        <Field label="Type" hint="How this card is arranged.">
          <Segmented
            stack
            itemWidth={LAYOUT_ITEM}
            value={style.variant}
            options={VARIANTS[card.type].map((variant) => ({ id: variant.id, label: variant.label, icon: VARIANT_ICONS[`${card.type}:${variant.id}`] }))}
            onChange={(variant) => setStyle(card.type === "hero" ? { variant, fit: variant === "overlay" ? "fill" : "whole" } : { variant })}
          />
        </Field>
        {card.type !== "spacer" && (
          <>
            <Field label="Width" hint="Full runs edge to edge. Page matches the page's width. Narrow is a reading column. Custom takes your own number of pixels.">
              <Segmented
                stack
                itemWidth={LAYOUT_ITEM}
                value={style.width}
                options={[
                  { id: "full", label: "Full", icon: <Expand />, title: "Edge to edge" },
                  { id: "wide", label: "Page", icon: <RectangleHorizontal />, title: "The page's width" },
                  { id: "narrow", label: "Narrow", icon: <RectangleVertical />, title: "A narrow reading column" },
                  { id: "custom", label: "Custom", icon: CUSTOM_ICON, title: "Your own width in pixels" },
                ]}
                onChange={(width) => setStyle({ width })}
              />
              {style.width === "custom" && (
                <NumberInput
                  label="Card width"
                  value={style.customWidth}
                  min={style.customWidthUnit === "vw" ? 30 : 280}
                  max={style.customWidthUnit === "vw" ? 100 : 2400}
                  units={[
                    { id: "px", title: "Pixels: the same size on every screen" },
                    { id: "vw", title: "vw: a share of the page's width, so it scales with the screen" },
                  ]}
                  unit={style.customWidthUnit}
                  // Each unit has its own sensible number to start from.
                  onUnitChange={(unit) => setStyle({ customWidthUnit: unit as "px" | "vw", customWidth: unit === "vw" ? 80 : 900 })}
                  onChange={(customWidth) => setStyle({ customWidth }, "customWidth")}
                />
              )}
            </Field>
            <Field label="Align" hint="Where the words sit on the card.">
              <Segmented
                stack
                itemWidth={LAYOUT_ITEM}
                value={style.align}
                options={[
                  { id: "left", label: "Left", icon: <AlignLeft /> },
                  { id: "center", label: "Centre", icon: <AlignCenter /> },
                  { id: "right", label: "Right", icon: <AlignRight /> },
                ]}
                onChange={(align) => setStyle({ align })}
              />
            </Field>
          </>
        )}
        </div>
      </Section>

      <ContentSection card={card} theme={theme} set={set} update={update} pickMedia={pickMedia} />

      {MEDIA_CARDS.includes(card.type) && (
        <Section title="Pictures">
          {/* Side by side where there's room, as in Layout; wraps in the slim desktop panel. Fit and Shade alone
              split the row in two equal halves. */}
          <div
            className={cn(
              "gap-x-6 gap-y-2.5",
              shadeOnly ? "grid items-start sm:grid-cols-2 lg:grid-cols-1" : "flex flex-wrap items-start justify-between"
            )}
          >
          <Field label="Fit" hint={style.fit === "whole" ? "Every pixel shows. Nothing is cropped." : "Fills the frame edge to edge; edges may be trimmed."}>
            <Segmented
              stack
              itemWidth={LAYOUT_ITEM}
              value={style.fit}
              options={[
                { id: "whole", label: "Whole", icon: <Shrink />, title: "Whole: nothing cropped" },
                { id: "fill", label: "Fill", icon: <Maximize />, title: "Fill: covers the frame, may trim edges" },
              ]}
              onChange={(fit) => setStyle({ fit })}
            />
          </Field>
          {/* Stories are always tall 9:16 frames, so there is no shape to choose. */}
          {!(card.type === "hero" && style.variant === "overlay" && card.height !== "auto") && card.type !== "stories" && (
            <Field
              label="Shape"
              hint={
                card.type === "gallery" && style.variant === "grid" && style.aspect === "auto"
                  ? "Original keeps each photo whole in a square tile."
                  : card.type === "infinite"
                    ? "The floating photos' shape. Original keeps each one's own."
                    : undefined
              }
            >
              <Segmented
                stack
                itemWidth={LAYOUT_ITEM}
                value={customShape ? "custom" : (style.aspect as PresetAspect)}
                options={[
                  ...ASPECTS.map((id) => ({ id, label: ASPECT_LABELS[id], title: id === "auto" ? "Original shape" : undefined })),
                  { id: "custom" as const, icon: CUSTOM_ICON, title: "Your own shape" },
                ]}
                onChange={(next) => setStyle({ aspect: next === "custom" ? `custom:${shapeW}:${shapeH}` : next })}
              />
              {customShape && (
                <div className="flex items-center gap-1.5">
                  <NumberInput label="Shape, width" value={shapeW} min={1} max={100} onChange={(w) => setStyle({ aspect: `custom:${w}:${shapeH}` }, "shape")} />
                  <span className="text-[11px] text-faint">:</span>
                  <NumberInput label="Shape, height" value={shapeH} min={1} max={100} onChange={(h) => setStyle({ aspect: `custom:${shapeW}:${h}` }, "shape")} />
                </div>
              )}
            </Field>
          )}
          {card.type === "hero" && style.variant === "overlay" && (
            <>
              {/* One field: how strong the shade is, then its colour. A set width, since a slider has no buttons to size it. */}
              <div className="w-full">
                <Field label="Shade" hint="A tint over the picture that keeps the words readable on a bright photo: how strong it is, and its colour.">
                  <div className="space-y-1.5">
                    <Range value={Math.round(style.overlay * 100)} min={0} max={85} onChange={(value) => setStyle({ overlay: value / 100 }, "overlay")} format={(value) => `${value}%`} />
                    <ColorField value={style.overlayColor} allowClear clearLabel="Black" onChange={(overlayColor) => setStyle({ overlayColor })} swatches={["#000000", "#FFFFFF", theme.colors.bg, theme.colors.accent]} />
                  </div>
                </Field>
              </div>
            </>
          )}
          </div>
        </Section>
      )}

      <Section title="Style" defaultOpen={false} openSignal={styleSignal}>
        <div className={HALVES}>
          {card.type !== "spacer" && (
            <Field label="Background" hint="Behind this card: none, the page's soft colour, its accent, or any colour.">
              <Segmented
                stack
                itemWidth={LAYOUT_ITEM}
                value={style.background}
                options={[
                  { id: "none", label: "None", icon: <Ban /> },
                  { id: "surface", label: "Soft", icon: <Square />, title: "The page's soft background colour" },
                  { id: "accent", label: "Accent", icon: <Sparkle />, title: "The page's accent colour" },
                  { id: "custom", label: "Colour", icon: CUSTOM_ICON, title: "Pick any colour" },
                ]}
                onChange={(background) => setStyle({ background, bgColor: background === "custom" ? style.bgColor ?? theme.colors.surface : style.bgColor })}
              />
              {style.background === "custom" && <ColorField value={style.bgColor} onChange={(bgColor) => setStyle({ bgColor }, "bg")} swatches={swatches} />}
            </Field>
          )}
          <Field label="Corners" hint={style.radius === null ? `Following the page (${theme.radius}px).` : "Rounding of this card's corners and pictures."}>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Range value={style.radius ?? theme.radius} min={0} max={48} onChange={(radius) => setStyle({ radius }, "radius")} format={(value) => `${value}px`} />
              </div>
              {style.radius !== null && (
                <button type="button" onClick={() => setStyle({ radius: null })} className="shrink-0 text-[11px] text-faint hover:text-cream">
                  Reset
                </button>
              )}
            </div>
          </Field>
          <Field label="Text colour">
            <ColorField value={style.textColor} allowClear clearLabel="Page's" onChange={(textColor) => setStyle({ textColor }, "text")} swatches={swatches} />
          </Field>
          <Field label="Title colour">
            <ColorField value={style.headingColor} allowClear clearLabel="Page's" onChange={(headingColor) => setStyle({ headingColor }, "heading")} swatches={swatches} />
          </Field>
          <Field label="Text size" hint="Scales every word on this card.">
            <Range value={Math.round(style.textScale * 100)} min={70} max={180} step={5} onChange={(value) => setStyle({ textScale: value / 100 }, "scale")} format={(value) => `${value}%`} />
          </Field>
          <Field label="Space above" hint="Extra gap between this card and the one before it.">
            <Range value={style.spaceAbove} min={0} max={200} step={4} onChange={(spaceAbove) => setStyle({ spaceAbove }, "space")} format={(value) => `${value}px`} />
          </Field>
          <Field label="Padding, up/down" hint="Space inside the card, above and below its content.">
            <Range value={style.paddingY} min={0} max={200} step={4} onChange={(paddingY) => setStyle({ paddingY }, "padY")} format={(value) => `${value}px`} />
          </Field>
          <Field label="Padding, sides" hint="Space inside the card, left and right of its content.">
            <Range value={style.paddingX} min={0} max={120} step={4} onChange={(paddingX) => setStyle({ paddingX }, "padX")} format={(value) => `${value}px`} />
          </Field>
        </div>
      </Section>

      {card.type !== "spacer" && (
        <Section
          title="Animation"
          aside={
            animation.type !== "none" && (
              <button type="button" onClick={onReplay} className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-gold hover:bg-gold/10">
                <Play size={11} /> Play
              </button>
            )
          }
        >
          <div className={HALVES}>
            <Field label="Effect" hint="How the card comes into view as the page scrolls.">
              <Segmented
                stack
                value={animation.type}
                options={[
                  { id: "none", label: "None", icon: <Ban />, title: "No animation" },
                  { id: "fade", label: "Fade", icon: <Layers />, title: "Fades in as it scrolls into view" },
                  { id: "slide", label: "Slide", icon: <MoveVertical />, title: "Slides in as it scrolls into view" },
                  { id: "zoom", label: "Zoom", icon: <Expand />, title: "Grows into place as it scrolls into view" },
                  { id: "parallax", label: "Drift", icon: <Rows3 />, title: "Parallax: the picture drifts against the scroll" },
                ]}
                onChange={(type) => setAnimation({ type })}
                itemWidth={LAYOUT_ITEM}
              />
            </Field>
            {animation.type === "slide" && (
              <Field label="From" hint="Which side it slides in from.">
                <Segmented
                  stack
                  itemWidth={LAYOUT_ITEM}
                  value={animation.direction}
                  options={[
                    { id: "up", label: "Below", icon: <ArrowUp /> },
                    { id: "down", label: "Above", icon: <ArrowDown /> },
                    { id: "left", label: "Right", icon: <ArrowLeft /> },
                    { id: "right", label: "Left", icon: <ArrowRight /> },
                  ]}
                  onChange={(direction) => setAnimation({ direction })}
                />
              </Field>
            )}
            {animation.type === "parallax" ? (
              <Field label="Strength" hint="How far the picture drifts as the page scrolls.">
                <Range value={Math.round(animation.strength * 100)} min={10} max={100} step={5} onChange={(value) => setAnimation({ strength: value / 100 }, "strength")} format={(value) => `${value}%`} />
              </Field>
            ) : (
              animation.type !== "none" && (
                <>
                  <Field label="Speed" hint="How long the entrance takes.">
                    <Range value={animation.duration} min={0.2} max={2.5} step={0.1} onChange={(duration) => setAnimation({ duration }, "duration")} format={(value) => `${value.toFixed(1)}s`} />
                  </Field>
                  <Field label="Delay" hint="How long to wait before it starts.">
                    <Range value={animation.delay} min={0} max={2} step={0.1} onChange={(delay) => setAnimation({ delay }, "delay")} format={(value) => `${value.toFixed(1)}s`} />
                  </Field>
                </>
              )
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

/* ── Per-type settings ─────────────────────────────────────────────── */

function ContentSection({
  card,
  theme,
  set,
  update,
  pickMedia,
}: {
  card: LookbookCard;
  theme: ResolvedTheme;
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  update: InspectorProps["update"];
  pickMedia: InspectorProps["pickMedia"];
}) {
  let body: ReactNode = null;
  switch (card.type) {
    case "hero":
      body = (
        // Side by side where there's room, as in Layout; wraps in the slim desktop panel.
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2.5">
          <MediaField label="Picture or clip" media={card.media} onPick={() => pickMedia("media", card.media?.kind ?? "image")} onPickVideo={() => pickMedia("media", "video")} onRemove={() => set({ media: null })} allowVideo compact />
          <Field label="Height" hint="Screen fills the phone or monitor. Tall and Mid are most of it. Photo follows the picture's own shape. Custom takes your own pixels.">
            <Segmented
              stack
              value={card.height}
              options={[
                { id: "screen", label: "Screen", icon: <Maximize />, title: "The full screen" },
                { id: "tall", label: "Tall", icon: <RectangleVertical />, title: "Most of the screen" },
                { id: "medium", label: "Mid", icon: <RectangleHorizontal />, title: "About half the screen" },
                { id: "auto", label: "Photo", icon: <ImagePlus />, title: "The photo's own shape" },
                { id: "custom", label: "Custom", icon: CUSTOM_ICON, title: "Your own height in pixels" },
              ]}
              onChange={(height) => set({ height })}
              itemWidth={LAYOUT_ITEM}
            />
            {card.height === "custom" && (
              <NumberInput
                label="Hero height"
                value={card.customHeight}
                min={card.customHeightUnit === "vh" ? 20 : 160}
                max={card.customHeightUnit === "vh" ? 150 : 1600}
                units={[
                  { id: "px", title: "Pixels: the same size on every screen" },
                  { id: "vh", title: "vh: a share of the screen's height, so it scales with the screen" },
                ]}
                unit={card.customHeightUnit}
                onUnitChange={(unit) => set({ customHeightUnit: unit as "px" | "vh", customHeight: unit === "vh" ? 60 : 600 })}
                onChange={(customHeight) => set({ customHeight }, "customHeight")}
              />
            )}
          </Field>
          <Field label="Button" hint="Where the button scrolls to when tapped, or no button at all.">
            <Segmented
              stack
              itemWidth={LAYOUT_ITEM}
              value={card.buttonTarget}
              options={[
                { id: "next", label: "Next", icon: <ArrowDown />, title: "Scrolls to the next card" },
                { id: "contact", label: "Contact", icon: <MessageCircle />, title: "Scrolls to the contact card" },
                { id: "none", label: "None", icon: <Ban />, title: "No button" },
              ]}
              onChange={(buttonTarget) => set({ buttonTarget })}
            />
          </Field>
        </div>
      );
      break;
    case "gallery":
      body = (
        <div className={HALVES}>
          <div className="sm:col-span-2 lg:col-span-1">
            <GalleryItems card={card} update={update} pickMedia={pickMedia} />
          </div>
          <Field label="Columns on a computer">
            <Range value={card.columns} min={1} max={6} onChange={(columns) => set({ columns }, "columns")} />
          </Field>
          <Field label="Columns on a phone">
            <Range value={card.mobileColumns} min={1} max={3} onChange={(mobileColumns) => set({ mobileColumns }, "mobileColumns")} />
          </Field>
          <Field label="Captions under photos" inline>
            <Toggle checked={card.showCaptions} onChange={(showCaptions) => set({ showCaptions })} />
          </Field>
        </div>
      );
      break;
    case "spotlight":
      body = (
        <div className={HALVES}>
          <MediaField label="Photo" media={card.media} onPick={() => pickMedia("media", "image")} onRemove={() => set({ media: null })} />
          <div className="space-y-2.5">
            <Field label="Show the price" hint="Hidden prices are left out of the public page completely." inline>
              <Toggle checked={card.showPrice} onChange={(showPrice) => set({ showPrice })} />
            </Field>
            {card.showPrice && (
              <Field label="Price">
                <TextInput value={card.price} onChange={(price) => set({ price }, "price")} placeholder="₹ 1,25,000" />
              </Field>
            )}
          </div>
        </div>
      );
      break;
    case "showcase":
      body = <ShowcaseItems card={card} update={update} pickMedia={pickMedia} />;
      break;
    case "stories":
      body = <StoriesItems card={card} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "stack":
      body = <StackItems card={card} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "infinite":
      body = <InfiniteSettings card={card} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "orbit":
      body = <OrbitSettings card={card} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "passage":
      body = <PassageSettings card={card} theme={theme} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "reel":
      body = <ReelSettings card={card} update={update} set={set} pickMedia={pickMedia} />;
      break;
    case "before_after":
      body = (
        <div className={HALVES}>
          <MediaField label="Before" media={card.before} onPick={() => pickMedia("before", "image")} onRemove={() => set({ before: null })} />
          <MediaField label="After" media={card.after} onPick={() => pickMedia("after", "image")} onRemove={() => set({ after: null })} />
          {card.style.variant === "slider" && (
            <Field label="Divider starts at" hint="Where the line between the two photos starts; clients drag it.">
              <Range value={card.start} min={5} max={95} onChange={(start) => set({ start }, "start")} format={(value) => `${value}%`} />
            </Field>
          )}
        </div>
      );
      break;
    case "video":
      body = (
        <div className={HALVES}>
          <MediaField label="Clip" media={card.media} onPick={() => pickMedia("media", "video")} onRemove={() => set({ media: null })} kind="video" />
          <div className="space-y-2.5">
            <Field label="Play by itself" hint="Muted and looping, while on screen." inline>
              <Toggle checked={card.autoplay} onChange={(autoplay) => set({ autoplay })} />
            </Field>
            <Field label="Loop" inline>
              <Toggle checked={card.loop} onChange={(loop) => set({ loop })} />
            </Field>
            <Field label="Show controls" inline>
              <Toggle checked={card.showControls} onChange={(showControls) => set({ showControls })} />
            </Field>
          </div>
        </div>
      );
      break;
    case "specs":
      body = (
        <>
          <Field label="Show prices" hint="Hidden prices are left out of the public page completely, not just hidden." inline>
            <Toggle checked={card.showPrices} onChange={(showPrices) => set({ showPrices })} />
          </Field>
          <button
            type="button"
            onClick={() => update((current) => (current.type === "specs" ? { ...current, rows: [...current.rows, { id: uid(), name: "", detail: "", price: "" }] } : current))}
            className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline"
          >
            <Plus size={13} /> Add a row
          </button>
          <p className="text-[11px] text-faint">Type the pieces, details and prices straight into the table.</p>
        </>
      );
      break;
    case "contact":
      body = <ContactButtons card={card} update={update} set={set} />;
      break;
    case "spacer":
      body = (
        <Field label="Height">
          <Range value={card.height} min={0} max={240} step={4} onChange={(height) => set({ height }, "height")} format={(value) => `${value}px`} />
        </Field>
      );
      break;
    default:
      body = null;
  }
  if (!body) return null;
  return <Section title="Content">{body}</Section>;
}

function MediaField({
  label,
  media,
  onPick,
  onPickVideo,
  onRemove,
  allowVideo = false,
  compact = false,
  kind = "image",
}: {
  label: string;
  media: Media | null;
  onPick: () => void;
  onPickVideo?: () => void;
  onRemove: () => void;
  allowVideo?: boolean;
  /** Replace and the clip button stacked beside the picture, so the field is narrow enough to share a row. */
  compact?: boolean;
  kind?: MediaKind;
}) {
  const thumb = media ? thumbOf(media) : null;
  return (
    <Field label={label}>
      <div className="flex items-center gap-2.5">
        <div className="relative shrink-0">
          <button type="button" onClick={onPick} className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.04] text-faint hover:border-gold/40">
            {thumb ? (
              // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
              <img src={thumb} alt="" className="h-full w-full object-cover" />
            ) : media?.kind === "video" ? (
              <Play size={16} />
            ) : (
              <ImagePlus size={16} />
            )}
          </button>
          {/* Always at the picture's top right, where people look for it. */}
          {media && (
            <button
              type="button"
              onClick={onRemove}
              title="Remove"
              aria-label="Remove"
              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <div className={cn("flex min-w-0 flex-1 gap-1.5", compact ? "flex-col items-start gap-1" : "flex-wrap")}>
          <button type="button" onClick={onPick} className="flex items-center gap-1 rounded-md border border-white/[0.08] px-2 py-1 text-[11.5px] font-medium text-cream hover:border-gold/40">
            {media ? <RefreshCw size={11} /> : <Plus size={11} />}
            {media ? "Replace" : kind === "video" ? "Add a clip" : "Add a photo"}
          </button>
          {allowVideo && onPickVideo && (
            <button type="button" onClick={onPickVideo} className="flex items-center gap-1 rounded-md border border-white/[0.08] px-2 py-1 text-[11.5px] font-medium text-cream hover:border-gold/40">
              <Play size={11} /> Use a clip
            </button>
          )}
        </div>
      </div>
    </Field>
  );
}

/** The names on a Showcase card, each with its picture and line: add, reorder, remove. */
function ShowcaseItems({ card, update, pickMedia }: { card: Extract<LookbookCard, { type: "showcase" }>; update: InspectorProps["update"]; pickMedia: InspectorProps["pickMedia"] }) {
  const change = (fn: (items: Extract<LookbookCard, { type: "showcase" }>["items"]) => Extract<LookbookCard, { type: "showcase" }>["items"], key?: string) =>
    update((current) => (current.type === "showcase" ? { ...current, items: fn(current.items) } : current), key && `${card.id}:${key}`);
  const patch = (id: string, fields: Partial<Extract<LookbookCard, { type: "showcase" }>["items"][number]>, key?: string) =>
    change((items) => items.map((item) => (item.id === id ? { ...item, ...fields } : item)), key);
  return (
    <div className="space-y-2">
      <Field label="Heading" hint="A small heading and a title above the picture. Off by default; click them on the page to write." inline>
        <Toggle checked={card.showHeading} onChange={(showHeading) => update((current) => (current.type === "showcase" ? { ...current, showHeading } : current))} />
      </Field>
      <p className="text-[11px] text-faint">Each name has its own picture. Scrolling the list on the page changes the picture.</p>
      {card.items.map((item, index) => (
        <div key={item.id} className="flex items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => pickMedia(`showcase:${item.id}`, "image")}
              title={item.media ? "Replace the photo" : "Add a photo"}
              className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.04] text-faint hover:border-gold/40"
            >
              {item.media ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
                <img src={thumbOf(item.media)} alt="" className="h-full w-full object-cover" />
              ) : (
                <ImagePlus size={15} />
              )}
            </button>
            {item.media && (
              <button
                type="button"
                title="Remove the photo"
                aria-label="Remove the photo"
                onClick={() => patch(item.id, { media: null })}
                className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
              >
                <X size={9} />
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <TextInput value={item.title} onChange={(title) => patch(item.id, { title }, `title:${item.id}`)} placeholder="Name" />
            <TextInput value={item.subtitle} onChange={(subtitle) => patch(item.id, { subtitle }, `sub:${item.id}`)} placeholder="A line about it" />
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <button type="button" title="Move up" disabled={index === 0} onClick={() => change((items) => move(items, index, index - 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowUp size={12} />
            </button>
            <button type="button" title="Remove this name" disabled={card.items.length <= 1} onClick={() => change((items) => items.filter((entry) => entry.id !== item.id))} className="text-faint hover:text-red-400 disabled:opacity-25">
              <X size={12} />
            </button>
            <button type="button" title="Move down" disabled={index === card.items.length - 1} onClick={() => change((items) => move(items, index, index + 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowDown size={12} />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => change((items) => [...items, { id: uid(), media: null, title: "New piece", subtitle: "" }])}
        className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline"
      >
        <Plus size={13} /> Add a name
      </button>
    </div>
  );
}

type StoriesCardData = Extract<LookbookCard, { type: "stories" }>;

/** A Stories card's settings and its stories, each a photo or a clip with a caption: add, reorder, remove. */
function StoriesItems({
  card,
  update,
  set,
  pickMedia,
}: {
  card: StoriesCardData;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  const change = (fn: (items: StoriesCardData["items"]) => StoriesCardData["items"], key?: string) =>
    update((current) => (current.type === "stories" ? { ...current, items: fn(current.items) } : current), key && `${card.id}:${key}`);
  const patch = (id: string, fields: Partial<StoriesCardData["items"][number]>, key?: string) =>
    change((items) => items.map((item) => (item.id === id ? { ...item, ...fields } : item)), key);
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Name" hint="At the top of every story, beside the logo. Empty shows the page's brand name.">
          <TextInput value={card.name} onChange={(name) => set({ name }, "name")} placeholder="The page's brand name" />
        </Field>
        <Field label="Label" hint="The small words beside the name, like Instagram's “2h” — “New”, “Bridal”, a date. Empty hides it.">
          <TextInput value={card.label} onChange={(label) => set({ label }, "label")} placeholder="New" />
        </Field>
        <Field label="Each photo" hint="How long a photo stays up before the next one. A clip plays to its end.">
          <Range value={card.seconds} min={2} max={15} onChange={(seconds) => set({ seconds }, "seconds")} format={(value) => `${value}s`} />
        </Field>
        <Field label="Size" hint="How big the story is on a computer. A phone always fits it to the screen.">
          <Segmented
            value={card.size}
            options={[
              { id: "s", label: "S", title: "Small" },
              { id: "m", label: "M", title: "Medium" },
              { id: "l", label: "L", title: "Large" },
            ]}
            onChange={(size) => set({ size })}
          />
        </Field>
        <Field label="Loop" hint="After the last story, start again from the first." inline>
          <Toggle checked={card.loop} onChange={(loop) => set({ loop })} />
        </Field>
        <Field label="Arrows" hint="Round back and next buttons at the sides. Tapping the left or right of a story works either way." inline>
          <Toggle checked={card.showArrows} onChange={(showArrows) => set({ showArrows })} />
        </Field>
        <Field label="Heading" hint="A small heading and a title above the stories. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <p className="text-[11px] text-faint">Each story is a photo or a clip. Type a caption here, or click it on the page.</p>
      {card.items.map((item, index) => (
        <div key={item.id} className="flex items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => pickMedia(`stories:${item.id}`, item.media?.kind ?? "image")}
              title={item.media ? "Replace" : "Add a photo"}
              className="flex h-14 w-[2.1rem] items-center justify-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.04] text-faint hover:border-gold/40"
            >
              {item.media && thumbOf(item.media) ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
                <img src={thumbOf(item.media)} alt="" className="h-full w-full object-cover" />
              ) : item.media?.kind === "video" ? (
                <Play size={13} />
              ) : (
                <ImagePlus size={14} />
              )}
            </button>
            {item.media && (
              <button
                type="button"
                title="Remove the picture"
                aria-label="Remove the picture"
                onClick={() => patch(item.id, { media: null })}
                className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
              >
                <X size={9} />
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <TextInput value={item.caption} onChange={(caption) => patch(item.id, { caption }, `caption:${item.id}`)} placeholder={`Caption for story ${index + 1}`} />
            <button
              type="button"
              onClick={() => pickMedia(`stories:${item.id}`, "video")}
              className="flex items-center gap-1 text-[11px] font-medium text-faint hover:text-cream"
            >
              <Play size={10} /> {item.media?.kind === "video" ? "Replace the clip" : "Use a clip"}
            </button>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <button type="button" title="Move up" disabled={index === 0} onClick={() => change((items) => move(items, index, index - 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowUp size={12} />
            </button>
            <button type="button" title="Remove this story" disabled={card.items.length <= 1} onClick={() => change((items) => items.filter((entry) => entry.id !== item.id))} className="text-faint hover:text-red-400 disabled:opacity-25">
              <X size={12} />
            </button>
            <button type="button" title="Move down" disabled={index === card.items.length - 1} onClick={() => change((items) => move(items, index, index + 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowDown size={12} />
            </button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <button type="button" onClick={() => pickMedia("stories:add", "image")} className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline">
          <Plus size={13} /> Add photos
        </button>
        <button type="button" onClick={() => pickMedia("stories:add", "video")} className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline">
          <Play size={12} /> Add a clip
        </button>
      </div>
    </div>
  );
}

type StackCardData = Extract<LookbookCard, { type: "stack" }>;

/** A Stack card's settings and its cards, each a photo with a line under the stack: add, reorder, remove. */
function StackItems({
  card,
  update,
  set,
  pickMedia,
}: {
  card: StackCardData;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  const change = (fn: (items: StackCardData["items"]) => StackCardData["items"], key?: string) =>
    update((current) => (current.type === "stack" ? { ...current, items: fn(current.items) } : current), key && `${card.id}:${key}`);
  const patch = (id: string, fields: Partial<StackCardData["items"][number]>, key?: string) =>
    change((items) => items.map((item) => (item.id === id ? { ...item, ...fields } : item)), key);
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Size" hint="How big the stack is on a computer. A phone always fits it to the screen.">
          <Segmented
            value={card.size}
            options={[
              { id: "s", label: "S", title: "Small" },
              { id: "m", label: "M", title: "Medium" },
              { id: "l", label: "L", title: "Large" },
            ]}
            onChange={(size) => set({ size })}
          />
        </Field>
        <Field label="Counter" hint="“03 / 08” under the stack: which card is in front, of how many." inline>
          <Toggle checked={card.showCount} onChange={(showCount) => set({ showCount })} />
        </Field>
        <Field label="Turn by itself" hint="Sends the front card to the back every few seconds, as well as on a tap. It waits while the pointer is over it." inline>
          <Toggle checked={card.autoplay} onChange={(autoplay) => set({ autoplay })} />
        </Field>
        {card.autoplay && (
          <Field label="Every">
            <Range value={card.seconds} min={2} max={10} onChange={(seconds) => set({ seconds }, "seconds")} format={(value) => `${value}s`} />
          </Field>
        )}
        <Field label="Heading" hint="A small heading and a title above the stack. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <p className="text-[11px] text-faint">A tap on the stack sends the front card to the back. Each card&apos;s line shows under the stack while it is in front.</p>
      {card.items.map((item, index) => (
        <div key={item.id} className="flex items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => pickMedia(`stack:${item.id}`, "image")}
              title={item.media ? "Replace the photo" : "Add a photo"}
              className="flex h-12 w-10 items-center justify-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.04] text-[11px] font-semibold text-faint hover:border-gold/40"
            >
              {item.media && thumbOf(item.media) ? (
                // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
                <img src={thumbOf(item.media)} alt="" className="h-full w-full object-cover" />
              ) : (
                String(index + 1).padStart(2, "0")
              )}
            </button>
            {item.media && (
              <button
                type="button"
                title="Remove the photo"
                aria-label="Remove the photo"
                onClick={() => patch(item.id, { media: null })}
                className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
              >
                <X size={9} />
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <TextInput value={item.caption} onChange={(caption) => patch(item.id, { caption }, `caption:${item.id}`)} placeholder={`Line for card ${index + 1}`} />
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <button type="button" title="Move up" disabled={index === 0} onClick={() => change((items) => move(items, index, index - 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowUp size={12} />
            </button>
            <button type="button" title="Remove this card" disabled={card.items.length <= 1} onClick={() => change((items) => items.filter((entry) => entry.id !== item.id))} className="text-faint hover:text-red-400 disabled:opacity-25">
              <X size={12} />
            </button>
            <button type="button" title="Move down" disabled={index === card.items.length - 1} onClick={() => change((items) => move(items, index, index + 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowDown size={12} />
            </button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => pickMedia("stack:add", "image")} className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline">
        <Plus size={13} /> Add photos
      </button>
    </div>
  );
}

type InfiniteCardData = Extract<LookbookCard, { type: "infinite" }>;

/** An Infinite gallery's settings and its photos. */
function InfiniteSettings({
  card,
  update,
  set,
  pickMedia,
}: {
  card: InfiniteCardData;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Drift" hint="When no one is moving through it, the world slowly drifts on by itself at this speed. Off keeps it still until someone scrolls or drags.">
          <Segmented
            value={card.speed}
            options={[
              { id: "off", label: "Off" },
              { id: "slow", label: "Slow" },
              { id: "medium", label: "Medium" },
              { id: "fast", label: "Fast" },
            ]}
            onChange={(speed) => set({ speed })}
          />
        </Field>
        <Field label="Height" hint="How much of the screen the world takes. Never all of it, so the page can still be scrolled past it.">
          <Segmented
            value={card.height}
            options={[
              { id: "s", label: "S", title: "About half the screen" },
              { id: "m", label: "M", title: "Most of the screen" },
              { id: "l", label: "L", title: "Nearly all the screen" },
            ]}
            onChange={(height) => set({ height })}
          />
        </Field>
        <Field label="Heading" hint="A small heading and a title above the field. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <Field label="Density" hint="How full the world is. A few photos repeat to fill it, each time somewhere else.">
        <Range value={card.density ?? 100} min={20} max={200} step={5} onChange={(density) => set({ density }, "density")} format={(value) => `${value}%`} />
      </Field>
      <Field label="Photo size" hint="How large the photos are.">
        <Range value={card.photoSize ?? 100} min={50} max={200} step={5} onChange={(photoSize) => set({ photoSize }, "photoSize")} format={(value) => `${value}%`} />
      </Field>
      <Field label="Depth" hint="How far into the distance photos show before they melt into the page. Less is a closer, calmer world; more shows a long way ahead.">
        <Range value={card.depth ?? 100} min={50} max={160} step={5} onChange={(depth) => set({ depth }, "depth")} format={(value) => `${value}%`} />
      </Field>
      <GalleryItems card={card} update={update} pickMedia={pickMedia} />
      <p className="text-[11px] text-faint">
        On the page: scroll to move ahead or back, drag (with either mouse button) to look left, right, up and down, and click a photo to fly up to it; click it again to open it full screen. On a phone: pinch, drag and tap. In the builder, click the card first, then scroll.
      </p>
    </div>
  );
}

type PassageCardData = Extract<LookbookCard, { type: "passage" }>;

/** A Passage gallery's settings and its photos, each with the name shown under it at the front. */
function PassageSettings({
  card,
  theme,
  update,
  set,
  pickMedia,
}: {
  card: PassageCardData;
  theme: ResolvedTheme;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  const change = (fn: (items: PassageCardData["items"]) => PassageCardData["items"], key?: string) =>
    update((current) => (current.type === "passage" ? { ...current, items: fn(current.items) } : current), key && `${card.id}:${key}`);
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Walk" hint="The pace the passage walks on at by itself, the photos passing by on either side. Off keeps it still until someone scrolls or drags; either way the wheel moves along it.">
          <Segmented
            value={card.speed}
            options={[
              { id: "off", label: "Off" },
              { id: "slow", label: "Slow" },
              { id: "medium", label: "Medium" },
              { id: "fast", label: "Fast" },
            ]}
            onChange={(speed) => set({ speed })}
          />
        </Field>
        <Field label="How many" hint="How many of the grid's cells hold a photo or a panel; the rest stay empty. A few photos repeat along the passage.">
          <Segmented
            value={card.amount}
            options={[
              { id: "few", label: "Few" },
              { id: "some", label: "Some" },
              { id: "many", label: "Many" },
            ]}
            onChange={(amount) => set({ amount })}
          />
        </Field>
        <Field label="Height" hint="How much of the screen the passage takes. Never all of it, so the page can still be scrolled past it.">
          <Segmented
            value={card.height}
            options={[
              { id: "s", label: "S", title: "About half the screen" },
              { id: "m", label: "M", title: "Most of the screen" },
              { id: "l", label: "L", title: "Nearly all the screen" },
            ]}
            onChange={(height) => set({ height })}
          />
        </Field>
        <Field label="Colour panels" hint="Panels of colour hung among the photos, as on a gallery's painted walls." inline>
          <Toggle checked={card.showTiles} onChange={(showTiles) => set({ showTiles })} />
        </Field>
        {card.showTiles && (
          <Field label="Panel colour">
            <ColorField
              value={card.tileColor}
              onChange={(tileColor) => set({ tileColor: tileColor ?? "#7B61F0" }, "tileColor")}
              swatches={["#7B61F0", theme.colors.accent, theme.colors.surface, "#C4A86A", "#111111"]}
            />
          </Field>
        )}
        <Field label="Heading" hint="A small heading and a title above the passage. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <p className="text-[11px] text-faint">
        Each photo&apos;s name shows under it when it is tapped and comes to the front. You can also click the name there, on the page, to write it.
      </p>
      {card.items.map((item, index) => (
        <div key={item.id} className="flex items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2">
          <button
            type="button"
            onClick={() => pickMedia(`passage:${item.id}`, "image")}
            title={item.media ? "Replace the photo" : "Add a photo"}
            className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.04] text-faint hover:border-gold/40"
          >
            {item.media ? (
              // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
              <img src={thumbOf(item.media)} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus size={14} />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <TextInput value={item.caption} onChange={(caption) => change((items) => items.map((entry) => (entry.id === item.id ? { ...entry, caption } : entry)), `caption:${item.id}`)} placeholder={`Name of photo ${index + 1}`} />
          </div>
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <button type="button" title="Move up" disabled={index === 0} onClick={() => change((items) => move(items, index, index - 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowUp size={12} />
            </button>
            <button type="button" title="Remove this photo" onClick={() => change((items) => items.filter((entry) => entry.id !== item.id))} className="text-faint hover:text-red-400">
              <X size={12} />
            </button>
            <button type="button" title="Move down" disabled={index === card.items.length - 1} onClick={() => change((items) => move(items, index, index + 1))} className="text-faint hover:text-cream disabled:opacity-25">
              <ArrowDown size={12} />
            </button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => pickMedia("passage:add", "image")} className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline">
        <Plus size={13} /> Add photos
      </button>
    </div>
  );
}

type OrbitCardData = Extract<LookbookCard, { type: "orbit" }>;

/** An Orbit's settings and its photos. */
function OrbitSettings({
  card,
  update,
  set,
  pickMedia,
}: {
  card: OrbitCardData;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Turning" hint="How fast the ring of cards goes round. It slows under the mouse, and stops while a card is brought forward.">
          <Segmented
            value={card.speed}
            options={[
              { id: "off", label: "Off" },
              { id: "slow", label: "Slow" },
              { id: "medium", label: "Medium" },
              { id: "fast", label: "Fast" },
            ]}
            onChange={(speed) => set({ speed })}
          />
        </Field>
        <Field label="Size" hint="How large the cards are on a computer. A phone always fits the ring to the screen.">
          <Segmented
            value={card.size}
            options={[
              { id: "s", label: "S", title: "Small" },
              { id: "m", label: "M", title: "Medium" },
              { id: "l", label: "L", title: "Large" },
            ]}
            onChange={(size) => set({ size })}
          />
        </Field>
        <Field label="Numbers" hint="“001”, “002”… in each card's corner." inline>
          <Toggle checked={card.showNumbers} onChange={(showNumbers) => set({ showNumbers })} />
        </Field>
        <Field label="Heading" hint="A small heading and a title above the ring. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <GalleryItems card={card} update={update} pickMedia={pickMedia} max={ORBIT_MAX_CARDS} />
      <p className="text-[11px] text-faint">
        Up to {ORBIT_MAX_CARDS} cards: more crowd the ring. The cards start as one pile and open out into the ring as it comes on screen. A tap brings a card forward, large, with the rest blurred behind; a second tap opens it full screen, and a tap anywhere else puts it back.
      </p>
    </div>
  );
}

type ReelCardData = Extract<LookbookCard, { type: "reel" }>;

/** An Elastic reel's settings and its photos. */
function ReelSettings({
  card,
  update,
  set,
  pickMedia,
}: {
  card: ReelCardData;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
  pickMedia: InspectorProps["pickMedia"];
}) {
  return (
    <div className="space-y-2.5">
      <div className={HALVES}>
        <Field label="Height" hint="How much of the screen the dock takes.">
          <Segmented
            value={card.height}
            options={[
              { id: "s", label: "S", title: "About half the screen" },
              { id: "m", label: "M", title: "Most of the screen" },
              { id: "l", label: "L", title: "Nearly all the screen" },
            ]}
            onChange={(height) => set({ height })}
          />
        </Field>
        <Field label="Names" hint="Each photo's name and its place (“03 / 08”) under the slice that is open." inline>
          <Toggle checked={card.showCaptions} onChange={(showCaptions) => set({ showCaptions })} />
        </Field>
        <Field label="Heading" hint="A small heading and a title above the dock. Click them on the page to write." inline>
          <Toggle checked={card.showHeading} onChange={(showHeading) => set({ showHeading })} />
        </Field>
      </div>
      <Field label="Swell" hint="How wide the open slice grows, and how far the neighbours give way. More opens the picture wider; less keeps the row even.">
        <Range value={card.swell ?? 100} min={40} max={180} step={5} onChange={(swell) => set({ swell }, "swell")} format={(value) => `${value}%`} />
      </Field>
      <GalleryItems card={card} update={update} pickMedia={pickMedia} />
      <p className="text-[11px] text-faint">
        On the page: move along the row and the slice under the pointer swells open into its whole picture, the others giving way. On a phone, tap a slice or drag along the row; a second tap opens it full screen.
      </p>
    </div>
  );
}

/** The photos of a Gallery, an Infinite gallery, an Orbit or an Elastic reel, as small tiles: tap one to see it large, move, replace or remove it. */
function GalleryItems({
  card,
  update,
  pickMedia,
  max,
}: {
  card: Extract<LookbookCard, { type: "gallery" | "infinite" | "orbit" | "reel" }>;
  update: InspectorProps["update"];
  pickMedia: InspectorProps["pickMedia"];
  /** The most photos the card shows. Past it, the add tile goes and any extra photos are marked as not shown. */
  max?: number;
}) {
  const items = card.items;
  const type = card.type;
  const photoCount = items.filter((item) => item.media).length;
  const full = max !== undefined && photoCount >= max;
  // The photos past the limit, which the page leaves out: the first `max` photos are the ones shown.
  const hidden = new Set(max === undefined ? [] : items.filter((item) => item.media).slice(max).map((item) => item.id));
  // Which photo is open in the large preview, by id so it follows the photo when it's moved.
  const [previewId, setPreviewId] = useState<string | null>(null);
  const changeItems = (fn: (list: typeof items) => typeof items) =>
    update((current) =>
      (current.type === "gallery" || current.type === "infinite" || current.type === "orbit" || current.type === "reel") && current.type === type
        ? { ...current, items: fn(current.items) }
        : current
    );
  const moveItem = (index: number, by: -1 | 1) => changeItems((list) => move(list, index, index + by));
  const remove = (id: string) => changeItems((list) => list.filter((item) => item.id !== id));
  const previewIndex = items.findIndex((item) => item.id === previewId && item.media);
  return (
    <Field label={max === undefined ? `Photos (${photoCount})` : `Photos (${photoCount} of ${max})`} hint="Tap a photo to see it large, move it or replace it.">
      {/* Small tiles, the same size on every device: tap one to preview it. */}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {items.map((item) => (
          <div key={item.id} className={cn("relative h-12 w-12 shrink-0", hidden.has(item.id) && "opacity-35")}>
            {item.media ? (
              <button
                type="button"
                onClick={() => setPreviewId(item.id)}
                title={hidden.has(item.id) ? `Not shown: this card holds ${max} photos` : "Tap to preview"}
                className="h-full w-full overflow-hidden rounded-md border border-white/[0.08] bg-white/[0.04] hover:border-gold/40"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail */}
                <img src={thumbOf(item.media)} alt="" className="h-full w-full object-cover" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => pickMedia(`${type}:${item.id}`, "image")}
                title="Add a photo here"
                className="flex h-full w-full items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-faint hover:text-cream"
              >
                <ImagePlus size={14} />
              </button>
            )}
            {/* Always at the picture's top right, as on every other picture. */}
            <button
              type="button"
              title="Remove"
              aria-label="Remove"
              onClick={() => remove(item.id)}
              className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
            >
              <X size={9} />
            </button>
          </div>
        ))}
        {!full && (
          <button
            type="button"
            onClick={() => pickMedia(`${type}:add`, "image")}
            className="flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-gold/40 text-[10px] font-medium text-gold hover:bg-gold/[0.06]"
          >
            <Plus size={14} /> Add
          </button>
        )}
      </div>
      {hidden.size > 0 && (
        <p className="pt-1 text-[11px] text-amber-300/90">
          Only the first {max} show on the page. Remove {hidden.size === 1 ? "one" : hidden.size}, or move the ones you want to the front.
        </p>
      )}
      {previewIndex >= 0 && (
        <PhotoPreview
          items={items}
          index={previewIndex}
          onIndex={(index) => setPreviewId(items[index]?.id ?? null)}
          onMove={(by) => moveItem(previewIndex, by)}
          onReplace={() => pickMedia(`${type}:${items[previewIndex].id}`, "image")}
          onRemove={() => {
            // Step to a neighbour, so the preview stays open on the next photo.
            const next = items.filter((item) => item.media && item.id !== items[previewIndex].id);
            remove(items[previewIndex].id);
            setPreviewId(next.length ? next[Math.min(previewIndex, next.length - 1)].id : null);
          }}
          onClose={() => setPreviewId(null)}
        />
      )}
    </Field>
  );
}

/** A gallery photo shown large, with the photos either side a tap away and the edits that need to see the photo. */
function PhotoPreview({
  items,
  index,
  onIndex,
  onMove,
  onReplace,
  onRemove,
  onClose,
}: {
  items: Extract<LookbookCard, { type: "gallery" }>["items"];
  index: number;
  onIndex: (index: number) => void;
  onMove: (by: -1 | 1) => void;
  onReplace: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useEscapeKey(onClose);
  // Only photos are browsed; empty slots are skipped.
  const withPhotos = items.map((item, i) => ({ item, i })).filter(({ item }) => item.media);
  const position = withPhotos.findIndex(({ i }) => i === index);
  const step = (by: -1 | 1) => {
    const target = withPhotos[position + by];
    if (target) onIndex(target.i);
  };
  const media = items[index].media!;
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-black/85 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-label="Photo preview">
      <div className="flex shrink-0 items-center justify-between px-3 py-2 text-white" onClick={(event) => event.stopPropagation()}>
        <span className="text-[12px] tabular-nums text-white/70">
          {position + 1} / {withPhotos.length}
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10">
          <X size={16} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-12">
        {/* eslint-disable-next-line @next/next/no-img-element -- the photo itself, shown large */}
        <img src={media.url} alt="" className="max-h-full max-w-full rounded-md object-contain" onClick={(event) => event.stopPropagation()} />
        <button
          type="button"
          aria-label="Previous photo"
          disabled={position <= 0}
          onClick={(event) => {
            event.stopPropagation();
            step(-1);
          }}
          className="absolute left-2 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25"
        >
          <ArrowLeft size={16} />
        </button>
        <button
          type="button"
          aria-label="Next photo"
          disabled={position >= withPhotos.length - 1}
          onClick={(event) => {
            event.stopPropagation();
            step(1);
          }}
          className="absolute right-2 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-25"
        >
          <ArrowRight size={16} />
        </button>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 px-3 py-3" onClick={(event) => event.stopPropagation()}>
        <PreviewAction icon={<ArrowLeft size={13} />} label="Move earlier" disabled={index === 0} onClick={() => onMove(-1)} />
        <PreviewAction icon={<ArrowRight size={13} />} label="Move later" disabled={index === items.length - 1} onClick={() => onMove(1)} />
        <PreviewAction icon={<RefreshCw size={13} />} label="Replace" onClick={onReplace} />
        <PreviewAction icon={<X size={13} />} label="Remove" danger onClick={onRemove} />
      </div>
    </div>,
    document.body
  );
}

function PreviewAction({ icon, label, onClick, disabled, danger }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-30",
        danger && "hover:border-red-400/60 hover:bg-red-500/20"
      )}
    >
      {icon} {label}
    </button>
  );
}

const CONTACT_KINDS: { id: ContactKind; label: string; icon: ReactNode }[] = [
  { id: "whatsapp", label: "WhatsApp", icon: <WhatsAppIcon /> },
  { id: "phone", label: "Phone call", icon: <Phone /> },
  { id: "email", label: "Email", icon: <Mail /> },
  { id: "link", label: "Web link", icon: <Link2 /> },
];

const VALUE_HINTS: Record<ContactKind, { label: string; placeholder: string }> = {
  whatsapp: { label: "WhatsApp number, with country code", placeholder: "+91 98765 43210" },
  phone: { label: "Phone number", placeholder: "+91 98765 43210" },
  email: { label: "Email address", placeholder: "hello@yourbrand.com" },
  link: { label: "Web address", placeholder: "https://yourbrand.com" },
};

function ContactButtons({
  card,
  update,
  set,
}: {
  card: Extract<LookbookCard, { type: "contact" }>;
  update: InspectorProps["update"];
  set: (patch: Partial<LookbookCard>, key?: string) => void;
}) {
  const setButton = (id: string, patch: Partial<ContactButton>, key?: string) =>
    update(
      (current) => (current.type === "contact" ? { ...current, buttons: current.buttons.map((button) => (button.id === id ? { ...button, ...patch } : button)) } : current),
      key && `${card.id}:button:${id}:${key}`
    );
  const remove = (id: string) =>
    update((current) => (current.type === "contact" ? { ...current, buttons: current.buttons.filter((button) => button.id !== id) } : current));
  const add = () =>
    update((current) =>
      current.type === "contact"
        ? { ...current, buttons: [...current.buttons, { id: uid(), kind: "phone", label: "Call us", value: "", message: "" }] }
        : current
    );

  return (
    <>
      {card.buttons.map((button, index) => (
        <div key={button.id} className="space-y-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-faint">{index === 0 ? "Main button" : `Button ${index + 1}`}</span>
            <div className="ml-auto w-32">
              <Select label="Button type" value={button.kind} options={CONTACT_KINDS} onChange={(kind) => setButton(button.id, { kind })} />
            </div>
            <button type="button" title="Remove button" onClick={() => remove(button.id)} className="text-faint hover:text-red-400">
              <X size={14} />
            </button>
          </div>
          <TextInput value={button.label} onChange={(label) => setButton(button.id, { label }, "label")} placeholder="Button words" />
          <div className="space-y-1">
            <p className="text-[11px] text-faint">{VALUE_HINTS[button.kind].label}</p>
            <TextInput value={button.value} onChange={(value) => setButton(button.id, { value }, "value")} placeholder={VALUE_HINTS[button.kind].placeholder} type={button.kind === "email" ? "email" : "text"} />
          </div>
          {(button.kind === "whatsapp" || button.kind === "email") && (
            <div className="space-y-1">
              <p className="text-[11px] text-faint">Message it starts with</p>
              <TextArea value={button.message} onChange={(message) => setButton(button.id, { message }, "message")} rows={2} />
            </div>
          )}
        </div>
      ))}
      <button type="button" onClick={add} className="flex items-center gap-1 text-[12px] font-medium text-gold hover:underline">
        <Plus size={13} /> Add a button
      </button>
      <Field label="Keep the main button floating" hint="A WhatsApp-style button stays at the bottom of the screen as clients scroll." inline>
        <Toggle checked={card.floating} onChange={(floating) => set({ floating })} />
      </Field>
    </>
  );
}
