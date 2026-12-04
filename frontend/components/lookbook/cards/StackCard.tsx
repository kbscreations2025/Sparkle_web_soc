"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { aspectRatio, sizesFor } from "@/lib/lookbook/media";
import type { StackCard as StackCardType } from "@/lib/lookbook/types";
import { useEditable, useRender } from "../context";
import { Txt } from "../EditableText";
import { MediaView } from "../MediaView";
import { CardFrame, Eyebrow, Title, cardRadius, justifyFor } from "../parts";

/** The stack's width on a large screen at each size; a narrow card or a phone fits it to the room there is. */
const WIDTHS = { s: "14rem", m: "18rem", l: "22rem" } as const;
/** How many cards show behind the front one. The rest wait, hidden, behind the last of them. */
const DEPTH = 4;
/** "Offset": each card behind sits this much further up and to the right, in % of a card's own width and height. */
const STEP_X = 5;
const STEP_Y = 3.6;
/** "Pile": each card's own tilt, by its place in the list, so a card keeps its tilt as it moves through the stack. */
const PILE_TILTS = [-4, 3, -1.5, 5, -3, 2.5, -5, 4, -2, 3.5];
/** How long the front card takes to swing out to the side before it slides in behind the rest. */
const OUT_MS = 280;
/** How long every other move takes: the stack shuffling forward, the card settling in at the back. */
const SETTLE_MS = 560;
/** The cards are white whatever the page, so a product shot on white sits on them seamlessly. */
const CARD_FACE = "#ffffff";
const CARD_SHADOW = "0 18px 40px -16px rgba(0,0,0,0.34), 0 2px 6px rgba(0,0,0,0.06)";

const pad = (value: number) => String(value).padStart(2, "0");

/** A click on a button or on words being edited belongs to them, not to turning the stack. */
function onControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, [contenteditable='true']"));
}

/**
 * Where a card `depth` places behind the front one sits. "Offset" fans the cards up and to the right,
 * each a touch smaller and dimmer; "Pile" leaves them where they fell, each at its own tilt.
 */
function placement(depth: number, pile: boolean, tilt: number): CSSProperties {
  const d = Math.min(depth, DEPTH);
  const transform = pile
    ? `translate(${(d * 1.4).toFixed(2)}%, ${(-d * 2).toFixed(2)}%) rotate(${tilt}deg) scale(${(1 - d * 0.03).toFixed(3)})`
    : `translate(${d * STEP_X}%, ${(-d * STEP_Y).toFixed(2)}%) scale(${(1 - d * 0.012).toFixed(3)})`;
  // Only a little dimmer with each step back: white cards, softly shaded, rather than a fade to grey.
  return { transform, filter: `brightness(${(1 - d * 0.028).toFixed(3)})`, opacity: depth > DEPTH ? 0 : 1 };
}

/** The front card on its way out: swung off to the lower left, the side the stack fans away from. */
function leavingPlacement(pile: boolean, tilt: number): CSSProperties {
  return {
    transform: pile ? `translate(-70%, 8%) rotate(${tilt - 14}deg)` : "translate(-62%, 10%) rotate(-12deg)",
    filter: "brightness(1)",
    opacity: 1,
  };
}

/**
 * A stack of photo cards, fanned out behind one another. A tap (or Enter, Space or the arrow keys)
 * swings the front card out to the side and slides it in at the back, and the rest move forward one
 * place — round and round. It can also turn by itself. Under the stack, the front card's line and
 * where it is in the stack ("03 / 08").
 *
 * In the builder an empty card shows its number, large, and a click on it adds its photo.
 */
export function StackCard({ card }: { card: StackCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, editor } = useRender();
  const editable = useEditable();
  // The public page shows only cards with a picture; the builder shows every one, to fill in.
  const items = useMemo(() => (mode === "public" ? card.items.filter((item) => item.media) : card.items), [mode, card.items]);
  const count = items.length;
  /** An ever-growing turn count: the stack only ever turns on, so going round it is just more of it. */
  const [turns, setTurns] = useState(0);
  const top = count ? ((turns % count) + count) % count : 0;
  /** The card swinging out from the front, mid-flight, before it slides in at the back. */
  const [leaving, setLeaving] = useState<string | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  // The element itself, not a ref: the card frame can swap it for a new one without this card
  // remounting (the builder re-keys a card's entrance when going to Preview), and the watch must follow.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);
  const [hovered, setHovered] = useState(false);

  const pile = card.style.variant === "pile";
  const radius = cardRadius(card.style, theme);
  const ratio = aspectRatio(card.style.aspect) ?? 4 / 5;
  const animated = mode !== "thumbnail" && !reduceMotion;

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    const element = stage;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: scrollRoot?.current ?? null,
      threshold: 0.3,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [stage, scrollRoot]);

  /** The front card to the back: out to the side first, then in behind the rest. */
  const next = () => {
    if (count < 2 || busy.current) return;
    if (!animated) {
      setTurns((value) => value + 1);
      return;
    }
    busy.current = true;
    setLeaving(items[top].id);
    timers.current.push(
      window.setTimeout(() => {
        setTurns((value) => value + 1);
        setLeaving(null);
        timers.current.push(window.setTimeout(() => (busy.current = false), 140));
      }, OUT_MS)
    );
  };
  /** The card at the back to the front. */
  const previous = () => {
    if (count < 2 || busy.current) return;
    setTurns((value) => value - 1);
  };

  // Turns by itself when asked to, on screen and while the pointer is off it. One wait per turn, set
  // afresh after each, so a tap restarts the count rather than being followed at once by another turn.
  const autoplay = card.autoplay && animated && count > 1 && visible && !hovered && !leaving;
  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(next, Math.max(1, card.seconds) * 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `next` reads this render's values, which is what each wait wants
  }, [autoplay, top, card.seconds]);

  if (mode === "public" && count === 0) return null;

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (onControl(event.target)) return;
    next();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " " || event.key === "ArrowRight") next();
    else if (event.key === "ArrowLeft") previous();
    else return;
    event.preventDefault();
  };

  const front = items[top] ?? null;
  // Room for the cards fanned out behind: above and to the right of the front one.
  const reachRight = 1 + (DEPTH * STEP_X) / 100;
  const reachUp = (DEPTH * STEP_Y) / 100;

  return (
    <CardFrame card={card}>
      <div className="flex flex-col gap-6 @2xl:gap-8" style={{ alignItems: justifyFor(card.style.align) }}>
        {card.showHeading && (
          <div className="flex flex-col gap-2" style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align }}>
            <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
            <Title value={card.title} path={["title"]} placeholder="Stack title" />
          </div>
        )}

        <div style={{ width: WIDTHS[card.size] ?? WIDTHS.m, maxWidth: "100%" }}>
          <div
            ref={setStage}
            role="button"
            tabIndex={mode === "thumbnail" ? -1 : 0}
            aria-label={count > 1 ? `Photo ${top + 1} of ${count}. Show the next one` : "Photo"}
            onClick={onClick}
            onKeyDown={onKeyDown}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            className="relative select-none outline-none focus-visible:ring-2 focus-visible:ring-[rgba(120,120,120,0.5)]"
            style={{
              // The front card's own box, with room kept above and to its right for the cards behind it.
              width: `${100 / reachRight}%`,
              marginTop: `${((reachUp * 100) / reachRight / ratio).toFixed(2)}%`,
              aspectRatio: String(ratio),
              cursor: count > 1 && mode !== "thumbnail" ? "pointer" : undefined,
              borderRadius: radius,
            }}
          >
            {items.map((item, index) => {
              const depth = (((index - top) % count) + count) % count;
              const out = item.id === leaving;
              const tilt = PILE_TILTS[index % PILE_TILTS.length];
              const place = out ? leavingPlacement(pile, tilt) : placement(depth, pile, tilt);
              return (
                <div
                  key={item.id}
                  aria-hidden={depth !== 0}
                  className="absolute inset-0 overflow-hidden will-change-transform"
                  style={{
                    ...place,
                    zIndex: out ? count + 1 : count - depth,
                    borderRadius: radius,
                    background: CARD_FACE,
                    boxShadow: CARD_SHADOW,
                    transformOrigin: "50% 60%",
                    transition: !animated
                      ? undefined
                      : out
                        ? `transform ${OUT_MS}ms cubic-bezier(0.4, 0, 1, 1)`
                        : `transform ${SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1), filter ${SETTLE_MS}ms ease, opacity 360ms ease`,
                    // Only the front card answers to the builder's Replace button and the empty card's click.
                    pointerEvents: depth === 0 && !out ? "auto" : "none",
                  }}
                >
                  {item.media ? (
                    <MediaView
                      media={item.media}
                      slot={`stack:${item.id}`}
                      kind={item.media.kind}
                      fit={card.style.fit}
                      aspect="auto"
                      layout="cover"
                      sizes={sizesFor({ desktop: 0.3, mobile: 0.8, maxWidth: theme.maxWidth })}
                      label="Add a photo"
                    />
                  ) : (
                    <EmptyCard
                      number={index + 1}
                      onPick={editable && editor ? () => editor.pickMedia({ cardId: card.id, slot: `stack:${item.id}`, kind: "image" }) : undefined}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {front && (front.caption || editable || (card.showCount && count > 1)) && (
          <div className="flex flex-col gap-1" style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align }}>
            <Txt
              value={front.caption}
              path={["items", front.id, "caption"]}
              placeholder="A line about this piece"
              as="p"
              className="text-[0.95rem] leading-snug"
              style={{ color: "var(--lb-t)" }}
            />
            {card.showCount && count > 1 && (
              <p className="text-[0.72rem] font-medium tabular-nums tracking-[0.2em]" style={{ color: "var(--lb-m)" }}>
                {pad(top + 1)} / {pad(count)}
              </p>
            )}
          </div>
        )}
      </div>
    </CardFrame>
  );
}

/**
 * A card with no photo yet: its number, large, the way the stack reads before anything is in it. In
 * the builder a click on it adds the photo.
 */
function EmptyCard({ number, onPick }: { number: number; onPick?: () => void }) {
  const face = (
    <>
      <span className="text-[3rem] font-bold leading-none tracking-tight" style={{ color: "#111111", fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
        {pad(number)}
      </span>
      {onPick && (
        <span className="text-[11px] font-medium" style={{ color: "#8a8580", fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
          Add a photo
        </span>
      )}
    </>
  );
  return onPick ? (
    <button type="button" onClick={onPick} className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background: CARD_FACE }}>
      {face}
    </button>
  ) : (
    <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background: CARD_FACE }}>
      {face}
    </div>
  );
}
