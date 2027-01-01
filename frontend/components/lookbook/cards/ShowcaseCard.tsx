"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { sizesFor } from "@/lib/lookbook/media";
import type { ShowcaseCard as ShowcaseCardType } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { useEditable, useRender } from "../context";
import { Txt } from "../EditableText";
import { MediaView } from "../MediaView";
import { Reveal } from "../motion";
import { CardFrame, Eyebrow, Title, cardRadius, justifyFor, useShownItems } from "../parts";

/** How many names either side of the chosen one show; the next one out is fully faded, so nothing pops. */
const REACH = 3;
/**
 * The wheel is a big circle (radius in px) centred behind the picture, so the names ride its outer,
 * right-hand half: the chosen one at the rightmost point, the rest curving back toward the picture.
 * Each name sits STEP radians round from the next.
 */
const RADIUS = 300;
// About 57px between names along the circle, whatever its size: arc length = radius × angle.
const STEP = 0.26;
/** Room the list reserves on its left so names curving back can pass under the picture (matches `-ml-24`). */
const BEHIND = 96;
/** Row spacing of the "Straight" layout, in px. */
const ROW = 54;
/** A drag or wheel has to travel this far to move on by one name. */
const STEP_PX = 46;
/** How long a name takes to fill before the wheel moves on, and how long a touch of the wheel holds that off. */
const AUTOPLAY_MS = 3200;
const PAUSE_AFTER_TOUCH = 6000;
/** How quickly the wheel settles on a new name (higher is quicker). */
const SETTLE_RATE = 7;

/** Below this card width the picture sits above the names, which then run across beneath it. */
const SIDE_BY_SIDE_FROM = 672;
/** The across-the-page wheel: a circle centred below the names, so the chosen one sits at its top. */
const RADIUS_ACROSS = 620;
const STEP_ACROSS = 0.22;
/** Spacing of the "Straight" layout when it runs across, in px. */
const COLUMN = 96;

/**
 * Where a name `offset` places from the chosen one sits, its text turned along the circle. Beside the
 * picture the circle is centred behind it (names run down its right side); beneath the picture it is
 * centred below the names (they run across its top, dropping away either side).
 */
function placement(offset: number, arc: boolean, across: boolean) {
  if (across) {
    if (!arc) return { x: offset * COLUMN, y: 0, turn: 0 };
    const angle = offset * STEP_ACROSS;
    return { x: RADIUS_ACROSS * Math.sin(angle), y: RADIUS_ACROSS * (1 - Math.cos(angle)), turn: angle };
  }
  if (!arc) return { x: 0, y: offset * ROW, turn: 0 };
  const angle = offset * STEP;
  return { x: -RADIUS * (1 - Math.cos(angle)), y: RADIUS * Math.sin(angle), turn: angle };
}

/**
 * How one of the stacked pictures looks as it comes and goes. The one leaving grows a little, blurs and
 * fades; the one arriving starts in that same blurred, slightly enlarged state, so the two blur into one
 * another, then it sharpens and settles back to normal. They overlap in the middle, so there is never
 * a moment with nothing showing.
 */
function pictureStyle(chosen: boolean, still: boolean, quick: boolean): CSSProperties {
  const base: CSSProperties = chosen
    ? { opacity: 1, filter: "blur(0px)", transform: "scale(1)", pointerEvents: "auto", zIndex: 1 }
    : { opacity: 0, filter: `blur(${quick ? 5 : 16}px)`, transform: `scale(${quick ? 1.03 : 1.09})`, pointerEvents: "none", zIndex: 0 };
  if (still) return base;
  // A fast spin (changes in quick succession) uses short, overlapping steps instead: a long fade that
  // keeps restarting would never let any picture arrive.
  if (quick) {
    return {
      ...base,
      transition: chosen ? "opacity 160ms ease-out, filter 200ms ease-out, transform 200ms ease-out" : "opacity 160ms ease-out 140ms, filter 200ms ease-out, transform 200ms ease-out",
    };
  }
  return {
    ...base,
    transition: chosen
      ? // Waits until the old one is part-way into its blur, so the two cross while both are soft.
        "opacity 520ms ease-out 180ms, filter 640ms ease-out 180ms, transform 700ms cubic-bezier(0.2, 0.8, 0.2, 1) 180ms"
      : // Stays a little while, then fades once the new one is on its way in.
        "opacity 380ms ease-in 220ms, filter 520ms ease-in, transform 560ms ease-in",
  };
}

/**
 * The liquid that fills a chosen name: a wave whose crest sits a quarter of the way down, solid below,
 * one wave per 60 units so it tiles seamlessly sideways. Drawn in the page's accent colour.
 */
function liquid(color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40" preserveAspectRatio="none"><path d="M0 10 Q15 5 30 10 T60 10 V40 H0 Z" fill="${color}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** `value` folded into [-count/2, count/2): the short way round the loop. */
function fold(value: number, count: number) {
  const half = count / 2;
  return ((((value + half) % count) + count) % count) - half;
}

type WheelNode = { el: HTMLDivElement; item: number; copy: number; sub?: HTMLElement | null };

/**
 * A big picture beside a wheel of names. The chosen name is large with its line beneath; the rest
 * fall away along a circle. The wheel turns continuously: names glide round, fading in as they come
 * up from below and out as they leave above, and it loops without end. It advances itself (the
 * chosen name fills with colour, then it moves on), and can also be scrolled, dragged, keyed or tapped.
 */
export function ShowcaseCard({ card }: { card: ShowcaseCardType }) {
  const { mode, theme, openZoom, reduceMotion } = useRender();
  const editable = useEditable();
  const items = useShownItems(card.items);
  const count = items.length;
  /** An ever-growing step count: the wheel only ever turns on, so going round the loop is just more of it. */
  const [active, setActive] = useState(0);
  const current = count ? ((active % count) + count) % count : 0;
  // Whether this change of name followed the last one closely, as in a fast spin. Noted while drawing,
  // when the chosen name changes, so the pictures below use the quick switch for exactly that change.
  const lastCurrent = useRef(current);
  const lastChangeAt = useRef(0);
  const quickChange = useRef(false);
  /** The picture on its way out. It, the chosen one and the next are the only ones on the page: a phone can't hold them all. */
  const outgoing = useRef(current);
  if (current !== lastCurrent.current) {
    outgoing.current = lastCurrent.current;
    const now = Date.now();
    quickChange.current = now - lastChangeAt.current < 900;
    lastChangeAt.current = now;
    lastCurrent.current = current;
  }
  const radius = cardRadius(card.style, theme);
  const arc = card.style.variant !== "list";

  const wheel = useRef<HTMLDivElement>(null);
  // The wheel element as state too, for the on-screen watch: the card frame can swap it for a new one
  // without this card remounting (the builder re-keys a card's entrance when going to Preview).
  const [wheelElement, setWheelElement] = useState<HTMLDivElement | null>(null);
  const wheelRef = useCallback((element: HTMLDivElement | null) => {
    wheel.current = element;
    setWheelElement(element);
  }, []);
  const grid = useRef<HTMLDivElement>(null);
  /** The picture is above the names (a narrow card), so the wheel runs across rather than down. */
  const [acrossState, setAcross] = useState(false);
  const across = useRef(false);
  across.current = acrossState;
  useEffect(() => {
    // The page's own width, the container the layout's `@2xl` classes answer to, so the wheel and the
    // layout always agree (a tablet stays side by side; only a phone-width page runs across).
    const element = grid.current?.closest<HTMLElement>(".lb-root") ?? grid.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setAcross(entry.contentRect.width < SIDE_BY_SIDE_FROM));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const drag = useRef<{ y: number; at: number } | null>(null);
  const pausedUntil = useRef(0);
  const hovered = useRef(false);
  /** The pointer is over the names, or the keyboard is in them: the wheel holds, and in the builder the chosen name becomes editable. */
  const [engaged, setEngaged] = useState(false);
  const engagedRef = useRef(false);
  engagedRef.current = engaged;
  const pause = () => (pausedUntil.current = Date.now() + PAUSE_AFTER_TOUCH);

  /** The wheel's turn, in names: eases toward `active`. Written to the names each frame, never via React. */
  const turn = useRef(0);
  const settling = useRef(0);
  const nodes = useRef<Map<string, WheelNode>>(new Map());
  /** Names repeat around the circle when there are few, so there are never gaps: this many copies each side. */
  const copies = count ? Math.ceil((REACH + 1) / count) : 0;

  const layout = () => {
    const spin = turn.current;
    nodes.current.forEach((node) => {
      const { el, item, copy } = node;
      const offset = fold(item - spin, count) + copy * count;
      const distance = Math.abs(offset);
      if (distance > REACH + 0.5) {
        el.style.visibility = "hidden";
        return;
      }
      const spot = placement(offset, arc, across.current);
      const near = Math.max(0, 1 - distance); // 1 on the chosen name, 0 a whole place away
      // Fades out toward the ends of the wheel, so a name never appears or vanishes abruptly.
      const edge = Math.min(1, (REACH + 0.5 - distance) / 1.1);
      el.style.visibility = "visible";
      const shrink = (1 - Math.min(distance, REACH) * 0.06).toFixed(3);
      if (across.current) {
        el.style.left = "50%";
        el.style.transformOrigin = "50% 50%";
        el.style.transform = `translate(-50%, -50%) translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px) rotate(${spot.turn.toFixed(3)}rad) scale(${shrink})`;
      } else {
        el.style.left = `${BEHIND}px`;
        el.style.transformOrigin = "0% 50%";
        el.style.transform = `translateY(calc(-50% + ${spot.y.toFixed(1)}px)) translateX(${spot.x.toFixed(1)}px) rotate(${spot.turn.toFixed(3)}rad) scale(${shrink})`;
      }
      el.style.opacity = String(Math.max(0, Math.min(1, 0.74 - distance * 0.18 + near * 0.26)) * edge);
      el.style.pointerEvents = distance <= REACH ? "auto" : "none";
      // The line under the name. Remembered between frames; found again only when React has swapped it
      // for another element (it does, once the name is chosen for editing).
      if (!node.sub?.isConnected) node.sub = el.querySelector<HTMLElement>("[data-sub]");
      if (node.sub) node.sub.style.opacity = String(near);
    });
  };

  // Eases the wheel round to the chosen name, frame by frame. Settles exactly, then stops asking for frames.
  useLayoutEffect(() => {
    cancelAnimationFrame(settling.current);
    if (!count) return;
    if (reduceMotion || mode === "thumbnail") {
      turn.current = active;
      layout();
      return;
    }
    let last = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min((now - last) / 1000, 0.1);
      last = now;
      const gap = active - turn.current;
      turn.current = Math.abs(gap) < 0.002 ? active : turn.current + gap * (1 - Math.exp(-SETTLE_RATE * elapsed));
      layout();
      if (turn.current !== active) settling.current = requestAnimationFrame(tick);
    };
    settling.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(settling.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- layout reads only refs and the values listed
  }, [active, count, arc, reduceMotion, mode, copies, acrossState]);

  // New names (or a changed set) are placed at once, without waiting for the next frame. Only when the
  // set or the layout changes: a turn is placed frame by frame above, and other renders move nothing.
  useLayoutEffect(() => {
    layout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, copies, arc, acrossState]);

  // It advances itself on the live page and in Preview, never while editing (it would move under the
  // person's cursor). It waits while off screen or the tab is hidden.
  // Assumed on screen until the observer says otherwise: in a scaled device frame it may never report.
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const element = wheelElement;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [wheelElement]);
  const autoplay = (mode === "public" || mode === "preview" || mode === "edit") && !reduceMotion && count > 1 && visible;

  // The chosen name fills with colour from left to right; when it is full, the wheel moves on. The
  // fill is written straight to the element each frame, and it holds, mid-fill, while the pointer
  // is over the names or the wheel was just touched.
  const fillRef = useRef<HTMLParagraphElement>(null);
  const progress = useRef(0);
  const wave = useRef(0);
  const liquidImage = useMemo(() => liquid(theme.colors.accent), [theme.colors.accent]);
  useEffect(() => {
    progress.current = 0;
  }, [active]);
  useEffect(() => {
    if (!autoplay) return;
    let frame = 0;
    let last = performance.now();
    let drawn = 0;
    const tick = (now: number) => {
      // A long gap (a hidden tab, a busy frame) counts as a short one, so the fill never jumps.
      const elapsed = Math.min(now - last, 100);
      last = now;
      if (!document.hidden && !hovered.current && !engagedRef.current && Date.now() >= pausedUntil.current) {
        progress.current += elapsed / AUTOPLAY_MS;
        if (progress.current >= 1) {
          progress.current = 0;
          setActive((index) => index + 1);
        }
      }
      // The surface drifts sideways, slowly, so the liquid looks alive even while it is held.
      wave.current = (wave.current + elapsed * 0.03) % 28; // one wave is 28px wide, so wrapping there is seamless
      const target = fillRef.current;
      // It moves a pixel or so at a time: 30 drawings a second look the same as a phone's 120, for a quarter of the work.
      if (target && now - drawn >= 30) {
        drawn = now;
        target.style.setProperty("--fill", (progress.current * 100).toFixed(2));
        target.style.setProperty("--wave", wave.current.toFixed(1));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [autoplay]);

  // The scroll wheel turns it while the pointer is over it. It never runs out, so the page doesn't
  // scroll on from here; moving the pointer off the wheel gives the page its scroll back.
  useEffect(() => {
    const element = wheel.current;
    if (!element || mode === "thumbnail" || count < 2) return;
    let carry = 0;
    const onWheel = (event: WheelEvent) => {
      // Across the page only a sideways swipe turns it; an ordinary vertical scroll still scrolls the page.
      const delta = across.current ? (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0) : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      pausedUntil.current = Date.now() + PAUSE_AFTER_TOUCH;
      carry += delta;
      if (Math.abs(carry) >= 40) {
        setActive((index) => index + Math.sign(carry));
        carry = 0;
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [count, mode]);

  if (mode === "public" && count === 0) return null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      pause();
      setActive((index) => index + 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      pause();
      setActive((index) => index - 1);
    }
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    pause();
    drag.current = { y: across.current ? event.clientX : event.clientY, at: active };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    pause();
    const moved = Math.round((drag.current.y - (across.current ? event.clientX : event.clientY)) / (across.current ? STEP_PX * 1.6 : STEP_PX));
    if (moved !== 0) setActive(drag.current.at + moved);
  };
  const endDrag = () => (drag.current = null);
  /** Tapping a name brings it round, the short way. */
  const choose = (index: number) => {
    pause();
    setActive(active + fold(index - current, count));
  };

  const zoomable = card.items.filter((item) => item.media?.kind === "image");
  // Only when asked for (the Heading switch), not as a standing empty prompt above every showcase.
  const showHeader = card.showHeading;

  return (
    <CardFrame card={card} reveal={false}>
      {showHeader && (
        <Reveal animation={card.animation}>
          <div className="mb-6 flex flex-col gap-2 @2xl:mb-8" style={{ alignItems: justifyFor(card.style.align) }}>
            <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
            <Title value={card.title} path={["title"]} placeholder="Collection title" style={{ fontSize: "clamp(1.3rem, 3.2cqw, 2rem)" }} />
          </div>
        </Reveal>
      )}
      <Reveal animation={card.animation}>
        <div ref={grid} className="grid items-center gap-6 @2xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] @2xl:gap-28">
          {/* The picture: every entry's, stacked, the chosen one showing. They cross-fade. */}
          <div className="relative z-10 mx-auto aspect-[4/5] w-full max-w-[30rem] overflow-hidden @2xl:mx-0 @2xl:max-w-none" style={{ borderRadius: radius, background: "var(--lb-surface)" }}>
            {items.map((item, index) => (
              <div
                key={item.id}
                aria-hidden={index !== current}
                className="absolute inset-0"
                style={pictureStyle(index === current, reduceMotion, quickChange.current)}
              >
                {(index === current || index === outgoing.current || index === (current + 1) % count) && <MediaView
                  media={item.media}
                  slot={`showcase:${item.id}`}
                  fit={card.style.fit}
                  aspect="auto"
                  layout="cover"
                  sizes={sizesFor({ desktop: 0.45, mobile: 0.9, maxWidth: theme.maxWidth })}
                  radius={radius}
                  label="Add a photo for this name"
                  onZoom={
                    item.media?.kind === "image"
                      ? () =>
                          openZoom(
                            zoomable.map((entry) => ({ media: entry.media!, caption: entry.title })),
                            Math.max(0, zoomable.findIndex((entry) => entry.id === item.id))
                          )
                      : undefined
                  }
                />}
              </div>
            ))}
          </div>

          {/* The wheel of names. */}
          <div
            ref={wheelRef}
            role="listbox"
            aria-label={card.title || "Pieces"}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerEnter={() => {
              hovered.current = true;
              setEngaged(true);
            }}
            onPointerLeave={() => {
              hovered.current = false;
              endDrag();
              if (!wheel.current?.contains(document.activeElement)) setEngaged(false);
            }}
            onFocus={() => setEngaged(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !hovered.current) setEngaged(false);
            }}
            className={cn("relative z-0 select-none overflow-hidden outline-none @2xl:-ml-24 @2xl:h-[28rem]", acrossState ? "h-[7.5rem] touch-pan-y text-center" : "h-[17rem] touch-pan-x text-left")}
            // Reaches left under the picture by BEHIND px, where the names that curve back disappear behind it.
            style={
              acrossState
                ? { maskImage: "linear-gradient(to right, transparent, #000 14%, #000 86%, transparent)" }
                : { maskImage: "linear-gradient(to bottom, transparent, #000 16%, #000 84%, transparent)", paddingLeft: BEHIND }
            }
          >
            {items.flatMap((item, index) =>
              Array.from({ length: copies * 2 + 1 }, (_, slot) => slot - copies).map((copy) => {
                const primary = copy === 0;
                const chosen = primary && index === current;
                const key = `${item.id}:${copy}`;
                return (
                  <div
                    key={key}
                    ref={(el) => {
                      if (el) nodes.current.set(key, { el, item: index, copy });
                      else nodes.current.delete(key);
                    }}
                    role={primary ? "option" : "presentation"}
                    aria-selected={primary ? chosen : undefined}
                    aria-hidden={primary ? undefined : true}
                    onClick={() => choose(index)}
                    className="absolute top-1/2 origin-left cursor-pointer will-change-transform"
                    style={{ left: BEHIND, visibility: "hidden" }}
                  >
                    <div className={cn("flex gap-3", acrossState ? "flex-col items-center" : "items-start")}>
                      <span aria-hidden className={cn("mt-[0.55em] w-3 shrink-0 text-[1.1rem] leading-none", acrossState && "hidden")} style={{ color: "var(--lb-m)", opacity: chosen ? 1 : 0 }}>
                        ›
                      </span>
                      <div className={cn("min-w-0", acrossState && "text-center")}>
                        {chosen && editable && engaged ? (
                          <Txt value={item.title} path={["items", item.id, "title"]} as="p" placeholder="Name" className="lb-heading text-[1.35rem] leading-tight @2xl:text-[1.65rem]" />
                        ) : (
                          <p
                            ref={chosen ? fillRef : undefined}
                            className={cn("lb-heading whitespace-nowrap text-[1.35rem] leading-tight @2xl:text-[1.65rem]", !reduceMotion && "transition-colors duration-500")}
                            style={
                              chosen && autoplay
                                ? {
                                    // Liquid rising through the letters from the bottom, its wavy surface
                                    // drifting, over the name's own grey. The wave layer is three times the
                                    // text's height with its crest a quarter of the way down; this position puts
                                    // that crest at the fill level (below the text at 0, above it at 100).
                                    backgroundImage: `${liquidImage}, linear-gradient(var(--lb-m), var(--lb-m))`,
                                    backgroundRepeat: "repeat-x, no-repeat",
                                    backgroundSize: "28px 300%, 100% 100%",
                                    backgroundPosition: "calc(var(--wave, 0) * 1px) calc((var(--fill, 0) / 100 - 0.25) * 50%), 0 0",
                                    WebkitBackgroundClip: "text",
                                    backgroundClip: "text",
                                    color: "transparent",
                                  }
                                : { color: chosen ? "var(--lb-h)" : "var(--lb-m)" }
                            }
                          >
                            {item.title || (editable ? "Name" : "")}
                          </p>
                        )}
                        {primary &&
                          (chosen && editable && engaged ? (
                            <div data-sub>
                              <Txt value={item.subtitle} path={["items", item.id, "subtitle"]} as="p" placeholder="A line about it" className="mt-0.5 text-[0.78rem]" style={{ color: "var(--lb-m)" }} />
                            </div>
                          ) : (
                            <p data-sub className="mt-0.5 text-[0.78rem]" style={{ color: "var(--lb-m)", opacity: chosen ? 1 : 0 }}>
                              {item.subtitle}
                            </p>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Reveal>
    </CardFrame>
  );
}
