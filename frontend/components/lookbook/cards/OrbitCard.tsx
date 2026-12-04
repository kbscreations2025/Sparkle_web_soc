"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ImagePlus } from "lucide-react";
import { aspectRatio } from "@/lib/lookbook/media";
import { ORBIT_MAX_CARDS, type OrbitCard as OrbitCardType, type StoriesFrameSize } from "@/lib/lookbook/types";
import { useEditable, useRender } from "../context";
import { MediaView } from "../MediaView";
import { CardFrame, Eyebrow, Title, cardRadius, justifyFor } from "../parts";

/** A card's width on a computer at each size, in rem. A phone fits the ring to the screen instead. */
const SIZES = { s: 8.5, m: 10.5, l: 12.5 } as const;
/** Seconds the ring takes to go once round; 0 holds it still. */
const TURN_SECONDS = { off: 0, slow: 60, medium: 36, fast: 20 } as const;
/** The pile shows this long once on screen before it opens out, in ms. */
const SPREAD_DELAY = 600;
/** How long the pile takes to open out into the ring, in ms. */
const SPREAD_MS = 1400;
/** A tapped card comes forward at this size. */
const OPEN_SCALE = 1.9;
/** How quickly a card catches up with where it is going, per second: a soft, springy follow. */
const RATE = 9;
/** Under the mouse, the ring slows to this share of its speed, so a card can be caught. */
const HOVER_SPEED = 0.25;
/** The cards are white whatever the page, so a product shot on white sits on them seamlessly. */
const CARD_FACE = "#ffffff";
const CARD_SHADOW = "0 14px 32px -14px rgba(0, 0, 0, 0.3), 0 2px 6px rgba(0, 0, 0, 0.06)";
const OPEN_SHADOW = "0 34px 80px -26px rgba(0, 0, 0, 0.45), 0 4px 14px rgba(0, 0, 0, 0.1)";
const NUMBER_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.35), 0 0 10px rgba(0, 0, 0, 0.2)";

const pad3 = (value: number) => String(value).padStart(3, "0");
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

type Geometry = { height: number; cardW: number; cardH: number; radius: number };

/** On a narrow screen a card stays at least this share of the width: the ring runs off the edges rather than shrinking to fit. */
const PHONE_CARD_SHARE = 0.44;

/**
 * The ring's size for the room there is: the cards as large as the chosen size allows, and the ring
 * wide enough that neighbours overlap by about half a card, as in a hand of cards spread round. On a
 * phone the cards keep a good size and the ring is cut by the screen's edges, as the design intends.
 */
function geometryOf(width: number, count: number, ratio: number, size: StoriesFrameSize): Geometry {
  const n = Math.max(1, count);
  // The ring's radius, in card widths: wide enough to leave a small opening in the middle.
  const ring = n === 1 ? 0 : Math.max(0.95, (n * 0.55) / (2 * Math.PI));
  const cap = (SIZES[size] ?? SIZES.m) * 16;
  const fits = width / (2 * ring + 1.1);
  const cardW = Math.max(60, Math.min(cap, Math.max(fits, width * PHONE_CARD_SHARE)));
  const cardH = cardW / ratio;
  const pad = cardH * 0.14;
  // Tall enough for the ring, and for a card brought forward.
  const height = Math.max(2 * ring * cardW + cardH, OPEN_SCALE * cardH) + 2 * pad;
  return { height, cardW, cardH, radius: ring * cardW };
}

/** A click on a button or on words being edited belongs to them, not to the cards. */
function onControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, [contenteditable='true']"));
}

type Motion = { x: number; y: number; s: number; r: number };
type Live = { count: number; geometry: Geometry; open: number | null; turnSeconds: number; wheel: boolean; still: boolean };

/**
 * Photo cards that start as one neat pile and open out into a ring, which then turns slowly round
 * and round, each card overlapping the one before it. A tap on a card brings it to the middle, large,
 * with the rest of the ring held still and blurred behind it; a tap on it again opens it full screen,
 * and a tap anywhere else (or Escape) puts it back and the ring turns on.
 *
 * The cards are page elements, moved every frame by one loop: where each card is heading is worked
 * out from the ring's turn, the pile's opening and which card is forward, and each card follows with
 * a soft, springy ease, so every change of plan (a tap, a resize, a new photo) is smooth.
 */
export function OrbitCard({ card }: { card: OrbitCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, editor, openZoom } = useRender();
  const editable = useEditable();
  // The public page shows only cards with a picture; the builder shows every one, to fill in. Never
  // more than ORBIT_MAX_CARDS: a crowded ring loses its shape.
  const items = useMemo(
    () => (mode === "public" ? card.items.filter((item) => item.media) : card.items).slice(0, ORBIT_MAX_CARDS),
    [mode, card.items]
  );
  const count = items.length;
  const [open, setOpen] = useState<number | null>(null);
  const openIndex = open !== null && open < count ? open : null;
  const [width, setWidth] = useState(0);
  // The element itself, not a ref: the card frame can swap it for a new one without this card
  // remounting (the builder re-keys a card's entrance when going to Preview), and the loop must follow.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);

  const interactive = mode !== "thumbnail";
  const zoomable = mode === "public" || mode === "preview";
  const still = !interactive || reduceMotion;
  const radius = cardRadius(card.style, theme);
  const ratio = aspectRatio(card.style.aspect) ?? 0.8;
  const geometry = useMemo(() => geometryOf(width || 720, count, ratio, card.size), [width, count, ratio, card.size]);

  /** What the loop works from, kept current after every render. */
  const live = useRef<Live>({ count, geometry, open: null, turnSeconds: 0, wheel: false, still });
  /** The loop's own state: the ring's turn, the pile's opening, each card's motion, the card under the mouse. */
  const engine = useRef({ angle: 0, slow: 1, spreadAt: null as number | null, hover: null as number | null, motion: [] as Motion[], kick: () => {} });

  useLayoutEffect(() => {
    live.current = {
      count,
      geometry,
      open: openIndex,
      turnSeconds: TURN_SECONDS[card.speed] ?? TURN_SECONDS.medium,
      wheel: card.style.variant === "wheel",
      still,
    };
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
      const cards = stage.querySelectorAll<HTMLElement>("[data-orbit-card]");
      const n = cards.length;
      if (!n) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;

      // The pile opening out into the ring: a moment after it comes on screen, over SPREAD_MS.
      const progress = s.still ? 1 : state.spreadAt === null ? 0 : Math.min(1, Math.max(0, (now - state.spreadAt) / SPREAD_MS));
      const spread = easeInOut(progress);
      const turning = !s.still && s.turnSeconds > 0 && s.open === null && visible && progress > 0;
      state.slow += ((state.hover !== null ? HOVER_SPEED : 1) - state.slow) * Math.min(1, dt * 4);
      // It swirls a little faster while opening out, settling to its steady speed.
      if (turning) state.angle += ((2 * Math.PI) / s.turnSeconds) * state.slow * (1 + 2.5 * (1 - spread)) * dt;

      const ease = s.still ? 1 : 1 - Math.exp(-RATE * dt);
      let settling = false;
      for (let i = 0; i < n; i += 1) {
        // A new card starts in the pile, so it flies out to its place in the ring.
        const depth = n - 1 - i;
        const m = (state.motion[i] ??= { x: depth * 0.6, y: depth * 0.9, s: 1, r: 0 });
        let tx = 0;
        let ty = 0;
        let ts = 1;
        let tr = 0;
        if (s.open === i) {
          ts = OPEN_SCALE;
          // Upright again by the shortest way round, not by unwinding every turn it has made.
          tr = Math.round(m.r / 360) * 360;
        } else if (n > 1) {
          const angle = state.angle + (i / n) * 2 * Math.PI - Math.PI / 2;
          tx = Math.cos(angle) * s.geometry.radius * spread + (1 - spread) * depth * 0.6;
          ty = Math.sin(angle) * s.geometry.radius * spread + (1 - spread) * depth * 0.9;
          ts = state.hover === i && s.open === null ? 1.045 : 1;
          tr = s.wheel ? ((angle + Math.PI / 2) * 180 * spread) / Math.PI : 0;
        }
        m.x += (tx - m.x) * ease;
        m.y += (ty - m.y) * ease;
        m.s += (ts - m.s) * ease;
        m.r += (tr - m.r) * ease;
        if (Math.abs(tx - m.x) + Math.abs(ty - m.y) > 0.2 || Math.abs(ts - m.s) > 0.002 || Math.abs(tr - m.r) > 0.1) settling = true;
        cards[i].style.transform = `translate(${m.x.toFixed(2)}px, ${m.y.toFixed(2)}px) rotate(${m.r.toFixed(2)}deg) scale(${m.s.toFixed(4)})`;
      }
      const waiting = !s.still && (state.spreadAt === null ? false : progress < 1);
      if (visible && (turning || settling || waiting)) frame = requestAnimationFrame(tick);
      else last = 0;
    };

    const kick = () => {
      if (!frame && visible) frame = requestAnimationFrame(tick);
    };
    state.kick = kick;

    const resize = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      setWidth((current) => (Math.abs(current - next) >= 1 ? next : current));
    });
    resize.observe(stage);

    // The pile opens out once it is on screen, so the opening is seen; it turns only while on screen.
    const sight =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              visible = entry.isIntersecting;
              if (visible && state.spreadAt === null) state.spreadAt = performance.now() + SPREAD_DELAY;
              if (visible) kick();
              else if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
                last = 0;
              }
            },
            { root: scrollRoot?.current ?? null, threshold: 0.25 }
          );
    sight?.observe(stage);
    if (!sight && state.spreadAt === null) state.spreadAt = performance.now() + SPREAD_DELAY;
    // Placed at once (a template card, a still page), without waiting for a frame.
    tick(performance.now());
    kick();
    return () => {
      resize.disconnect();
      sight?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      state.kick = () => {};
    };
  }, [stage, scrollRoot]);

  if (mode === "public" && count === 0) return null;

  const zoomItems = items.flatMap((item) => (item.media ? [{ media: item.media, caption: item.caption }] : []));
  const activate = (index: number) => {
    if (openIndex === index) {
      const item = items[index];
      // Forward already: a second tap opens it full screen (on the page), or puts it back (in the builder).
      if (zoomable && item.media) openZoom(zoomItems, Math.max(0, zoomItems.findIndex((entry) => entry.media === item.media)));
      else setOpen(null);
      return;
    }
    // A tap on one of the blurred cards behind just puts the forward one back.
    setOpen(openIndex === null ? index : null);
  };
  const onCardClick = (event: MouseEvent<HTMLDivElement>, index: number) => {
    if (!interactive || onControl(event.target)) return;
    event.stopPropagation();
    activate(index);
  };
  const onCardKey = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    activate(index);
  };
  const hover = (index: number | null) => {
    engine.current.hover = index;
    engine.current.kick();
  };
  const addPhotos = (slot: `orbit:${string}`) => {
    editor?.select(card.id);
    editor?.pickMedia({ cardId: card.id, slot, kind: "image" });
  };

  const transitions = reduceMotion ? undefined : "filter 420ms ease, opacity 420ms ease, box-shadow 420ms ease";

  return (
    <CardFrame card={card}>
      {card.showHeading && (
        <div className="mb-4 flex flex-col gap-2 @2xl:mb-6" style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align }}>
          <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
          <Title value={card.title} path={["title"]} placeholder="Orbit title" />
        </div>
      )}

      <div
        ref={setStage}
        className="relative w-full select-none"
        // Its own stacking context: the cards' layering stays inside the ring, never over the page's dialogs.
        style={{ height: geometry.height, isolation: "isolate" }}
        onClick={(event) => {
          if (event.target === event.currentTarget && openIndex !== null) setOpen(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && openIndex !== null) {
            event.preventDefault();
            setOpen(null);
          }
        }}
      >
        {items.map((item, index) => {
          const forward = openIndex === index;
          const behind = openIndex !== null && !forward;
          const label = item.media ? `Photo ${index + 1} of ${count}` : `Card ${index + 1}, no photo yet`;
          return (
            <div
              key={item.id}
              data-orbit-card=""
              role="button"
              tabIndex={interactive ? 0 : -1}
              aria-label={forward ? `${label}. ${zoomable ? "Open it full screen" : "Put it back"}` : `${label}. Bring it forward`}
              aria-pressed={forward}
              onClick={(event) => onCardClick(event, index)}
              onKeyDown={(event) => onCardKey(event, index)}
              onPointerEnter={(event) => event.pointerType === "mouse" && hover(index)}
              onPointerLeave={(event) => event.pointerType === "mouse" && engine.current.hover === index && hover(null)}
              className="absolute left-1/2 top-1/2 overflow-hidden outline-none will-change-transform focus-visible:ring-2 focus-visible:ring-[rgba(120,120,120,0.55)]"
              style={{
                width: geometry.cardW,
                height: geometry.cardH,
                marginLeft: -geometry.cardW / 2,
                marginTop: -geometry.cardH / 2,
                borderRadius: radius,
                background: CARD_FACE,
                boxShadow: forward ? `${OPEN_SHADOW}, inset 0 0 0 2px rgba(255, 255, 255, 0.7)` : CARD_SHADOW,
                // Each card lies over the one before it, round the ring; the one brought forward over all.
                zIndex: forward ? count + 10 : index + 1,
                filter: behind ? "blur(5px)" : "blur(0px)",
                opacity: behind ? 0.72 : 1,
                transition: transitions,
                cursor: interactive ? (forward && zoomable ? "zoom-in" : "pointer") : undefined,
              }}
            >
              {item.media ? (
                <MediaView
                  media={item.media}
                  slot={`orbit:${item.id}`}
                  kind={item.media.kind}
                  fit={card.style.fit}
                  aspect="auto"
                  layout="cover"
                  sizes={`${Math.round(geometry.cardW * (forward ? OPEN_SCALE : 1))}px`}
                  label="Add a photo"
                />
              ) : (
                <EmptyCard number={index + 1} onPick={editable && editor ? () => addPhotos(`orbit:${item.id}`) : undefined} />
              )}
              {card.showNumbers && item.media && (
                <span
                  aria-hidden
                  className="lb-ui pointer-events-none absolute font-bold tabular-nums"
                  style={{
                    left: "7%",
                    top: "5%",
                    fontSize: Math.max(9, geometry.cardW * 0.075),
                    letterSpacing: "0.02em",
                    color: "#ffffff",
                    textShadow: NUMBER_SHADOW,
                  }}
                >
                  {pad3(index + 1)}
                </span>
              )}
            </div>
          );
        })}

        {editable && card.items.filter((item) => item.media).length < ORBIT_MAX_CARDS && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              addPhotos("orbit:add");
            }}
            className="lb-ui absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
            style={{
              zIndex: count + 20,
              background: "rgba(255, 255, 255, 0.94)",
              color: "#1a1a1a",
              boxShadow: "0 6px 20px -8px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.06)",
            }}
          >
            <ImagePlus size={13} />
            Add photos
          </button>
        )}
      </div>
    </CardFrame>
  );
}

/** A card with no photo yet: its number, large. In the builder a click on it adds the photo. */
function EmptyCard({ number, onPick }: { number: number; onPick?: () => void }) {
  const face = (
    <>
      <span className="text-[2.2rem] font-bold leading-none tracking-tight" style={{ color: "#1a1a1a", fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
        {pad3(number)}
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
      style={{ background: CARD_FACE }}
    >
      {face}
    </button>
  ) : (
    <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background: CARD_FACE }}>
      {face}
    </div>
  );
}
