"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ImagePlus } from "lucide-react";
import type { ReelCard as ReelCardType, StoriesFrameSize } from "@/lib/lookbook/types";
import { useEditable, useRender } from "../context";
import { Txt } from "../EditableText";
import { MediaView } from "../MediaView";
import { CardFrame, Eyebrow, Title, cardRadius, justifyFor } from "../parts";

/** The dock's height as a share of one screen, and the least it may be. Never the whole screen, so the page scrolls past. */
const HEIGHTS: Record<StoriesFrameSize, { share: number; min: string }> = { s: { share: 0.5, min: "18rem" }, m: { share: 0.66, min: "22rem" }, l: { share: 0.82, min: "26rem" } };
/** How far a slice swells: the open slice is up to 1 + SWELL times as wide as one far from the pointer (at a swell of 100%). */
const SWELL = 6;
/** How wide the swell's falloff is, in slices, at a swell of 100%. */
const REACH = 0.8;
/** At rest (nothing near) the middle slice is barely open, as a hint of what the pointer will do. */
const REST = 0.28;
/** How quickly the dock catches up with the pointer, per second: a soft, springy follow. */
const RATE = 11;
/** Space between slices, in px. */
const GAP = 8;
/** How much shorter the slices far from the open one are, as a share of the dock's height, for each look. */
const DROP = { dock: 0.1, fan: 0.34 } as const;
const SLICE_SHADOW = "0 14px 30px -16px rgba(0, 0, 0, 0.35), 0 2px 6px rgba(0, 0, 0, 0.06)";
const SLICE_FACE = "#ffffff";

const pad2 = (value: number) => String(value).padStart(2, "0");

/** A click on a button or on words being edited belongs to them, not to the dock. */
function onControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, [contenteditable='true']"));
}

type Live = { count: number; swell: number; drop: number; still: boolean };

/**
 * A dock of photo slices. The slices are page elements whose widths (and a little of their heights)
 * are worked out every frame from how near each is to the pointer: a smooth falloff around it, so the
 * slice under it swells open into most of its picture and its neighbours give way, then the row
 * settles back as the pointer leaves. The pointer's place is eased, so the swell glides along the row
 * rather than jumping from slice to slice.
 */
export function ReelCard({ card }: { card: ReelCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, editor, openZoom } = useRender();
  const editable = useEditable();
  // The public page shows only slices with a picture; the builder shows every one, to fill in.
  const items = useMemo(() => (mode === "public" ? card.items.filter((item) => item.media) : card.items), [mode, card.items]);
  const count = items.length;
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  /** Which slice is open (nearest the swell), for its name; and whether the swell is up at all. */
  const [open, setOpen] = useState(0);

  const interactive = mode !== "thumbnail";
  const zoomable = mode === "public" || mode === "preview";
  const still = !interactive || reduceMotion;
  const radius = cardRadius(card.style, theme);
  const look = card.style.variant === "fan" ? "fan" : "dock";
  const tall = HEIGHTS[card.height] ?? HEIGHTS.m;

  const live = useRef<Live>({ count, swell: 1, drop: DROP.dock, still });
  /** The loop's own state: where the swell is (as a slice number), how strongly, and where it is heading. */
  const engine = useRef({ f: 0, s: REST, toF: 0, toS: REST, touchedAt: 0, width: 0, height: 0, shown: -1, kick: () => {} });

  useLayoutEffect(() => {
    live.current = { count, swell: Math.max(0.4, (card.swell ?? 100) / 100), drop: DROP[look], still };
    engine.current.kick();
  });

  useEffect(() => {
    if (!stage) return;
    const state = engine.current;
    let frame = 0;
    let last = 0;
    let visible = true;

    const tick = (now: number) => {
      frame = 0;
      const s = live.current;
      const slices = stage.querySelectorAll<HTMLElement>("[data-reel-slice]");
      const n = slices.length;
      if (!n || !state.width) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const ease = s.still ? 1 : 1 - Math.exp(-RATE * dt);
      state.f += (state.toF - state.f) * ease;
      state.s += (state.toS - state.s) * ease;
      const sigma = REACH * s.swell;
      const strength = SWELL * s.swell;
      const room = state.width - GAP * (n - 1);
      const bumps: number[] = [];
      let total = 0;
      for (let i = 0; i < n; i += 1) {
        const d = i - state.f;
        const bump = Math.exp(-(d * d) / (2 * sigma * sigma));
        bumps.push(bump);
        total += 1 + strength * state.s * bump;
      }
      for (let i = 0; i < n; i += 1) {
        const w = (room * (1 + strength * state.s * bumps[i])) / total;
        const h = state.height * (1 - s.drop * (1 - bumps[i]) * Math.min(1, state.s * 2.2));
        slices[i].style.width = `${w.toFixed(2)}px`;
        slices[i].style.height = `${h.toFixed(2)}px`;
      }
      // The name shown is the open slice's: only when it changes does the page re-render.
      const nearest = Math.max(0, Math.min(n - 1, Math.round(state.f)));
      if (nearest !== state.shown) {
        state.shown = nearest;
        setOpen(nearest);
      }
      const settling = Math.abs(state.toF - state.f) > 0.002 || Math.abs(state.toS - state.s) > 0.002;
      if (visible && settling) frame = requestAnimationFrame(tick);
      else last = 0;
    };

    const kick = () => {
      if (!frame && visible) frame = requestAnimationFrame(tick);
    };
    state.kick = kick;

    const resize = new ResizeObserver(([entry]) => {
      state.width = Math.round(entry.contentRect.width);
      state.height = Math.round(entry.contentRect.height);
      // Placed at once on every resize, not eased: a new size is not something to glide to.
      tick(performance.now());
    });
    resize.observe(stage);

    const sight =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              visible = entry.isIntersecting;
              if (visible) kick();
              else if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
                last = 0;
              }
            },
            { root: scrollRoot?.current ?? null, threshold: 0 }
          );
    sight?.observe(stage);
    state.toF = (Math.max(1, live.current.count) - 1) / 2;
    state.f = state.toF;
    tick(performance.now());
    kick();
    return () => {
      resize.disconnect();
      sight?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      state.kick = () => {};
    };
  }, [stage, scrollRoot]);

  /** The swell goes to a slice number (or stays where it is), at this strength. */
  const aim = (to: number | null, strength: number) => {
    const state = engine.current;
    if (to !== null) state.toF = Math.max(0, Math.min(count - 1, to));
    state.toS = strength;
    state.kick();
  };
  /** The swell comes to rest: strength back to the hint, and the open slice back to the middle. */
  const rest = () => aim((count - 1) / 2, REST);
  /** Where along the row a pointer is, as a slice number (slices as if all were the same width). */
  const place = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return ((event.clientX - box.left) / Math.max(1, box.width)) * count - 0.5;
  };

  if (mode === "public" && count === 0) return null;

  const zoomItems = items.flatMap((item) => (item.media ? [{ media: item.media, caption: item.caption }] : []));
  const addPhotos = (slot: `reel:${string}`) => {
    editor?.select(card.id);
    editor?.pickMedia({ cardId: card.id, slot, kind: "image" });
  };
  const openFull = (index: number) => {
    const item = items[index];
    if (zoomable && item?.media) openZoom(zoomItems, Math.max(0, zoomItems.findIndex((entry) => entry.media === item.media)));
  };
  const onSliceClick = (event: MouseEvent<HTMLElement>, index: number) => {
    if (!interactive || onControl(event.target)) return;
    event.stopPropagation();
    const state = engine.current;
    // A touch screen has no hover: the first tap swells the slice, the second opens it.
    const swollen = state.s > 0.6 && Math.abs(state.toF - index) < 0.5;
    if ((event.nativeEvent as PointerEvent).pointerType === "touch" && !swollen) aim(index, 1);
    else openFull(index);
  };
  const onSliceKey = (event: KeyboardEvent<HTMLElement>, index: number) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    openFull(index);
  };

  const current = items[Math.min(open, count - 1)] ?? null;

  return (
    <CardFrame card={card}>
      {card.showHeading && (
        <div className="mb-4 flex flex-col gap-2 @2xl:mb-6" style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align }}>
          <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
          <Title value={card.title} path={["title"]} placeholder="Reel title" />
        </div>
      )}

      <div
        ref={setStage}
        role="group"
        aria-label="Photo slices: move along them to open one"
        className="relative flex w-full select-none items-center"
        // Slides sideways on a touch screen; a plain swipe up or down still scrolls the page.
        style={{ height: `calc(var(--lb-screen) * ${tall.share})`, minHeight: tall.min, gap: GAP, touchAction: "pan-y", isolation: "isolate" }}
        onPointerMove={(event) => interactive && aim(place(event), 1)}
        onPointerDown={(event) => interactive && event.pointerType === "touch" && aim(place(event), 1)}
        onPointerLeave={(event) => interactive && event.pointerType !== "touch" && rest()}
      >
        {items.map((item, index) => {
          const label = item.media ? `Photo ${index + 1} of ${count}${item.caption ? `: ${item.caption}` : ""}` : `Slice ${index + 1}, no photo yet`;
          return (
            <div
              key={item.id}
              data-reel-slice=""
              role="button"
              tabIndex={interactive ? 0 : -1}
              aria-label={label}
              onClick={(event) => onSliceClick(event, index)}
              onKeyDown={(event) => onSliceKey(event, index)}
              onFocus={() => interactive && aim(index, 1)}
              onBlur={() => interactive && rest()}
              className="relative shrink-0 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[rgba(120,120,120,0.55)]"
              style={{
                // The first frame, before the loop has placed them: equal slices.
                width: `calc((100% - ${GAP * (count - 1)}px) / ${Math.max(1, count)})`,
                height: "100%",
                borderRadius: radius,
                background: SLICE_FACE,
                boxShadow: SLICE_SHADOW,
                cursor: interactive && zoomable ? "zoom-in" : undefined,
              }}
            >
              {item.media ? (
                <MediaView
                  media={item.media}
                  slot={`reel:${item.id}`}
                  kind={item.media.kind}
                  fit={card.style.fit}
                  aspect="auto"
                  layout="cover"
                  sizes="(min-width: 768px) 40vw, 80vw"
                  label="Add a photo"
                />
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (editable && editor) addPhotos(`reel:${item.id}`);
                  }}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[11px] font-medium"
                  style={{ background: SLICE_FACE, color: "#8a8580", fontFamily: "var(--font-inter), system-ui, sans-serif" }}
                >
                  <ImagePlus size={15} />
                  <span className="hidden @md:inline">{editable ? "Add" : ""}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {card.showCaptions && current && (
        <div className="mt-4 flex flex-col items-center gap-1 text-center">
          <Txt
            value={current.caption}
            path={["items", current.id, "caption"]}
            placeholder="Name of this photo"
            as="p"
            className="text-[0.95rem] font-semibold leading-snug"
            style={{ color: "var(--lb-h)" }}
          />
          {count > 1 && (
            <p className="lb-ui text-[0.72rem] tabular-nums tracking-[0.12em]" style={{ color: "var(--lb-m)" }}>
              {pad2(Math.min(open, count - 1) + 1)} / {pad2(count)}
            </p>
          )}
        </div>
      )}

      {editable && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              addPhotos("reel:add");
            }}
            className="lb-ui flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
            style={{ background: "rgba(255, 255, 255, 0.94)", color: "#1a1a1a", boxShadow: "0 6px 20px -8px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.06)" }}
          >
            <ImagePlus size={13} />
            Add photos
          </button>
        </div>
      )}
    </CardFrame>
  );
}
