"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { luminance, safeColor } from "@/lib/lookbook/media";
import { PRELOADER_ID, seenKey } from "@/lib/lookbook/preloader";
import { fontOf } from "@/lib/lookbook/fonts";
import { typeStyle, type ResolvedTheme } from "@/lib/lookbook/theme";
import type { Preloader as Settings } from "@/lib/lookbook/types";
import "./Preloader.css";

/** A slow first photo may hold the page back this long and no longer: its blur is waiting underneath. */
const LONGEST_WAIT_MS = 4000;

/** How long one part takes, and how far apart the first and the last set off. */
const SPEEDS = { calm: [1050, 680], normal: [780, 495], quick: [540, 330] } as const;

/** useLayoutEffect in the browser, nothing on the server, where it only warns. */
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Said when neither the opening nor the brand has words of its own. */
export const OPENING_WORDS = "Loading your experience";
/** The words' own leaving, which the colour waits for. */
const WORDS_GO_MS = 320;

const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The parts' own animations, played out. None (reduced motion) is played out already. */
const settled = (root: HTMLElement) =>
  Promise.all([...root.querySelectorAll(".preloader-part")].flatMap((part) => part.getAnimations().map((animation) => animation.finished)));

/** The first screen's own photos; everything further down is still to come, and may. */
const firstPhotos = () =>
  Promise.all(
    [...document.querySelectorAll<HTMLImageElement>('.lb-root img[loading="eager"]')]
      .filter((img) => !img.complete)
      .map((img) => new Promise((resolve) => ["load", "error"].forEach((event) => img.addEventListener(event, resolve, { once: true }))))
  );

/**
 * What each style cuts the colour into: where a part sits, where it goes, and
 * how long after the first it sets off. The iris is one part with a hole in it (Preloader.css).
 */
function partsOf({ style, steps, from, leaves }: Settings, spread: number): Record<string, string>[] {
  const y = leaves === "down" ? "101%" : "-101%";
  if (style === "classic" || style === "cascade") {
    const count = Math.round(within(steps, 3, 24));
    const middle = (count - 1) / 2;
    const turn = (i: number) => (style === "cascade" ? Math.abs(i - middle) / middle : from === "right" ? 1 - i / (count - 1) : i / (count - 1));
    return Array.from({ length: count }, (_, i) => ({ "--left": `${(i * 100) / count}%`, "--width": `${100 / count}%`, "--y": y, "--wait": `${Math.round(turn(i) * spread)}ms` }));
  }
  // Far enough to take its wave with it. Slower than the rest: the edge is what there is to see.
  if (style === "wave") return [{ "--y": leaves === "down" ? "calc(100% + 160px)" : "calc(-100% - 160px)", "--move": "calc(var(--base-move) * 1.3)" }];
  if (style === "sweep") return [{ "--x": from === "right" ? "-101%" : "101%" }];
  if (style === "curtain") return [{ "--width": "50%", "--x": "-101%" }, { "--left": "50%", "--width": "50%", "--x": "101%" }];
  if (style === "shutter") return [{ "--height": "50%", "--y": "-101%" }, { "--top": "50%", "--height": "50%", "--y": "101%" }];
  return [{ "--y": "-101%" }];
}

/**
 * A lookbook's opening, once per page load: the page starts under one colour,
 * with a few words on it, while the first photo arrives. The words go, and then
 * the colour moves off in its own style.
 *
 * It is in the server's HTML and moves by CSS alone, so it is the first thing
 * painted. The script only decides when it leaves; a tap says "now".
 */
export function Preloader({ theme, slug, onDone }: { theme: ResolvedTheme; /** The public page's name. Left out in the builder, which plays it inside the preview. */ slug?: string; onDone?: () => void }) {
  const settings = theme.raw.preloader;
  const { enabled, onceOnly } = settings;
  const demo = slug === undefined;
  const counts = settings.style === "counter";
  // A count speaks for itself; words join it only when someone wrote some.
  const text = settings.text.trim() || (counts ? "" : theme.raw.brandName.trim() || OPENING_WORDS);
  /** Line by line as typed, each into its words. */
  const lines = settings.showText ? text.split("\n").map((line) => line.split(/\s+/).filter(Boolean)) : [];
  const words = lines.flat();
  const logo = settings.showLogo ? theme.raw.logo : null;
  const speaks = counts || Boolean(logo) || words.length > 0;
  // Words that leave before they can be read are worse than none, and so is a count that jumps.
  const holdMs = Math.max(within(settings.hold, 0, 3), speaks ? Math.min(4, 1.5 + words.length * 0.13) : 0) * 1000;
  const [phase, setPhase] = useState<"loading" | "leaving" | "done">("loading");
  const root = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  const skip = useRef<() => void>(() => {});
  const done = useRef(onDone);
  const active = enabled && phase !== "done";

  useEffect(() => {
    done.current = onDone;
  });

  // Before paint, and undone before the paint that shows the page.
  useBrowserLayoutEffect(() => {
    if (!active || demo) return;
    if (onceOnly) {
      try {
        if (window.localStorage.getItem(seenKey(slug))) return setPhase("done");
      } catch {
        // Storage blocked: it plays every time.
      }
    }
    const page = document.documentElement;
    const before = { overflow: page.style.overflow, paddingRight: page.style.paddingRight };
    // The room the scrollbar takes is kept, so the page doesn't shift when it comes back.
    const scrollbar = window.innerWidth - page.clientWidth;
    page.style.overflow = "hidden";
    if (scrollbar > 0) page.style.paddingRight = `${scrollbar}px`;
    return () => {
      Object.assign(page.style, before);
    };
  }, [active, demo, onceOnly, slug]);

  useEffect(() => {
    const element = root.current;
    if (!element || !active) return;
    let stopped = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const after = (ms: number) => new Promise((resolve) => timers.push(setTimeout(resolve, ms)));

    let frame = 0;
    // Written to the elements, never through React: it changes every frame.
    const show = (progress: number) => {
      element.style.setProperty("--p", String(progress));
      if (number.current) number.current.textContent = String(Math.round(progress * 100));
    };

    async function play(screen: HTMLElement) {
      let arrived = false;
      const photos = Promise.race([demo ? null : firstPhotos(), after(LONGEST_WAIT_MS)]).then(() => {
        arrived = true;
      });
      if (counts && phase === "loading") {
        const began = performance.now();
        const tick = () => {
          const share = Math.min(1, (performance.now() - began) / holdMs);
          // Slows near the end, and stops short of it while the photo is still on its way.
          show(Math.min(1 - (1 - share) ** 2, arrived ? 1 : 0.95));
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      }
      const skipped = new Promise<void>((resolve) => {
        skip.current = resolve;
      });
      await settled(screen);
      if (phase === "loading") {
        await Promise.race([Promise.all([photos, after(holdMs)]), skipped]);
        if (counts && !stopped) {
          cancelAnimationFrame(frame);
          show(1);
          // A beat on 100 before it goes.
          await after(220);
        }
      }
      if (stopped) return;
      if (phase === "loading") return setPhase("leaving");
      setPhase("done");
      done.current?.();
      if (demo) return;
      try {
        window.localStorage.setItem(seenKey(slug), "1");
      } catch {
        // Storage blocked: it plays again next time.
      }
    }
    // An animation is cancelled when the screen goes away under it.
    play(element).catch(() => {});
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [active, phase, demo, slug, holdMs, counts]);

  if (!active) return null;

  const [move, spread] = SPEEDS[settings.speed] ?? SPEEDS.normal;
  const color = safeColor(settings.color, "#080808");
  const display = settings.textFont ? typeStyle(fontOf(settings.textFont), theme.raw) : theme.display;
  const size = within(settings.textSize, 40, 220) / 100;

  return (
    <div
      ref={root}
      id={demo ? undefined : PRELOADER_ID}
      className="preloader"
      data-demo={demo || undefined}
      data-style={settings.style}
      data-leaves={settings.leaves}
      data-leaving={phase === "leaving" || undefined}
      role="status"
      aria-label="Loading"
      onClick={() => skip.current()}
      style={
        {
          "--base-move": `${move}ms`,
          "--move": `${move}ms`,
          // A long line takes no longer to arrive than a dozen words would.
          "--word-gap": `${Math.min(130, Math.round(1300 / Math.max(1, words.length)))}ms`,
          "--color": color,
          "--words-go": speaks ? `${WORDS_GO_MS}ms` : "0ms",
        } as CSSProperties
      }
    >
      {partsOf(settings, spread).map((part, i) => (
        <span key={i} className="preloader-part" style={part as CSSProperties}>
          {settings.style === "wave" && (
            <svg aria-hidden viewBox="0 0 2400 100" preserveAspectRatio="none" className="preloader-wave">
              <path d="M0 0V50Q150 150 300 50T600 50T900 50T1200 50T1500 50T1800 50T2100 50T2400 50V0Z" />
            </svg>
          )}
        </span>
      ))}
      {speaks && (
        <div
          className="preloader-words"
          style={
            {
              color: safeColor(settings.wordsColor, luminance(color) > 0.25 ? "#161514" : "#FFFFFF"),
              justifyContent: settings.textPlace === "top" ? "flex-start" : settings.textPlace === "bottom" ? "flex-end" : undefined,
              fontFamily: display.family,
              fontWeight: display.weight,
              // The more there is to say, the smaller it is said.
              "--size": size,
              "--type-scale": size * display.scale * (text.length > 80 ? 0.55 : text.length > 36 ? 0.75 : 1),
              textTransform: display.uppercase ? "uppercase" : undefined,
              letterSpacing: `${display.tracking}em`,
            } as CSSProperties
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- the logo's own file, transparency intact */}
          {logo && <img src={logo.url} alt="" className="preloader-in" style={{ "--n": 0 } as CSSProperties} />}
          {counts && (
            <span className="preloader-count preloader-in" style={{ "--n": -0.9 } as CSSProperties}>
              <span ref={number}>0</span>
              <small>%</small>
            </span>
          )}
          {words.length > 0 && (
            <span className="preloader-text">
              {lines.map((line, row) => (
                <span key={row} className="block min-h-[1em]">
                  {line.map((word, i) => (
                    <Fragment key={i}>
                      <span className="preloader-in" style={{ "--n": lines.slice(0, row).flat().length + i + (logo || counts ? 1 : 0) } as CSSProperties}>
                        {word}
                      </span>{" "}
                    </Fragment>
                  ))}
                </span>
              ))}
            </span>
          )}
          {counts && <span className="preloader-bar" />}
        </div>
      )}
    </div>
  );
}
