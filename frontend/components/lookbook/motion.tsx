"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { motion, useInView, useScroll, useTransform } from "framer-motion";
import type { CardAnimation } from "@/lib/lookbook/types";
import { useRender } from "./context";

/** useLayoutEffect in the browser, nothing on the server, where it only warns. */
const useBrowserLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

/** A slow, soft settle: fast out of the gate, a long gentle landing. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * The least time between two drawings of a card that never stops moving, in ms. Many phones and tablets ask for
 * 120 a second: 60 look the same on a slow drift, and the other half only drain the battery and heat the phone.
 * Under 11, so a 90 Hz phone keeps its own pace: every second one of its frames would be a jerky 45.
 */
export const frameGap = () => (isHandheld() ? 10 : 0);

/** A phone or a tablet: less memory and a smaller graphics chip than a computer, whatever its screen's size. */
export const isHandheld = () => window.matchMedia("(pointer: coarse)").matches;

/** Where an entrance starts from. */
function hiddenState(animation: CardAnimation) {
  const slide = { up: "translate(0, 48px)", down: "translate(0, -48px)", left: "translate(48px, 0)", right: "translate(-48px, 0)" };
  const transform = animation.type === "slide" ? (slide[animation.direction] ?? slide.up) : animation.type === "zoom" ? "scale(0.92)" : "none";
  return { opacity: "0", transform };
}

/** Whether this kind of animation is an entrance (as opposed to parallax or none). */
export const isEntrance = (animation: CardAnimation) => ["fade", "slide", "zoom"].includes(animation.type);

/**
 * Plays a card's entrance when it scrolls into view.
 *
 * The page is rendered on the server, so its first paint arrives before any
 * script. Anything that started hidden would be a blank screen on a slow
 * phone until the JavaScript landed. So on the public page nothing starts
 * hidden. Once the page is live, cards still below the fold are hidden,
 * before the browser paints that frame, and play as they arrive. What was
 * already on screen at first paint simply stays put.
 *
 * The browser plays it by itself (element.animate), apart from the page's own
 * work, so a card still slides in smoothly while a phone is busy with the
 * pictures and the other cards. Framer would move it from the page, step by step.
 */
export function Reveal({
  animation,
  delay = 0,
  className,
  children,
}: {
  animation: CardAnimation;
  /** Added to the animation's own delay, for staggering a gallery. */
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  const { mode, scrollRoot, reduceMotion } = useRender();
  const enabled = mode !== "thumbnail" && !reduceMotion && isEntrance(animation);
  const ref = useRef<HTMLDivElement>(null);
  const armed = useRef(false);
  const inView = useInView(ref, { once: true, amount: 0.15, root: scrollRoot ?? undefined });

  useBrowserLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    if (mode === "public" && element.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    armed.current = true;
    // Hidden only once every card has been measured, still before the browser paints: a change between two
    // measurements has it lay out the whole page again, for each card and each gallery tile in turn.
    queueMicrotask(() => armed.current && Object.assign(element.style, hiddenState(animation)));
    return () => {
      armed.current = false;
      Object.assign(element.style, { opacity: "", transform: "" });
    };
    // Keyed by the caller on the animation's settings, so this runs once per mount.
  }, [enabled]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !armed.current || !inView) return;
    armed.current = false;
    element.animate?.([hiddenState(animation), { opacity: "1", transform: "none" }], {
      duration: Math.min(4, Math.max(0.1, animation.duration)) * 1000,
      delay: Math.min(4, Math.max(0, animation.delay + delay)) * 1000,
      easing: EASE,
      fill: "backwards",
    });
    Object.assign(element.style, { opacity: "", transform: "" });
  }, [inView, animation, delay]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * A picture that drifts against the scroll, a little slower than the page.
 * It moves rather than zooms, so a picture shown whole stays whole.
 */
export function Parallax({ strength, className, children }: { strength: number; className?: string; children: ReactNode }) {
  const { mode, scrollRoot, reduceMotion } = useRender();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    container: scrollRoot ?? undefined,
    offset: ["start end", "end start"],
  });
  const distance = 16 + Math.min(1, Math.max(0, strength)) * 84;
  const y = useTransform(scrollYProgress, [0, 1], [distance, -distance]);
  const still = mode === "thumbnail" || reduceMotion;
  return (
    <div ref={ref} className={className}>
      {/* On a layer of its own, or the whole picture is drawn again at every step of the scroll. */}
      <motion.div style={still ? undefined : { y, willChange: "transform" }} className="h-full w-full">
        {children}
      </motion.div>
    </div>
  );
}
