"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { preload } from "react-dom";
import { ChevronLeft, ChevronRight, Gem, ImagePlus, Pause, Play } from "lucide-react";
import { responsiveSources, sizesFor, thumbOf } from "@/lib/lookbook/media";
import type { StoriesCard as StoriesCardType } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { useEditable, useRender } from "../context";
import { Txt } from "../EditableText";
import { MediaView } from "../MediaView";
import { CardFrame, CardHeading, cardRadius, justifyFor, onControl, useShownItems } from "../parts";

/** The frame's width on a large screen at each size; a narrow card or a phone fits it to the room there is. */
const FRAME_WIDTHS = { s: "17rem", m: "21rem", l: "25rem" } as const;
/** A press longer than this is a hold — the story waits while it is held, as on Instagram — rather than a tap. */
const HOLD_MS = 220;
/** A tap within this share of the frame from its left edge goes back; anywhere else goes on. */
const BACK_ZONE = 0.3;
/** The story chrome's own type: small and plain like Instagram's, whatever the page's fonts. */
const CHROME_FONT = "var(--font-inter), system-ui, sans-serif";
/*
 * The chrome's colours, written out rather than as Tailwind's white and black: this app's theme
 * turns those class names into its own greys (bg-white/90 draws as a faint grey, text-white as
 * near-black), and a story's bars, name and buttons are white over the picture on every page.
 */
const WHITE = "#ffffff";
const SHADE_TOP = "rgba(0,0,0,0.5)";
const SHADE_BOTTOM = "rgba(0,0,0,0.65)";
const ARROW_STYLE = { background: "rgba(255,255,255,0.92)", color: "#111111", boxShadow: "0 4px 14px rgba(0,0,0,0.25)" } as const;

/** Up to two letters for the round badge when the page has no logo: "Studio Ostra" → "SO". */
function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

/**
 * A story with no picture yet. In the builder, a light button to add one — the shared placeholder
 * takes the page's text colour, which disappears on the story's dark frame; elsewhere a quiet stand-in.
 */
function EmptyStory({ onPick }: { onPick?: () => void }) {
  const surface = { background: "linear-gradient(160deg, #2a2622, #0d0c0b)" };
  if (!onPick) {
    return (
      <div aria-hidden className="absolute inset-0 flex items-center justify-center" style={surface}>
        <Gem size={22} strokeWidth={1.4} style={{ color: "rgba(255,255,255,0.35)" }} />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onPick}
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 transition-opacity hover:opacity-90"
      style={{ ...surface, color: "rgba(255,255,255,0.78)", fontFamily: CHROME_FONT }}
    >
      <ImagePlus size={26} strokeWidth={1.4} />
      <span className="text-[12px] font-medium">Add a photo or clip</span>
    </button>
  );
}

/**
 * Stories, the way Instagram shows them: one tall frame, a bar per story along its top that fills
 * while the story is up, the brand's logo and name beneath with a pause button, and round back and
 * next buttons at the sides. A tap on the left of the frame goes back, anywhere else goes on; holding
 * a press holds the story. A photo stays up for `seconds`; a clip plays once, to its end. After the
 * last story it starts again, unless looping is off.
 *
 * It plays by itself on the live page and in Preview, and in the builder too, where it waits while the
 * pointer is over it so a caption can be written or a photo replaced. It waits while off screen.
 */
export function StoriesCard({ card }: { card: StoriesCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, editor } = useRender();
  const editable = useEditable();
  const items = useShownItems(card.items);
  const count = items.length;
  const [index, setIndex] = useState(0);
  const current = count ? Math.min(index, count - 1) : 0;
  const story = items[current] ?? null;
  const [paused, setPaused] = useState(false);
  /** Stopped on the last story, every bar full: looping is off. A tap on it starts again. */
  const [finished, setFinished] = useState(false);
  // Assumed on screen until the observer says otherwise: in a scaled device frame it may never report.
  const [visible, setVisible] = useState(true);

  const frame = useRef<HTMLDivElement>(null);
  // The frame element as state too, for the on-screen watch: the card frame can swap it for a new one
  // without this card remounting (the builder re-keys a card's entrance when going to Preview).
  const [frameElement, setFrameElement] = useState<HTMLDivElement | null>(null);
  const frameRef = useCallback((element: HTMLDivElement | null) => {
    frame.current = element;
    setFrameElement(element);
  }, []);
  /** The current story's bar fill, written each frame rather than through React. */
  const fill = useRef<HTMLSpanElement>(null);
  /** How far through the current story, 0–1. */
  const progress = useRef(0);
  const holding = useRef(false);
  const hovered = useRef(false);
  const press = useRef<{ x: number; timer: number } | null>(null);

  const radius = cardRadius(card.style, theme);
  const brand = theme.raw.brandName.trim();
  const name = card.name.trim() || brand;
  const logo = theme.raw.logo;
  const phone = card.style.variant === "phone";
  const frameRadius = phone ? 30 : radius;

  // What the animation loop and the controls act on, kept current after every render: the loop runs
  // across renders, so it reads these rather than the values it started with.
  const latest = useRef({ current: 0, count: 0, loop: true, seconds: 5, finished: false });
  useLayoutEffect(() => {
    latest.current = { current, count, loop: card.loop, seconds: card.seconds, finished };
  });

  /** On to the next story (1) or back to the one before (-1). Back from the first restarts it. */
  const step = useCallback((by: 1 | -1) => {
    const { current: at, count: total, loop, finished: done } = latest.current;
    if (!total) return;
    progress.current = 0;
    setFinished(false);
    if (by < 0) setIndex(Math.max(0, at - 1));
    else if (at < total - 1) setIndex(at + 1);
    else if (loop || done) setIndex(0);
    else {
      progress.current = 1;
      setFinished(true);
    }
    // Restarting the same story (back on the first, or a lone looping one) changes no state, so
    // nothing re-renders: its bar is redrawn here, for when the stories are paused and no loop runs.
    if (fill.current) fill.current.style.transform = `scaleX(${progress.current})`;
  }, []);

  /** The current story's clip, when it is one — MediaView draws it, the card times it. */
  const clipOf = () => frame.current?.querySelector<HTMLVideoElement>("[data-story-media] video") ?? null;

  useEffect(() => {
    const element = frameElement;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: scrollRoot?.current ?? null,
      threshold: 0.35,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [frameElement, scrollRoot]);

  // A new story starts at the beginning of its bar, and fades in over the last one's place.
  useLayoutEffect(() => {
    progress.current = 0;
  }, [current]);
  useEffect(() => {
    if (reduceMotion || mode === "thumbnail") return;
    frame.current
      ?.querySelector<HTMLElement>("[data-story-media]")
      ?.animate?.([{ opacity: 0.3 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
  }, [current, reduceMotion, mode]);

  // The current bar's fill is the loop's to draw, never React's, so a re-render (a pause, an edit)
  // can't snap it back. Drawn before paint after every render, from where the story has got to.
  useLayoutEffect(() => {
    if (!fill.current) return;
    const level = mode === "thumbnail" ? 0.45 : finished ? 1 : Math.min(1, Math.max(0, progress.current));
    fill.current.style.transform = `scaleX(${level})`;
  });

  const animated = mode !== "thumbnail" && !reduceMotion;
  const autoplay = animated && count > 0 && visible && !paused && !finished;
  /** Paused, stopped at the end or scrolled away: a clip on screen waits with the card. Not with reduced motion, where the clip's own controls are the person's. */
  const holdClip = animated && (paused || finished || !visible);

  useEffect(() => {
    if (!autoplay) {
      // The clip holds with the card, even if the page's own play-on-screen tries to start it again.
      const clip = holdClip ? clipOf() : null;
      if (!clip) return;
      clip.pause();
      const hold = () => clip.pause();
      clip.addEventListener("play", hold);
      return () => clip.removeEventListener("play", hold);
    }
    let frameId = 0;
    let last = performance.now();
    let drawn = 0;
    const tick = (now: number) => {
      // A long gap (a hidden tab, a busy frame) counts as a short one, so a bar never jumps.
      const elapsed = Math.min(now - last, 100);
      last = now;
      const held = holding.current || (mode === "edit" && hovered.current) || document.hidden;
      const clip = clipOf();
      if (clip) {
        if (held) {
          if (!clip.paused) clip.pause();
        } else if (clip.paused && !clip.ended) {
          void clip.play().catch(() => {});
        }
        if (clip.duration > 0 && Number.isFinite(clip.duration)) progress.current = clip.currentTime / clip.duration;
        if (clip.ended) {
          if (latest.current.count === 1 && latest.current.loop) {
            // The only story, looping: the clip simply starts again.
            clip.currentTime = 0;
            void clip.play().catch(() => {});
            progress.current = 0;
          } else {
            step(1);
            return; // the next story starts its own loop
          }
        }
      } else if (!held) {
        progress.current += elapsed / (Math.max(1, latest.current.seconds) * 1000);
        if (progress.current >= 1) step(1);
      }
      // The bar creeps along less than a dot at a time: 30 drawings a second are plenty.
      if (fill.current && now - drawn >= 30) {
        drawn = now;
        fill.current.style.transform = `scaleX(${Math.min(1, Math.max(0, progress.current))})`;
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [autoplay, holdClip, current, mode, step]);

  const sizes = sizesFor({ desktop: 0.32, mobile: 0.92, maxWidth: theme.maxWidth });
  // The next story's photo is fetched while this one plays, so it is there when it is due.
  // After a moment, so a card still far down the page doesn't take the connection from what is on screen.
  const following = mode === "public" && visible && count > 1 ? items[(current + 1) % count].media : null;
  useEffect(() => {
    if (following?.kind !== "image") return;
    const { src, srcSet } = responsiveSources(following);
    const timer = window.setTimeout(() => preload(src, { as: "image", imageSrcSet: srcSet, imageSizes: srcSet && sizes }), 800);
    return () => window.clearTimeout(timer);
  }, [following, sizes]);

  if (mode === "public" && count === 0) return null;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || onControl(event.target)) return;
    const timer = window.setTimeout(() => (holding.current = true), HOLD_MS);
    press.current = { x: event.clientX, timer };
  };
  /** The press ends: a short one was a tap, which steps back or on by where it landed. */
  const release = (tap: boolean) => {
    const pressed = press.current;
    press.current = null;
    if (!pressed) return;
    window.clearTimeout(pressed.timer);
    const held = holding.current;
    holding.current = false;
    if (!tap || held || mode === "thumbnail") return;
    const rect = frame.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    step((pressed.x - rect.left) / rect.width < BACK_ZONE ? -1 : 1);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (onControl(event.target) && event.target !== event.currentTarget) return;
    if (event.key === "ArrowRight") step(1);
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === " " || event.key === "k") setPaused((value) => !value);
    else return;
    event.preventDefault();
  };

  const backdrop = story?.media ? thumbOf(story.media) : "";

  const storyFrame = (
    <div
      ref={frameRef}
      role="region"
      aria-roledescription="stories"
      aria-label={name ? `${name} stories` : "Stories"}
      tabIndex={mode === "thumbnail" ? -1 : 0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerUp={() => release(true)}
      onPointerCancel={() => release(false)}
      onPointerEnter={() => (hovered.current = true)}
      onPointerLeave={() => {
        hovered.current = false;
        release(false);
      }}
      className={cn(
        "relative w-full select-none overflow-hidden bg-[#0b0b0b] outline-none focus-visible:ring-2 focus-visible:ring-[rgba(255,255,255,0.6)]",
        // The builder's Replace button, moved from the top corner (the header's) to just under it.
        "[&_.lb-media>button:last-child]:right-3 [&_.lb-media>button:last-child]:top-16"
      )}
      style={{ aspectRatio: "9 / 16", borderRadius: frameRadius, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
    >
      {story && (
        <div key={story.id} data-story-media className="absolute inset-0">
          {/* A photo that doesn't fill the tall frame sits on a blurred copy of itself, as on Instagram. */}
          {card.style.fit === "whole" && backdrop && (
            // eslint-disable-next-line @next/next/no-img-element -- a blurred backdrop; the small copy is plenty
            <img
              src={backdrop}
              alt=""
              aria-hidden
              draggable={false}
              className="absolute inset-0 h-full w-full scale-110 object-cover"
              style={{ filter: "blur(26px) brightness(0.55) saturate(1.1)" }}
            />
          )}
          {story.media ? (
            <MediaView
              media={story.media}
              slot={`stories:${story.id}`}
              kind={story.media.kind}
              fit={card.style.fit}
              aspect="auto"
              layout="cover"
              sizes={sizes}
              label="Add a photo or clip"
            />
          ) : (
            <EmptyStory onPick={editable && editor ? () => editor.pickMedia({ cardId: card.id, slot: `stories:${story.id}`, kind: "image" }) : undefined} />
          )}
        </div>
      )}

      {/* The top darkens a little, so the bars, name and buttons read over any picture. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-28" style={{ background: `linear-gradient(${SHADE_TOP}, transparent)` }} />

      <div aria-hidden className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex gap-1">
        {items.map((item, position) => (
          <span key={item.id} className="relative h-[2.5px] flex-1 overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,0.35)" }}>
            {/* Done bars full, waiting ones empty; the current one's fill is drawn by the effects above. */}
            <span
              ref={position === current ? fill : undefined}
              // The filling bar is a layer of its own, or the picture and its blur beneath are drawn again every frame.
              className={cn("absolute inset-0 origin-left rounded-full", position === current && "will-change-transform")}
              style={{ background: WHITE, ...(position === current ? {} : { transform: `scaleX(${position < current ? 1 : 0})` }) }}
            />
          </span>
        ))}
      </div>

      <div className="absolute inset-x-3 top-[18px] z-20 flex items-center gap-2" style={{ fontFamily: CHROME_FONT, color: WHITE }}>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-semibold"
          style={{ background: logo ? WHITE : "rgba(255,255,255,0.2)", boxShadow: "0 0 0 1px rgba(255,255,255,0.4)" }}
        >
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- the page's own logo, small
            <img src={thumbOf(logo)} alt="" draggable={false} className="h-full w-full object-contain p-1" />
          ) : (
            initialsOf(name) || "✦"
          )}
        </span>
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          {editable ? (
            <Txt value={card.name} path={["name"]} placeholder={brand || "Your brand"} as="span" className="min-w-0 truncate text-[13px] font-semibold" />
          ) : (
            <span className="min-w-0 truncate text-[13px] font-semibold">{name}</span>
          )}
          <Txt value={card.label} path={["label"]} placeholder="New" as="span" className="shrink-0 text-[12px]" style={{ color: "rgba(255,255,255,0.72)" }} />
        </div>
        {mode !== "thumbnail" && (
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            aria-label={paused ? "Play the stories" : "Pause the stories"}
            title={paused ? "Play" : "Pause"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors bg-[rgba(0,0,0,0.28)] hover:bg-[rgba(0,0,0,0.45)]"
            style={{ color: WHITE }}
          >
            {paused ? <Play size={12} fill="currentColor" /> : <Pause size={12} fill="currentColor" />}
          </button>
        )}
      </div>

      {card.showArrows && count > 1 && (
        <>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous story"
            className="absolute left-2.5 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition-transform hover:scale-105"
            style={ARROW_STYLE}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next story"
            className="absolute right-2.5 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition-transform hover:scale-105"
            style={ARROW_STYLE}
          >
            <ChevronRight size={16} />
          </button>
        </>
      )}

      {story && (story.caption || editable) && (
        <div
          className="absolute inset-x-0 bottom-0 z-20 px-4 pb-4 pt-14"
          style={{ fontFamily: CHROME_FONT, color: WHITE, background: `linear-gradient(to top, ${SHADE_BOTTOM}, rgba(0,0,0,0.25) 55%, transparent)` }}
        >
          <Txt
            value={story.caption}
            path={["items", story.id, "caption"]}
            placeholder="Add a caption"
            as="p"
            multiline
            className="text-[13px] leading-snug"
          />
        </div>
      )}
    </div>
  );

  return (
    <CardFrame card={card}>
      <div className="flex flex-col gap-5 @2xl:gap-6" style={{ alignItems: justifyFor(card.style.align) }}>
        <CardHeading card={card} placeholder="Stories title" />
        <div style={{ width: FRAME_WIDTHS[card.size] ?? FRAME_WIDTHS.m, maxWidth: "100%" }}>
          {phone ? (
            <div style={{ border: "9px solid #111", borderRadius: frameRadius + 9, background: "#111", boxShadow: "0 30px 60px -20px rgba(0,0,0,0.45)" }}>
              {storyFrame}
            </div>
          ) : (
            <div style={{ borderRadius: frameRadius, boxShadow: "0 24px 50px -24px rgba(0,0,0,0.45)" }}>{storyFrame}</div>
          )}
        </div>
      </div>
    </CardFrame>
  );
}
