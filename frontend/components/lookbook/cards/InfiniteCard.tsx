"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Pause, Play } from "lucide-react";
import { aspectRatio, largeOf, naturalRatio, thumbOf, withAlpha } from "@/lib/lookbook/media";
import { rand, seedOf, smoothstep } from "@/lib/lookbook/random";
import type { DriftAmount, Fit, InfiniteCard as InfiniteCardType, Media } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { useEditable, useIsSelected, useRender } from "../context";
import { frameGap, isHandheld } from "../motion";
import { AddPhotosButton, CHROME, CardFrame, CardHeading, WORLD_HEIGHTS, cardRadius, onControl, pointOf, usePickPhoto } from "../parts";

/*
 * Every size and distance in the world is in focal lengths (the eye's distance to the picture plane),
 * so the world looks the same on any screen; only the last step turns it into pixels.
 */

/**
 * The world: an endless lattice of cells in every direction, some of them holding a photo. "Cloud"
 * scatters them loosely, at mixed sizes; "grid" lines them up in walls, one behind another.
 */
const LATTICES = {
  cloud: { x: 0.56, y: 0.5, z: 0.55, jitter: 0.85, size: [0.13, 0.27], presence: { few: 0.3, some: 0.45, many: 0.62 } },
  grid: { x: 0.44, y: 0.4, z: 0.9, jitter: 0.04, size: [0.27, 0.01], presence: { few: 0.55, some: 0.8, many: 1 } },
} as const;
type LatticeId = keyof typeof LATTICES;
/** Nearer than this, a photo is behind the eye. */
const NEAR = 0.15;
/** Farther than this, it is lost in the haze. Photos fade into the page from HAZE on. */
const FAR = 4.4;
const HAZE = 1.9;
/** A photo the eye is passing fades out over this distance, rather than filling the screen. */
const PASS = 0.35;
/** The nearest a clicked photo is flown to. Nearer, it would start to fade as one being passed. */
const FOCUS_NEAREST = 0.52;
/** How quickly the eye catches up with where it is going, per second. */
const RATE = 5;
/** The wheel: focal lengths per pixel of scroll. */
const WHEEL_STEP = 0.0045;
/** A drag moves the photos this far away exactly with the pointer; nearer ones more, farther ones less. */
const DRAG_DEPTH = 1.6;
/** Two fingers moving apart (or together) move ahead (or back) this much per focal length of spread. */
const PINCH = 2.2;
/** A clicked photo is flown to until it fills this share of the field. */
const FOCUS_FILL = 0.62;
/** The world drifts on by itself only after this long without a touch. */
const IDLE_MS = 5000;
/** How fast it drifts when it does, in focal lengths per second. */
const DRIFT = { off: 0, slow: 0.1, medium: 0.2, fast: 0.38 } as const;
/** The wheel steers the world only once this much of the field is on screen; until then it scrolls the page. */
const WHEEL_FROM = 0.6;
/** A photo fades in over this long once it has loaded, in ms. */
const FADE_MS = 450;
const MAX_DPR = 2;
/** Under each photo: a white print with a soft shadow and a hairline edge, so a product shot on white still reads as a photo. */
const PRINT = "#ffffff";
const PRINT_SHADOW = "rgba(17, 17, 17, 0.11)";
const PRINT_EDGE = "rgba(17, 17, 17, 0.07)";
/** The builder's stand-ins before any photo is added: a mix of landscape, square and portrait. */
const PLACEHOLDER_RATIOS = [1.5, 1, 0.8, 1.33, 0.75, 1.78];

type Photo = { media: Media; caption: string };
type Point3 = { x: number; y: number; z: number };

/** What the world draws and how it answers, from the card's settings. Read by the drawing loop every frame. */
type Settings = {
  lattice: LatticeId;
  amount: DriftAmount;
  /** The card's fine controls, as multipliers (1 is as designed). */
  density: number;
  photoSize: number;
  depth: number;
  photos: Photo[];
  /** Focal lengths per second it drifts on by itself when left alone; 0 for never. */
  drift: number;
  fit: Fit;
  /** The shape chosen for every photo, or null for each photo's own. */
  ratio: number | null;
  radius: number;
  placeholder: string;
  /** Takes the wheel. In the builder only once the card is selected, so the preview still scrolls past it. */
  wheel: boolean;
  /** Reduced motion: the eye jumps where it's sent instead of gliding, and never drifts. */
  still: boolean;
  seed: number;
};

type Live = { settings: Settings | null; paused: boolean; engage: () => void };

/** A photo as drawn this frame: where it is in the world, and where and how large on screen. */
type Tile = {
  key: string;
  photo: number;
  wx: number;
  wy: number;
  wz: number;
  ww: number;
  wh: number;
  x: number;
  y: number;
  w: number;
  h: number;
  dz: number;
  alpha: number;
};

type Loaded = { image: HTMLImageElement; ready: number };

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

function outline(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (r > 0.5 && typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** A photo into its frame: all of it ("whole"), or covering the frame ("fill"), trimmed by the clip. */
function drawFitted(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number, fit: Fit) {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  if (!iw || !ih) return;
  const scale = fit === "fill" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/**
 * Widths (device px) a photo is made ready at, each twice the last: never shrunk by more than half, it stays
 * crisp with the quickest scaling (the finer ones cost most of the frame rate). One shown larger than the last
 * is drawn directly: only the few nearest are.
 */
const PRINT_WIDTHS = [60, 120, 240, 480];
/** Room round a ready-made photo for its shadow, as a share of its width. */
const PRINT_MARGIN = 0.2;

/** A photo in its frame: on its print with the shadow and the hairline edge, or, for a cutout, on its own. `px` is the canvas's pixels per unit. */
function drawPhoto(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number, r: number, fit: Fit, print: boolean, px: number) {
  if (print) {
    // A canvas shadow isn't scaled by the transform, so its size is given in device pixels.
    const blur = Math.min(30, Math.max(3, w * 0.08));
    ctx.save();
    ctx.shadowColor = PRINT_SHADOW;
    ctx.shadowBlur = blur * px;
    ctx.shadowOffsetY = blur * 0.35 * px;
    ctx.fillStyle = PRINT;
    outline(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  outline(ctx, x, y, w, h, r);
  ctx.clip();
  drawFitted(ctx, image, x, y, w, h, fit);
  ctx.restore();
  if (print) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = PRINT_EDGE;
    outline(ctx, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0, r - 0.5));
    ctx.stroke();
  }
}

/**
 * The world and the eye looking into it, drawn on a canvas: dozens of photos at different depths as
 * page elements would each need a layer of their own and go soft as they grow, while a canvas redraws
 * each frame sharp and cheaply.
 *
 * Nothing about the world is stored. Each cell of the lattice decides from a repeatable random number
 * whether it holds a photo, where in the cell, how large and which one, so the world goes on forever
 * in every direction and is the same each time. Only the eye moves: the wheel (or a pinch) takes it
 * ahead or back, a drag slides it sideways and up or down, and a click flies it up to a photo. Left
 * alone a while, it drifts slowly on.
 */
function createWorld(canvas: HTMLCanvasElement, stage: HTMLElement, read: () => Live) {
  const ctx = canvas.getContext("2d");
  const gapMs = frameGap();
  /** The grid's walls are full, and a phone or a tablet can't redraw them all: it leaves out the last, faintest ones. */
  const handheld = isHandheld();
  let width = 0;
  let height = 0;
  let dpr = 1;
  /** Where the eye is, and where it is going: it glides from one to the other. */
  const eye: Point3 = { x: 0, y: 0, z: 0 };
  const goal: Point3 = { x: 0, y: 0, z: 0 };
  /** Where the mouse is, -1 to 1 from the centre, eased towards `aim`: the eye leans a little towards it. */
  const look = { x: 0, y: 0 };
  const aim = { x: 0, y: 0 };
  /** The photo the eye was last sent to, while it is still looking at it, and how deep in the world it is. */
  let focus: string | null = null;
  let focusZ = 0;
  let lastInput = -Infinity;
  let visible = true;
  /** How much of the field is on screen, 0–1: the wheel waits for most of it. */
  let shown = 1;
  let frame = 0;
  let last = 0;
  let wake = 0;
  let release = 0;
  /** What was drawn last, far to near: what a click lands on. */
  let drawn: Tile[] = [];
  const images = new Map<string, Loaded>();
  /** Photos made ready with their shadow and corners: doing that for a hundred of them every frame is what stutters. */
  const prints = new Map<string, HTMLCanvasElement>();
  /** How many more may be made this frame, so the first frames don't stall; the rest are drawn directly until their turn. */
  let printsLeft = 0;
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: { moved: boolean; button: number; startX: number; startY: number; lastX: number; lastY: number; spread: number } | null = null;

  const focal = () => Math.max(width, height) * 0.8;

  const load = (src: string) => {
    if (!src || images.has(src)) return;
    const image = new Image();
    image.decoding = "async";
    const loaded: Loaded = { image, ready: 0 };
    images.set(src, loaded);
    const done = () => {
      if (!image.naturalWidth) return;
      // With no frames to fade it in (a still world, a hidden tab), it shows at once.
      const settings = read().settings;
      const instant = !settings || settings.still || document.visibilityState !== "visible";
      loaded.ready = performance.now() - (instant ? FADE_MS : 0);
      draw(performance.now());
      kick();
    };
    image.src = src;
    image.decode().then(done, done);
  };

  /** The sharpest copy of a photo that has loaded, for how large it is on screen. */
  const imageFor = (media: Media, screenWidth: number) => {
    const small = images.get(thumbOf(media));
    const full = images.get(largeOf(media));
    const wantFull = screenWidth * dpr > 700 || !small;
    if (wantFull && full?.ready) return full;
    if (small?.ready) return small;
    return full?.ready ? full : null;
  };

  const printOf = (image: HTMLImageElement, tile: Tile, s: Settings, print: boolean) => {
    const size = PRINT_WIDTHS.find((entry) => tile.w * dpr <= entry);
    if (!size) return null;
    const key = `${size} ${image.src}`;
    const ready = prints.get(key);
    if (ready || printsLeft <= 0) return ready ?? null;
    printsLeft -= 1;
    const w = size / dpr;
    const h = (w * tile.h) / tile.w;
    const margin = w * PRINT_MARGIN;
    const made = document.createElement("canvas");
    made.width = Math.ceil((w + margin * 2) * dpr);
    made.height = Math.ceil((h + margin * 2) * dpr);
    const to = made.getContext("2d");
    if (!to) return null;
    to.scale(made.width / (w + margin * 2), made.height / (h + margin * 2));
    to.imageSmoothingQuality = "high";
    drawPhoto(to, image, margin, margin, w, h, Math.min(s.radius * (w / 300), w / 2, h / 2), s.fit, print, dpr);
    prints.set(key, made);
    return made;
  };

  const ratioOf = (s: Settings, media: Media | null, id: number) => {
    if (s.ratio) return s.ratio;
    if (!media) return PLACEHOLDER_RATIOS[Math.floor(rand(id, 6) * PLACEHOLDER_RATIOS.length)];
    const known = naturalRatio(media);
    if (known) return known;
    const image = images.get(thumbOf(media))?.image;
    return image?.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : 1;
  };

  /** Every photo in view, far to near. */
  const look3 = (): Point3 => ({ x: eye.x + look.x * 0.05, y: eye.y + look.y * 0.04, z: eye.z });
  const place = (s: Settings): Tile[] => {
    const tiles: Tile[] = [];
    if (!width || !height) return tiles;
    const lattice = LATTICES[s.lattice] ?? LATTICES.cloud;
    const presence = Math.min(1, (lattice.presence[s.amount] ?? lattice.presence.some) * s.density);
    // How far the eye sees, and where the haze begins, scale together.
    const reachShare = handheld && s.lattice === "grid" ? 0.82 : 1;
    const far = FAR * s.depth * reachShare;
    const haze = HAZE * s.depth * reachShare;
    const f = focal();
    const from = look3();
    const halfX = width / (2 * f);
    const halfY = height / (2 * f);
    const photos = s.photos.length;
    // Flying to a photo clears the way: whatever is in front of it fades, so nothing clouds the view.
    const clear = focus ? focusZ - from.z : 0;
    const kFrom = Math.floor((from.z + NEAR) / lattice.z);
    const kTo = Math.floor((from.z + far) / lattice.z);
    for (let k = kFrom; k <= kTo; k += 1) {
      // The layer's far side sees the most of it; a photo's half-size more at each edge.
      const reach = (k + 1) * lattice.z - from.z;
      if (reach <= NEAR) continue;
      const rx = halfX * reach + 0.3;
      const ry = halfY * reach + 0.3;
      const iFrom = Math.floor((from.x - rx) / lattice.x);
      const iTo = Math.floor((from.x + rx) / lattice.x);
      const jFrom = Math.floor((from.y - ry) / lattice.y);
      const jTo = Math.floor((from.y + ry) / lattice.y);
      if ((iTo - iFrom + 1) * (jTo - jFrom + 1) > 900) continue;
      for (let i = iFrom; i <= iTo; i += 1) {
        for (let j = jFrom; j <= jTo; j += 1) {
          const id = (s.seed ^ Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) | 0;
          if (rand(id, 1) >= presence) continue;
          const wz = (k + 0.5 + (rand(id, 4) - 0.5) * lattice.jitter) * lattice.z;
          const dz = wz - from.z;
          if (dz <= NEAR || dz >= far) continue;
          let alpha = smoothstep(NEAR, NEAR + PASS, dz) * (1 - smoothstep(haze, far, dz));
          if (clear > 0 && dz < clear - 0.03) alpha *= smoothstep(clear * 0.45, clear * 0.92, dz);
          if (alpha < 0.02) continue;
          const wx = (i + 0.5 + (rand(id, 2) - 0.5) * lattice.jitter) * lattice.x;
          const wy = (j + 0.5 + (rand(id, 3) - 0.5) * lattice.jitter) * lattice.y;
          const photo = photos ? Math.floor(rand(id, 7) * photos) : -1;
          const ratio = Math.min(2.2, Math.max(0.45, ratioOf(s, photo >= 0 ? s.photos[photo].media : null, id)));
          // More small photos than large ones, as in a real cloud of them.
          const size = (lattice.size[0] + lattice.size[1] * rand(id, 5) ** 1.6) * s.photoSize;
          const ww = size * Math.sqrt(ratio);
          const wh = size / Math.sqrt(ratio);
          const scale = f / dz;
          const x = width / 2 + (wx - from.x) * scale;
          const y = height / 2 + (wy - from.y) * scale;
          const w = ww * scale;
          const h = wh * scale;
          if (x + w / 2 < 0 || x - w / 2 > width || y + h / 2 < 0 || y - h / 2 > height) continue;
          tiles.push({ key: `${i},${j},${k}`, photo, wx, wy, wz, ww, wh, x, y, w, h, dz, alpha });
        }
      }
    }
    return tiles.sort((a, b) => b.dz - a.dz);
  };

  const draw = (now: number) => {
    const { settings: s } = read();
    if (!s || !ctx || !width || !height) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    drawn = place(s);
    printsLeft = 3;
    for (const tile of drawn) {
      const left = tile.x - tile.w / 2;
      const top = tile.y - tile.h / 2;
      // The card's corner radius belongs to a photo about 300px wide; nearer and farther ones scale it.
      const radius = Math.min(s.radius * (tile.w / 300), tile.w / 2, tile.h / 2);
      if (tile.photo < 0) {
        ctx.globalAlpha = tile.alpha;
        ctx.fillStyle = s.placeholder;
        outline(ctx, left, top, tile.w, tile.h, radius);
        ctx.fill();
        continue;
      }
      const media = s.photos[tile.photo].media;
      const loaded = imageFor(media, tile.w);
      if (!loaded) continue;
      const alpha = tile.alpha * Math.min(1, (now - loaded.ready) / FADE_MS);
      ctx.globalAlpha = alpha;
      // A cutout floats on its own; any other photo sits on a print.
      const ready = printOf(loaded.image, tile, s, !media.alpha);
      const margin = tile.w * PRINT_MARGIN;
      ctx.imageSmoothingQuality = ready ? "low" : "medium";
      if (ready) ctx.drawImage(ready, left - margin, top - margin, tile.w + margin * 2, tile.h + margin * 2);
      else drawPhoto(ctx, loaded.image, left, top, tile.w, tile.h, radius, s.fit, !media.alpha, dpr);
    }
    ctx.globalAlpha = 1;
  };

  /** The nearest photo at a point on screen, of those drawn. */
  const hitAt = (x: number, y: number): Tile | null => {
    const { settings: s } = read();
    if (!s) return null;
    for (let index = drawn.length - 1; index >= 0; index -= 1) {
      const tile = drawn[index];
      if (tile.alpha < 0.3) continue;
      if (tile.photo >= 0 && !imageFor(s.photos[tile.photo].media, tile.w)) continue;
      if (Math.abs(x - tile.x) <= tile.w / 2 && Math.abs(y - tile.y) <= tile.h / 2) return tile;
    }
    return null;
  };

  const gap = () => Math.abs(goal.x - eye.x) + Math.abs(goal.y - eye.y) + Math.abs(goal.z - eye.z);
  /** Close enough to where it was sent to count as there: a second click on the photo opens it. */
  const arrived = () => gap() < 0.03;

  /** Sends the eye up to a photo, until it fills most of the field. */
  const flyTo = (tile: Tile) => {
    const f = focal();
    const distance = Math.max(FOCUS_NEAREST, (tile.ww * f) / (FOCUS_FILL * width), (tile.wh * f) / (FOCUS_FILL * height));
    goal.x = tile.wx;
    goal.y = tile.wy;
    goal.z = tile.wz - distance;
    focus = tile.key;
    focusZ = tile.wz;
    // Close up, the small copy would look soft: the large one comes in behind it.
    const { settings: s } = read();
    if (s && tile.photo >= 0) load(largeOf(s.photos[tile.photo].media));
  };

  const touched = () => {
    lastInput = performance.now();
    read().engage();
  };

  const drifting = (s: Settings, paused: boolean, now: number) => s.drift > 0 && !s.still && !paused && !focus && now - lastInput > IDLE_MS;

  const busy = (s: Settings, paused: boolean, now: number) => {
    // Glides on until it is all but exactly there, then snaps the last hair (below).
    if (gesture || drifting(s, paused, now) || gap() > 0.0015) return true;
    if (Math.abs(aim.x - look.x) + Math.abs(aim.y - look.y) > 0.002) return true;
    for (const loaded of images.values()) if (loaded.ready && now - loaded.ready < FADE_MS) return true;
    return false;
  };

  const tick = (now: number) => {
    frame = 0;
    const { settings: s, paused } = read();
    if (!s || !visible) {
      last = 0;
      return;
    }
    if (last && now - last < gapMs) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (drifting(s, paused, now)) goal.z += s.drift * dt;
    if (s.still) {
      eye.x = goal.x;
      eye.y = goal.y;
      eye.z = goal.z;
    } else {
      const ease = 1 - Math.exp(-RATE * dt);
      eye.x += (goal.x - eye.x) * ease;
      eye.y += (goal.y - eye.y) * ease;
      eye.z += (goal.z - eye.z) * ease;
    }
    look.x += (aim.x - look.x) * Math.min(1, dt * 3);
    look.y += (aim.y - look.y) * Math.min(1, dt * 3);
    draw(now);
    if (busy(s, paused, now)) {
      frame = requestAnimationFrame(tick);
      return;
    }
    last = 0;
    if (gap() > 0) {
      eye.x = goal.x;
      eye.y = goal.y;
      eye.z = goal.z;
      draw(now);
    }
    // Still, but due to start drifting once it has been left alone long enough: wake up then.
    if (s.drift > 0 && !s.still && !paused && !focus) {
      window.clearTimeout(wake);
      wake = window.setTimeout(kick, Math.max(50, IDLE_MS - (now - lastInput) + 20));
    }
  };

  function kick() {
    if (frame || !visible) return;
    frame = requestAnimationFrame(tick);
  }

  return {
    /** The card's settings changed (or the world just opened): load new photos, draw, and move if need be. */
    sync() {
      const { settings: s } = read();
      if (!s) return;
      prints.clear();
      for (const photo of s.photos) load(thumbOf(photo.media));
      draw(performance.now());
      kick();
    },
    resize(w: number, h: number) {
      width = w;
      height = h;
      dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      prints.clear();
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      draw(performance.now());
    },
    seen(ratio: number) {
      shown = ratio;
      visible = ratio > 0;
      window.clearTimeout(release);
      if (visible) kick();
      // Left behind, not just scrolled past: the prints' memory goes back to the phone. They are made again on return.
      else release = window.setTimeout(() => prints.clear(), 10_000);
      if (!visible && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = 0;
      }
    },
    /** A wheel turn over the field: ahead or back (and sideways, for a trackpad's sideways swipe). Whether it was taken. */
    wheel(event: WheelEvent) {
      const { settings: s } = read();
      if (!s?.wheel || shown < WHEEL_FROM) return false;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
      touched();
      focus = null;
      goal.z += clamp(-event.deltaY * unit * WHEEL_STEP, 1.2);
      goal.x += clamp(event.deltaX * unit * WHEEL_STEP * 0.6, 0.8);
      kick();
      return true;
    },
    /** A key: ahead or back (z), or sideways (x). */
    nudge(x: number, z: number) {
      touched();
      focus = null;
      goal.x += x;
      goal.z += z;
      kick();
    },
    /** The photo the eye has flown up to, as an index among the card's photos, or -1. */
    focused() {
      const { settings: s } = read();
      if (!s || !focus || !arrived()) return -1;
      return drawn.find((tile) => tile.key === focus)?.photo ?? -1;
    },
    unfocus() {
      focus = null;
      kick();
    },
    press(id: number, x: number, y: number, button: number) {
      pointers.set(id, { x, y });
      touched();
      if (pointers.size === 1) gesture = { moved: false, button, startX: x, startY: y, lastX: x, lastY: y, spread: 0 };
      else if (gesture) {
        // A second finger: from here, a pinch. It is never a tap.
        const [a, b] = [...pointers.values()];
        gesture.moved = true;
        gesture.spread = Math.hypot(a.x - b.x, a.y - b.y);
        gesture.lastX = (a.x + b.x) / 2;
        gesture.lastY = (a.y + b.y) / 2;
      }
      stage.style.cursor = "grabbing";
      kick();
    },
    move(id: number, x: number, y: number, mouse: boolean) {
      const pointer = pointers.get(id);
      if (!pointer || !gesture) {
        if (!mouse || !width || !height) return;
        aim.x = Math.max(-1, Math.min(1, (x - width / 2) / (width / 2)));
        aim.y = Math.max(-1, Math.min(1, (y - height / 2) / (height / 2)));
        const hit = hitAt(x, y);
        stage.style.cursor = !hit ? "grab" : hit.key === focus && arrived() && read().settings?.photos.length ? "zoom-in" : "pointer";
        kick();
        return;
      }
      pointer.x = x;
      pointer.y = y;
      const f = focal();
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const spread = Math.hypot(a.x - b.x, a.y - b.y);
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        goal.z += ((spread - gesture.spread) / f) * PINCH;
        goal.x -= ((midX - gesture.lastX) / f) * DRAG_DEPTH;
        goal.y -= ((midY - gesture.lastY) / f) * DRAG_DEPTH;
        gesture.spread = spread;
        gesture.lastX = midX;
        gesture.lastY = midY;
      } else {
        if (!gesture.moved && Math.hypot(x - gesture.startX, y - gesture.startY) > 5) gesture.moved = true;
        if (gesture.moved) {
          // Grabbing the world: it follows the pointer, so the eye goes the other way.
          goal.x -= ((x - gesture.lastX) / f) * DRAG_DEPTH;
          goal.y -= ((y - gesture.lastY) / f) * DRAG_DEPTH;
        }
        gesture.lastX = x;
        gesture.lastY = y;
      }
      if (gesture.moved) {
        focus = null;
        touched();
      }
      kick();
    },
    /** The pointer lifted. A plain left click on a photo flies up to it; on the photo already flown to, it is returned to open. */
    release(id: number): number {
      const pointer = pointers.get(id);
      pointers.delete(id);
      if (!gesture) return -1;
      if (pointers.size > 0) {
        // One finger of a pinch lifted: the other carries on, as a drag.
        const [rest] = [...pointers.values()];
        gesture.lastX = rest.x;
        gesture.lastY = rest.y;
        return -1;
      }
      const ended = gesture;
      gesture = null;
      stage.style.cursor = "grab";
      kick();
      if (ended.moved || ended.button !== 0 || !pointer) return -1;
      const hit = hitAt(pointer.x, pointer.y);
      if (!hit) {
        focus = null;
        return -1;
      }
      if (hit.key === focus && arrived()) return hit.photo;
      flyTo(hit);
      kick();
      return -1;
    },
    cancel(id: number) {
      pointers.delete(id);
      if (pointers.size === 0) {
        gesture = null;
        stage.style.cursor = "grab";
      }
      kick();
    },
    leave() {
      aim.x = 0;
      aim.y = 0;
      kick();
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      window.clearTimeout(wake);
      window.clearTimeout(release);
      images.clear();
    },
  };
}

type World = ReturnType<typeof createWorld>;

/**
 * An endless 3D world of photos, the near ones large, the far ones small and fading into the page.
 * Scrolling the wheel over it moves ahead or back, dragging (with either mouse button) slides the view
 * left, right, up and down, and a click flies up to a photo; a second click opens it full screen. On a
 * phone: pinch to move ahead or back, drag sideways, tap a photo. Left alone, it drifts slowly on.
 */
export function InfiniteCard({ card }: { card: InfiniteCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, openZoom } = useRender();
  const editable = useEditable();
  const pickPhoto = usePickPhoto(card.id);
  const photos = useMemo(() => card.items.flatMap((item) => (item.media ? [{ media: item.media, caption: item.caption }] : [])), [card.items]);
  const [paused, setPaused] = useState(false);
  /** Someone has moved through the world: the hint on how to has done its job. */
  const [engaged, setEngaged] = useState(false);
  // The elements themselves, not refs: the card frame can swap them for new ones without this card
  // remounting (the builder re-keys a card's entrance when going to Preview), and the world must
  // follow onto the new canvas.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const world = useRef<World | null>(null);
  const live = useRef<Live>({ settings: null, paused: false, engage: () => {} });

  const interactive = mode !== "thumbnail";
  const zoomable = mode === "public" || mode === "preview";
  const selected = useIsSelected(card.id);
  const drift = DRIFT[card.speed] ?? DRIFT.slow;
  const driftOn = interactive && !reduceMotion && drift > 0;
  const radius = cardRadius(card.style, theme);
  const placeholder = withAlpha(theme.colors.text, theme.dark ? 0.14 : 0.07);
  const settings = useMemo<Settings>(
    () => ({
      lattice: card.style.variant === "grid" ? "grid" : "cloud",
      amount: card.amount,
      density: Math.max(0.1, (card.density ?? 100) / 100),
      photoSize: Math.max(0.3, (card.photoSize ?? 100) / 100),
      depth: Math.max(0.4, (card.depth ?? 100) / 100),
      photos,
      drift: driftOn ? drift : 0,
      fit: card.style.fit,
      ratio: aspectRatio(card.style.aspect),
      radius,
      placeholder,
      wheel: interactive && (mode !== "edit" || selected),
      still: reduceMotion,
      seed: seedOf(card.id),
    }),
    [card.style.variant, card.amount, card.density, card.photoSize, card.depth, photos, driftOn, drift, card.style.fit, card.style.aspect, radius, placeholder, interactive, mode, selected, reduceMotion, card.id]
  );

  useLayoutEffect(() => {
    live.current = { settings, paused, engage: () => setEngaged(true) };
    world.current?.sync();
  }, [settings, paused]);

  useEffect(() => {
    if (!stage || !canvas) return;
    const current = createWorld(canvas, stage, () => live.current);
    world.current = current;
    current.resize(stage.clientWidth, stage.clientHeight);
    current.sync();

    const resize = new ResizeObserver(([entry]) => current.resize(entry.contentRect.width, entry.contentRect.height));
    resize.observe(stage);
    const sight =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => current.seen(entry.isIntersecting ? entry.intersectionRatio : 0), {
            root: scrollRoot?.current ?? null,
            threshold: [0, 0.2, 0.4, WHEEL_FROM, 0.8, 1],
          });
    sight?.observe(stage);
    // By hand, not through React: React's wheel listener is passive and could not keep the page from scrolling.
    const onWheel = (event: WheelEvent) => {
      if (current.wheel(event)) event.preventDefault();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      resize.disconnect();
      sight?.disconnect();
      stage.removeEventListener("wheel", onWheel);
      current.destroy();
      if (world.current === current) world.current = null;
    };
  }, [stage, canvas, scrollRoot]);

  if (mode === "public" && photos.length === 0) return null;

  const zoom = (index: number) => openZoom(photos, index);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const current = world.current;
    if (!current) return;
    if (event.key === "ArrowUp") current.nudge(0, 0.45);
    else if (event.key === "ArrowDown") current.nudge(0, -0.45);
    else if (event.key === "ArrowLeft") current.nudge(-0.3, 0);
    else if (event.key === "ArrowRight") current.nudge(0.3, 0);
    else if (event.key === "Escape") current.unfocus();
    else if (event.key === " " && driftOn) setPaused((value) => !value);
    else if (event.key === "Enter" && zoomable && photos.length) {
      const index = current.focused();
      zoom(index >= 0 ? index : 0);
    } else return;
    event.preventDefault();
  };

  const tall = WORLD_HEIGHTS[card.height] ?? WORLD_HEIGHTS.m;
  const hint =
    mode === "edit" && !selected
      ? "Click the card, then scroll to move through it"
      : "Scroll to move · drag to look around · click a photo";

  return (
    <CardFrame card={card}>
      <CardHeading card={card} placeholder="Gallery title" className="mb-6 @2xl:mb-8" style={{ paddingInline: "var(--lb-edge)" }} />
      <div
        ref={setStage}
        role="group"
        aria-roledescription="3D gallery"
        aria-label={
          photos.length
            ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"} in 3D. Up and down arrows move ahead and back, left and right look sideways, Enter opens the photos full screen${driftOn ? ", Space pauses the drift" : ""}.`
            : "Infinite gallery"
        }
        tabIndex={interactive ? 0 : -1}
        onKeyDown={interactive ? onKeyDown : undefined}
        onContextMenu={interactive ? (event) => event.preventDefault() : undefined}
        onPointerDown={(event) => {
          if (!interactive || (event.button !== 0 && event.button !== 2) || onControl(event.target)) return;
          const { x, y } = pointOf(event);
          world.current?.press(event.pointerId, x, y, event.button);
          // Keeps a drag going past the field's edge. A pointer that has already gone (a very quick tap) can't be held.
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            /* nothing to hold */
          }
        }}
        onPointerMove={(event) => {
          if (!interactive) return;
          const { x, y } = pointOf(event);
          world.current?.move(event.pointerId, x, y, event.pointerType === "mouse");
        }}
        onPointerUp={(event) => {
          const open = world.current?.release(event.pointerId) ?? -1;
          if (open >= 0 && zoomable) zoom(open);
        }}
        onPointerCancel={(event) => world.current?.cancel(event.pointerId)}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") world.current?.leave();
        }}
        className="relative w-full select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[rgba(120,120,120,0.5)]"
        style={{
          height: `calc(var(--lb-screen) * ${tall.share})`,
          minHeight: tall.min,
          // Sideways drags and pinches move through the world; a plain swipe up or down still scrolls the page on a phone.
          touchAction: "pan-y",
          borderRadius: card.style.width === "full" ? 0 : radius,
          cursor: interactive ? "grab" : undefined,
        }}
      >
        <canvas ref={setCanvas} aria-hidden className="absolute inset-0 block h-full w-full" />

        {interactive && !engaged && photos.length > 0 && (
          <p
            className="lb-ui pointer-events-none absolute bottom-3 left-1/2 z-10 max-w-[calc(100%-7rem)] -translate-x-1/2 truncate rounded-full px-3 py-1.5 text-[11.5px] font-medium"
            style={CHROME}
          >
            {hint}
          </p>
        )}

        {editable && (
          <AddPhotosButton
            large={!photos.length}
            className={cn("absolute z-10", photos.length ? "bottom-3 left-3" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2")}
            onAdd={() => pickPhoto("infinite:add")}
          />
        )}

        {driftOn && photos.length > 0 && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setPaused((value) => !value);
            }}
            aria-label={paused ? "Let the gallery drift" : "Stop the gallery drifting"}
            title={paused ? "Drift" : "Stop drifting"}
            className="lb-ui absolute bottom-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-90"
            style={CHROME}
          >
            {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
          </button>
        )}
      </div>
    </CardFrame>
  );
}
