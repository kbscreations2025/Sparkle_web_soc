"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Pause, Play } from "lucide-react";
import { responsiveSources, safeColor, thumbOf, withAlpha } from "@/lib/lookbook/media";
import { rand, seedOf, smoothstep } from "@/lib/lookbook/random";
import type { DriftAmount, Media, PassageCard as PassageCardType } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { useEditable, useRender } from "../context";
import { Txt } from "../EditableText";
import { CardFrame, Eyebrow, Title, cardRadius, justifyFor } from "../parts";

/**
 * The passage is a grid: rings of cells along its length, one cell deep each. Photos hang in the first
 * TILE_SEGMENTS rings, which repeat out of sight in the haze; the grid's lines run on for LINE_SEGMENTS,
 * to the vanishing point.
 */
const TILE_SEGMENTS = 14;
const LINE_SEGMENTS = 32;
/** Rows of cells up each side wall, and columns across the floor and ceiling (fewer on a narrow screen); cells round the tube. */
const WALL_ROWS = 3;
const FLOOR_COLS = 4;
const FLOOR_COLS_NARROW = 2;
const TUBE_CELLS = 12;
/** A photo sits inside its cell with this much space all round, as a share of the cell. */
const CELL_INSET = 0.07;
/** Cells per second it walks on by itself: a calm stroll. */
const WALK = { off: 0, slow: 0.4, medium: 0.7, fast: 1.1 } as const;
/** The chance a cell holds something, by how full the passage is. Empty cells keep their lines. */
const PRESENCE = { few: 0.32, some: 0.5, many: 0.7 } as const;
/** How far the view leans towards the mouse: the vanishing point moves this share of the width and height. */
const LEAN_X = 0.08;
const LEAN_Y = 0.06;
/** The walk's gentle step: the eye rises and falls by up to this many pixels, a step every this share of a cell. */
const STEP_HEIGHT = 2.5;
const STEP_LENGTH = 0.6;
/** Of the places that hold something, the share hung with a panel of colour instead of a photo. */
const TILE_SHARE = 0.2;
/** The passage's height, as a share of one screen, and the least it may be. Never the whole screen, so the page scrolls past. */
const HEIGHTS = { s: { share: 0.55, min: "20rem" }, m: { share: 0.72, min: "24rem" }, l: { share: 0.86, min: "28rem" } } as const;
/** How long a photo takes to lift off the wall to the front, and to go back, in ms. */
const FLY_MS = 720;
/** The flat, sharp copy of a lifted photo fades in over (and out from) its 3D self this fast, in ms. */
const SWAP_MS = 160;
/** A lifted photo fills up to this share of the passage (a phone gets more of its narrow width). */
const OPEN_FILL = 0.6;
const OPEN_FILL_NARROW = 0.86;
/** Pixels of travel per pixel of wheel, and per pixel dragged. */
const WHEEL_TRAVEL = 1.1;
const DRAG_TRAVEL = 1.6;
/** Under the mouse, a photo slows the glide to this share of its speed, so it can be caught. */
const HOVER_SPEED = 0.3;
/** The wheel moves through the passage only once this much of it is on screen; until then it scrolls the page. */
const WHEEL_FROM = 0.6;
const EASE_OUT = "cubic-bezier(0.22, 0.8, 0.24, 1)";
/** Behind each photo: a white print with a hairline edge, so a product shot on white still reads as a photo hung on the wall. */
const PRINT = "#ffffff";
const PRINT_EDGE = "inset 0 0 0 1px rgba(17, 17, 17, 0.08)";

type Photo = { id: string; media: Media; caption: string };
type LiftPhase = "flying" | "open" | "closing";

/** The passage's size and its grid, in CSS pixels, from the room it has. */
type Geometry = {
  width: number;
  height: number;
  /** The eye's distance from the screen: the CSS perspective. */
  perspective: number;
  /** A cell's depth along the passage (one ring of the grid), and the photos' whole run before it repeats. */
  depth: number;
  length: number;
  /** How far the grid's lines run on into the distance. */
  lineLength: number;
  /** Columns across the floor and ceiling, and a cell's width there; a wall cell's height; a tube cell's width. */
  cols: number;
  cellAcross: number;
  cellUp: number;
  chord: number;
  /** How far in front of the screen a ring is when it passes out of sight behind the eye, and starts again far off. */
  reach: number;
  halfW: number;
  halfH: number;
  /** The tube's radius. */
  radius: number;
};

/** Something hung in a cell of the passage: where, how large, and what. */
type Spec = {
  key: string;
  segment: number;
  /** Its place on the walls: the transform after the passage's depth. */
  base: string;
  w: number;
  h: number;
  /** How long it is along the passage: it is out of sight once wholly in front of the screen. */
  along: number;
  kind: "photo" | "tile" | "blank";
  photo: number;
};

function geometryOf(width: number, height: number): Geometry {
  const perspective = Math.max(width, height) * 0.85;
  const cols = width < 560 ? FLOOR_COLS_NARROW : FLOOR_COLS;
  const cellAcross = width / cols;
  const cellUp = height / WALL_ROWS;
  const depth = (cellAcross + cellUp) / 2;
  const radius = Math.min(width, height) / 2;
  return {
    width,
    height,
    perspective,
    depth,
    length: TILE_SEGMENTS * depth,
    lineLength: LINE_SEGMENTS * depth,
    cols,
    cellAcross,
    cellUp,
    chord: 2 * radius * Math.sin(Math.PI / TUBE_CELLS),
    reach: depth * 1.05,
    halfW: width / 2,
    halfH: height / 2,
    radius,
  };
}

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** How clearly a photo this far beyond the screen shows: it comes out of the haze far off; near, and passing, it stays solid. */
function haze(distance: number, g: Geometry) {
  return 1 - smoothstep(0.5 * g.length, 0.95 * g.length, distance);
}

/** A width ÷ height fitted into a box. */
function fit(ratio: number, boxW: number, boxH: number) {
  return ratio > boxW / boxH ? { w: boxW, h: boxW / ratio } : { w: boxH * ratio, h: boxH };
}

/**
 * Everything hung in the passage, cell by cell: which cells hold something (a repeatable random
 * choice, so the passage is the same on every visit), the photos in turn so each appears as often as
 * the next. Each sits neatly in its cell, the cell's own shape less a small margin, so the walls read
 * as a gallery's hang; the photo inside follows the card's Fit.
 */
function layoutOf(g: Geometry, photos: Photo[], seed: number, amount: DriftAmount, tube: boolean, tiles: boolean): Spec[] {
  const specs: Spec[] = [];
  const presence = PRESENCE[amount] ?? PRESENCE.some;
  const keep = 1 - 2 * CELL_INSET;
  const cells = tube ? TUBE_CELLS : WALL_ROWS * 2 + g.cols * 2;
  let next = 0;
  for (let segment = 0; segment < TILE_SEGMENTS; segment += 1) {
    for (let cell = 0; cell < cells; cell += 1) {
      const id = (seed ^ Math.imul(segment + 1, 73856093) ^ Math.imul(cell + 1, 19349663)) | 0;
      if (rand(id, 1) >= presence) continue;
      const kind: Spec["kind"] = photos.length === 0 ? "blank" : tiles && rand(id, 2) < TILE_SHARE ? "tile" : "photo";
      const photo = kind === "photo" ? next++ % photos.length : -1;
      let w: number;
      let h: number;
      let base: string;
      let along: number;
      if (tube) {
        // Round the tube: a cell's width runs round it, its length along it.
        const angle = (cell + 0.5) * (360 / TUBE_CELLS);
        w = g.chord * keep;
        h = g.depth * keep;
        along = h;
        base = `rotateZ(${angle.toFixed(2)}deg) translateY(${g.radius.toFixed(1)}px) rotateX(90deg)`;
      } else if (cell < WALL_ROWS * 2) {
        // A side wall: a cell's width runs along the passage, its height up the wall.
        const left = cell < WALL_ROWS;
        const y = -g.halfH + g.cellUp * ((cell % WALL_ROWS) + 0.5);
        w = g.depth * keep;
        h = g.cellUp * keep;
        along = w;
        base = left
          ? `translate3d(${(-g.halfW).toFixed(1)}px, ${y.toFixed(1)}px, 0px) rotateY(90deg)`
          : `translate3d(${g.halfW.toFixed(1)}px, ${y.toFixed(1)}px, 0px) rotateY(-90deg)`;
      } else {
        // The floor or the ceiling: a cell's width runs across the passage, its height along it.
        const index = cell - WALL_ROWS * 2;
        const floor = index < g.cols;
        const x = -g.halfW + g.cellAcross * ((index % g.cols) + 0.5);
        w = g.cellAcross * keep;
        h = g.depth * keep;
        along = h;
        base = floor
          ? `translate3d(${x.toFixed(1)}px, ${g.halfH.toFixed(1)}px, 0px) rotateX(90deg)`
          : `translate3d(${x.toFixed(1)}px, ${(-g.halfH).toFixed(1)}px, 0px) rotateX(-90deg)`;
      }
      specs.push({ key: `${segment}-${cell}`, segment, base, w, h, along, kind, photo });
    }
  }
  return specs;
}

/** Where a lifted photo of this shape sits at the front: centred, a little high to leave room for its name. */
function openRect(ratio: number, g: Geometry) {
  const share = g.width < 560 ? OPEN_FILL_NARROW : OPEN_FILL;
  const { w, h } = fit(ratio, g.width * share, g.height * OPEN_FILL);
  const lift = Math.min(28, g.height * 0.05);
  return { w, h, left: (g.width - w) / 2, top: (g.height - h) / 2 - lift };
}

/** The transform that brings a hung photo to the front, flat and as large as `openRect`. */
function frontOf(spec: Spec, g: Geometry) {
  const rect = openRect(spec.w / spec.h, g);
  const scale = rect.w / spec.w;
  const z = g.perspective * (1 - 1 / scale);
  const y = (rect.top + rect.h / 2 - g.height / 2) / scale;
  return `translate3d(0px, ${y.toFixed(2)}px, ${z.toFixed(2)}px)`;
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** "r, g, b" of a colour, for strokes whose opacity changes with depth. */
const rgbOf = (hex: string) => withAlpha(hex, 1).replace(/^rgba\((.*), 1\)$/, "$1");

/** A click on a button or on words being edited belongs to them, not to the passage. */
function onControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, [contenteditable='true']"));
}

type Live = {
  geometry: Geometry | null;
  byKey: Map<string, Spec>;
  /** Segments per second, or 0 when it doesn't glide by itself. */
  glide: number;
  paused: boolean;
  /** Reduced motion or a template card: moves only when moved, and jumps rather than eases. */
  still: boolean;
  /** The photo lifted off the wall, which the glide leaves alone. */
  lifted: string | null;
  /** Takes the wheel. In the builder only once the card is selected, so the preview still scrolls past it. */
  wheel: boolean;
  tube: boolean;
  lineRgb: string;
  engage: () => void;
};

type Api = {
  kick: () => void;
  place: () => void;
  nudge: (by: number) => void;
  hover: (on: boolean) => void;
  /** The transform that hangs a photo back on its wall, where the passage has got to. */
  wallOf: (spec: Spec) => string;
  press: (id: number, x: number, y: number) => void;
  /** Whether the pointer has moved far enough to be a drag (from then on it steers, rather than taps). */
  move: (id: number, x: number, y: number) => boolean;
  release: (id: number) => void;
  /** The mouse at a point over the passage: the view leans towards it. */
  aim: (x: number, y: number) => void;
  /** The mouse has gone: the view straightens. */
  leave: () => void;
};

/**
 * A passage of photos: a corridor (or a round tube) whose walls, floor and ceiling are hung with
 * photos, gliding slowly on so the photos come towards the viewer and pass by, round and round. The
 * wheel or a drag moves ahead or back.
 *
 * The walls and their photos are page elements placed in 3D by the browser (each photo lies truly in
 * perspective on its wall), moved by one loop; the wall lines are drawn on a canvas behind, from the
 * same perspective. A tap on a photo lifts that very element off its wall and flies it to the front,
 * turning to face the viewer as it comes; there a sharp flat copy takes its place, with the photo's
 * name and its place ("07 / 08") under it, and the arrows step through the rest.
 */
export function PassageCard({ card }: { card: PassageCardType }) {
  const { mode, theme, reduceMotion, scrollRoot, editor, openZoom } = useRender();
  const editable = useEditable();
  const photos = useMemo<Photo[]>(
    () => card.items.flatMap((item) => (item.media ? [{ id: item.id, media: item.media, caption: item.caption }] : [])),
    [card.items]
  );
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The stage itself, not a ref: the card frame can swap it (and all inside it) for new elements
  // without this card remounting (the builder re-keys a card's entrance when going to Preview), and
  // the loop must follow. Its canvas and its 3D world are found inside it.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [lift, setLift] = useState<{ key: string; photo: number; phase: LiftPhase } | null>(null);
  /** The photo shown at the front: the lifted one, or another the arrows stepped to. */
  const [shown, setShown] = useState(0);
  /** How far the passage has come, in pixels, and how far it is going (the wheel and drags ease towards it). */
  const travel = useRef({ at: 0, goal: 0 });
  const api = useRef<Api | null>(null);
  const timers = useRef<number[]>([]);

  const interactive = mode !== "thumbnail";
  const zoomable = mode === "public" || mode === "preview";
  const selected = editor?.selectedId === card.id;
  const tube = card.style.variant === "tube";
  const glideSpeed = WALK[card.speed] ?? WALK.slow;
  const gliding = interactive && !reduceMotion && glideSpeed > 0;
  const radius = cardRadius(card.style, theme);
  const tileColor = safeColor(card.tileColor, "#7B61F0");
  const lineRgb = rgbOf(theme.colors.text);
  const geometry = useMemo(() => (size.width && size.height ? geometryOf(size.width, size.height) : null), [size.width, size.height]);
  const seed = useMemo(() => seedOf(card.id), [card.id]);
  const specs = useMemo(
    () => (geometry ? layoutOf(geometry, photos, seed, card.amount, tube, card.showTiles) : []),
    [geometry, photos, seed, card.amount, tube, card.showTiles]
  );
  const byKey = useMemo(() => new Map(specs.map((spec) => [spec.key, spec])), [specs]);

  const live = useRef<Live>({
    geometry: null,
    byKey: new Map(),
    glide: 0,
    paused: false,
    still: true,
    lifted: null,
    wheel: false,
    tube: false,
    lineRgb: "0, 0, 0",
    engage: () => {},
  });
  // What the loop works from, kept current after every render; and every new or moved element placed
  // before it is painted.
  useLayoutEffect(() => {
    live.current = {
      geometry,
      byKey,
      glide: gliding ? glideSpeed : 0,
      paused,
      still: reduceMotion || !interactive,
      lifted: lift?.key ?? null,
      wheel: interactive && (mode !== "edit" || selected),
      tube,
      lineRgb,
      engage: () => setEngaged(true),
    };
    api.current?.place();
    api.current?.kick();
  });

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    const canvas = stage?.querySelector<HTMLCanvasElement>("[data-passage-lines]");
    const world = stage?.querySelector<HTMLDivElement>("[data-passage-world]");
    if (!stage || !canvas || !world) return;
    // The stage again, as the loop writes to it: its perspective origin follows the lean and the step.
    const host = world.parentElement as HTMLElement;
    const ctx = canvas.getContext("2d");
    const motion = travel.current;
    let frame = 0;
    let last = 0;
    let visible = true;
    let seen = 1;
    let slow = 1;
    let hovered = false;
    let dpr = 1;
    let drag: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null;
    /** Where the mouse is (-1 to 1 from the centre), and how far the view leans towards it, eased. */
    const aim = { x: 0, y: 0 };
    const lean = { x: 0, y: 0 };
    /** How much of the walk's step is showing: none when standing still, all of it when walking. */
    let stride = 0;

    /** The point the passage runs away to: the centre, leaned towards the mouse, rising and falling with each step. */
    const originOf = (g: Geometry, s: Live) => {
      const step = (motion.at / (g.depth * STEP_LENGTH)) * Math.PI;
      const rise = s.still ? 0 : Math.min(STEP_HEIGHT, g.height * 0.006) * stride;
      return {
        x: g.halfW + lean.x * g.width * LEAN_X + Math.sin(step) * rise * 0.5,
        y: g.halfH + lean.y * g.height * LEAN_Y + Math.sin(step * 2) * rise,
      };
    };

    const drawLines = (g: Geometry, s: Live, origin: { x: number; y: number }) => {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.width, g.height);
      ctx.lineWidth = 1;
      const P = g.perspective;
      // As the browser does it: a point of the passage, from the perspective origin, scaled by its depth.
      const project = (x: number, y: number, z: number) => {
        const k = P / (P - z);
        return [origin.x + (g.halfW + x - origin.x) * k, origin.y + (g.halfH + y - origin.y) * k] as const;
      };
      // A frame round the passage where each ring of cells starts, on into the distance.
      const first = mod(-motion.at, g.depth);
      for (let ring = 0; ring <= LINE_SEGMENTS; ring += 1) {
        const distance = first + ring * g.depth - g.reach;
        const alpha = 1 - smoothstep(0.3 * g.lineLength, 0.92 * g.lineLength, distance);
        if (alpha < 0.02) continue;
        const z = -distance;
        if (z >= P * 0.9) continue;
        ctx.strokeStyle = `rgba(${s.lineRgb}, ${(alpha * 0.16).toFixed(3)})`;
        ctx.beginPath();
        if (s.tube) {
          const [ox, oy] = project(0, 0, z);
          ctx.arc(ox, oy, g.radius * (P / (P - z)), 0, Math.PI * 2);
        } else {
          const [x0, y0] = project(-g.halfW, -g.halfH, z);
          const [x1, y1] = project(g.halfW, g.halfH, z);
          ctx.rect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
        }
        ctx.stroke();
      }
      // The lines running along it, fading into the distance: the grid's lanes, or the tube's seams.
      const rails: [number, number][] = [];
      if (s.tube) {
        for (let cell = 0; cell < TUBE_CELLS; cell += 1) {
          const angle = (cell * 2 * Math.PI) / TUBE_CELLS;
          rails.push([-g.radius * Math.sin(angle), g.radius * Math.cos(angle)]);
        }
      } else {
        for (let col = 0; col <= g.cols; col += 1) {
          const x = -g.halfW + col * g.cellAcross;
          rails.push([x, g.halfH], [x, -g.halfH]);
        }
        for (let row = 1; row < WALL_ROWS; row += 1) {
          const y = -g.halfH + row * g.cellUp;
          rails.push([-g.halfW, y], [g.halfW, y]);
        }
      }
      const nearZ = g.reach;
      const farZ = g.reach - g.lineLength;
      for (const [x, y] of rails) {
        const [ax, ay] = project(x, y, nearZ);
        const [bx, by] = project(x, y, farZ);
        const gradient = ctx.createLinearGradient(ax, ay, bx, by);
        gradient.addColorStop(0, `rgba(${s.lineRgb}, 0.15)`);
        gradient.addColorStop(0.55, `rgba(${s.lineRgb}, 0.08)`);
        gradient.addColorStop(1, `rgba(${s.lineRgb}, 0)`);
        ctx.strokeStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    };

    /** Where a ring's cells hang now: their centre's place in depth (negative: beyond the screen). */
    const zOf = (spec: Spec, g: Geometry) => g.reach - mod(spec.segment * g.depth - motion.at, g.length) - g.depth / 2;
    const wallOf = (spec: Spec) => {
      const g = live.current.geometry;
      return g ? `translateZ(${zOf(spec, g).toFixed(1)}px) ${spec.base}` : spec.base;
    };

    const place = () => {
      const s = live.current;
      const g = s.geometry;
      if (!g) return;
      const origin = originOf(g, s);
      host.style.perspectiveOrigin = `${origin.x.toFixed(2)}px ${origin.y.toFixed(2)}px`;
      for (const child of world.children) {
        const element = child as HTMLElement;
        const key = element.dataset.tile;
        if (!key || key === s.lifted) continue;
        const spec = s.byKey.get(key);
        if (!spec) continue;
        const z = zOf(spec, g);
        // Out of sight once wholly in front of the screen: walked past, it has gone out at the edges.
        const gone = z - spec.along / 2 > 0;
        const alpha = gone ? 0 : haze(-z, g);
        element.style.transform = `translateZ(${z.toFixed(1)}px) ${spec.base}`;
        element.style.opacity = alpha.toFixed(3);
        element.style.visibility = alpha < 0.01 ? "hidden" : "visible";
      }
      drawLines(g, s, origin);
    };

    const tick = (now: number) => {
      frame = 0;
      const s = live.current;
      if (!s.geometry || !visible) {
        last = 0;
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      slow += ((hovered ? HOVER_SPEED : 1) - slow) * Math.min(1, dt * 4);
      const walking = !s.still && !s.paused && !s.lifted && s.glide > 0 && !drag?.moved;
      if (walking) motion.goal += s.glide * s.geometry.depth * slow * dt;
      motion.at = s.still ? motion.goal : motion.at + (motion.goal - motion.at) * (1 - Math.exp(-6 * dt));
      if (Math.abs(motion.goal - motion.at) < 0.05) motion.at = motion.goal;
      // A lifted photo is placed for a straight-on view: the lean straightens quickly while it flies.
      const target = s.lifted || s.still ? { x: 0, y: 0 } : aim;
      const leanRate = Math.min(1, dt * (s.lifted ? 10 : 3));
      lean.x += (target.x - lean.x) * leanRate;
      lean.y += (target.y - lean.y) * leanRate;
      stride += ((walking ? 1 : 0) - stride) * Math.min(1, dt * 2);
      place();
      const leaning = Math.abs(target.x - lean.x) + Math.abs(target.y - lean.y) > 0.001;
      const stepping = stride > 0.002 && !walking;
      if (walking || motion.at !== motion.goal || drag || leaning || stepping) frame = requestAnimationFrame(tick);
      else last = 0;
    };

    const kick = () => {
      if (!frame && visible) frame = requestAnimationFrame(tick);
    };

    api.current = {
      kick,
      place,
      wallOf,
      nudge: (by) => {
        if (live.current.lifted) return;
        motion.goal += by;
        live.current.engage();
        kick();
      },
      hover: (on) => {
        hovered = on;
        kick();
      },
      press: (id, x, y) => {
        drag = { id, x, y, startX: x, startY: y, moved: false };
      },
      move: (id, x, y) => {
        if (!drag || drag.id !== id) return false;
        if (!drag.moved && Math.hypot(x - drag.startX, y - drag.startY) > 6) {
          drag.moved = true;
          live.current.engage();
        }
        if (drag.moved && !live.current.lifted) {
          // Drag left or up to go on into the passage, right or down to come back.
          motion.goal += (-(x - drag.x) - (y - drag.y)) * DRAG_TRAVEL;
          kick();
        }
        drag.x = x;
        drag.y = y;
        return drag.moved;
      },
      release: (id) => {
        if (drag?.id === id) drag = null;
        kick();
      },
      aim: (x, y) => {
        const g = live.current.geometry;
        if (!g) return;
        aim.x = Math.max(-1, Math.min(1, (x - g.halfW) / g.halfW));
        aim.y = Math.max(-1, Math.min(1, (y - g.halfH) / g.halfH));
        kick();
      },
      leave: () => {
        aim.x = 0;
        aim.y = 0;
        hovered = false;
        kick();
      },
    };

    const resize = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
      place();
    });
    resize.observe(stage);

    const sight =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              seen = entry.isIntersecting ? entry.intersectionRatio : 0;
              visible = seen > 0;
              if (visible) kick();
              else if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
                last = 0;
              }
            },
            { root: scrollRoot?.current ?? null, threshold: [0, 0.2, 0.4, WHEEL_FROM, 0.8, 1] }
          );
    sight?.observe(stage);

    // By hand, not through React: React's wheel listener is passive and could not keep the page from scrolling.
    const onWheel = (event: WheelEvent) => {
      const s = live.current;
      if (!s.wheel || s.lifted || !s.geometry || seen < WHEEL_FROM) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? s.geometry.height : 1;
      // The wheel rolled up (away) goes on into the passage; rolled down, back.
      motion.goal += Math.max(-420, Math.min(420, -event.deltaY * unit * WHEEL_TRAVEL));
      s.engage();
      kick();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });

    place();
    kick();
    return () => {
      resize.disconnect();
      sight?.disconnect();
      stage.removeEventListener("wheel", onWheel);
      if (frame) cancelAnimationFrame(frame);
      api.current = null;
    };
  }, [stage, scrollRoot]);

  // Lifting a photo off its wall, and hanging it back: the very element flies, by a CSS transition
  // between its place on the wall and its place at the front, so it turns to face the viewer as it comes.
  useEffect(() => {
    if (!lift || !stage || !geometry) return;
    const element = stage.querySelector<HTMLElement>(`[data-passage-world] [data-tile="${lift.key}"]`);
    const spec = byKey.get(lift.key);
    if (!element || !spec) return;
    const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
    const flight = reduceMotion ? "" : `transform ${FLY_MS}ms ${EASE_OUT}`;
    if (lift.phase === "flying") {
      element.style.visibility = "visible";
      element.style.opacity = "1";
      element.style.transition = flight;
      // Its place on the wall is the flight's start: committed before the front is set.
      void element.offsetWidth;
      element.style.transform = frontOf(spec, geometry);
      later(() => setLift((current) => (current?.key === lift.key ? { ...current, phase: "open" } : current)), reduceMotion ? 0 : FLY_MS);
    } else if (lift.phase === "open") {
      // The sharp flat copy is on top now: the 3D one steps aside, so their edges never double up.
      later(() => {
        element.style.opacity = "0";
      }, SWAP_MS);
    } else {
      element.style.opacity = "1";
      later(() => {
        const finish = () => {
          element.style.transition = "";
          setLift(null);
        };
        // The photo still at the front is the one lifted: it flies back to its wall. Another one
        // (stepped to with the arrows) has no wall here, so it just fades and the passage carries on.
        if (shown === lift.photo && !reduceMotion) {
          element.style.transition = flight;
          element.style.transform = api.current?.wallOf(spec) ?? element.style.transform;
          later(finish, FLY_MS);
        } else {
          element.style.transition = "";
          element.style.transform = api.current?.wallOf(spec) ?? element.style.transform;
          finish();
        }
      }, SWAP_MS);
    }
  }, [lift, stage, geometry, byKey, reduceMotion, shown]);

  if (mode === "public" && photos.length === 0) return null;

  const openTile = (spec: Spec) => {
    if (!interactive || lift || spec.kind !== "photo") return;
    setShown(spec.photo);
    setLift({ key: spec.key, photo: spec.photo, phase: "flying" });
    setEngaged(true);
  };
  const close = () => setLift((current) => (current && current.phase === "open" ? { ...current, phase: "closing" } : current));
  const step = (by: 1 | -1) => {
    if (!photos.length) return;
    setShown((current) => mod(current + by, photos.length));
  };
  /** Layout pixels, not screen ones: the builder's phone preview may be drawn scaled. */
  const pointOf = (event: ReactPointerEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (rect.width ? element.offsetWidth / rect.width : 1),
      y: (event.clientY - rect.top) * (rect.height ? element.offsetHeight / rect.height : 1),
    };
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (lift) {
      if (event.key === "Escape") close();
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else return;
      event.preventDefault();
      return;
    }
    if (event.target !== event.currentTarget || !geometry) return;
    if (event.key === "ArrowUp") api.current?.nudge(geometry.depth);
    else if (event.key === "ArrowDown") api.current?.nudge(-geometry.depth);
    else if (event.key === " " && gliding) setPaused((value) => !value);
    else if (event.key === "Enter") {
      // The nearest photo comfortably in view comes to the front.
      const at = travel.current.at;
      const distance = (spec: Spec) => mod(spec.segment * geometry.depth - at, geometry.length) + geometry.depth / 2 - geometry.reach;
      const nearest = specs
        .filter((spec) => spec.kind === "photo" && distance(spec) > geometry.depth * 0.6)
        .sort((a, b) => distance(a) - distance(b))[0];
      if (nearest) openTile(nearest);
    } else return;
    event.preventDefault();
  };
  const addPhotos = () => {
    editor?.select(card.id);
    editor?.pickMedia({ cardId: card.id, slot: "passage:add", kind: "image" });
  };

  const tall = HEIGHTS[card.height] ?? HEIGHTS.m;
  const chrome = { background: "rgba(255, 255, 255, 0.94)", color: "#1a1a1a", boxShadow: "0 6px 20px -8px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.06)" };
  const front = lift && (lift.phase === "open" || lift.phase === "closing") ? photos[shown] ?? null : null;
  // The front keeps the lifted cell's shape (the flat copy takes the 3D one's place exactly), for
  // every photo the arrows step to, so nothing jumps; each photo sits in it by the card's Fit.
  const liftedSpec = lift ? byKey.get(lift.key) ?? null : null;
  const rect = front && geometry && liftedSpec ? openRect(liftedSpec.w / liftedSpec.h, geometry) : null;
  const frontSources = front ? responsiveSources(front.media) : null;
  const dimmed = Boolean(lift);

  return (
    <CardFrame card={card}>
      {card.showHeading && (
        <div
          className="mb-6 flex flex-col gap-2 @2xl:mb-8"
          style={{ alignItems: justifyFor(card.style.align), textAlign: card.style.align, paddingInline: "var(--lb-edge)" }}
        >
          <Eyebrow value={card.eyebrow} path={["eyebrow"]} />
          <Title value={card.title} path={["title"]} placeholder="Passage title" />
        </div>
      )}
      <div
        ref={setStage}
        role="group"
        aria-roledescription="passage gallery"
        aria-label={
          photos.length
            ? `A passage of ${photos.length} ${photos.length === 1 ? "photo" : "photos"}. Up and down arrows move along it; Enter brings the nearest photo to the front${gliding ? "; Space pauses it" : ""}.`
            : "Passage gallery"
        }
        tabIndex={interactive ? 0 : -1}
        onKeyDown={interactive ? onKeyDown : undefined}
        onPointerDown={(event) => {
          if (!interactive || lift || event.button !== 0 || onControl(event.target)) return;
          const { x, y } = pointOf(event);
          api.current?.press(event.pointerId, x, y);
        }}
        onPointerMove={(event) => {
          if (!interactive) return;
          const { x, y } = pointOf(event);
          // The view leans towards the mouse, as a head turns to look.
          if (event.pointerType === "mouse") api.current?.aim(x, y);
          // Held only once it is a drag, so a plain click still reaches the photo under it.
          if (api.current?.move(event.pointerId, x, y) && !event.currentTarget.hasPointerCapture(event.pointerId)) {
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              /* the pointer has gone */
            }
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") api.current?.leave();
        }}
        onPointerUp={(event) => api.current?.release(event.pointerId)}
        onPointerCancel={(event) => api.current?.release(event.pointerId)}
        className="relative w-full select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[rgba(120,120,120,0.5)]"
        style={{
          height: `calc(var(--lb-screen) * ${tall.share})`,
          minHeight: tall.min,
          // The perspective origin is the loop's to set: it leans with the mouse and rises and falls with each step.
          perspective: geometry ? `${geometry.perspective.toFixed(0)}px` : undefined,
          // Sideways drags move along the passage; a plain swipe up or down still scrolls the page on a phone.
          touchAction: "pan-y",
          borderRadius: card.style.width === "full" ? 0 : radius,
          isolation: "isolate",
        }}
      >
        <canvas
          data-passage-lines=""
          aria-hidden
          className="absolute inset-0 block h-full w-full"
          style={{ filter: dimmed ? "blur(2px)" : undefined, opacity: dimmed ? 0.5 : 1, transition: "filter 400ms ease, opacity 400ms ease" }}
        />

        {/* The passage's world: everything hung in it, placed in 3D by the loop. */}
        <div data-passage-world="" className="pointer-events-none absolute left-1/2 top-1/2" style={{ transformStyle: "preserve-3d" }}>
          {specs.map((spec) => {
            const photo = spec.kind === "photo" ? photos[spec.photo] : null;
            const isLifted = lift?.key === spec.key;
            return (
              <div
                key={spec.key}
                data-tile={spec.key}
                onClick={photo ? () => openTile(spec) : undefined}
                onPointerEnter={photo ? (event) => event.pointerType === "mouse" && api.current?.hover(true) : undefined}
                onPointerLeave={photo ? (event) => event.pointerType === "mouse" && api.current?.hover(false) : undefined}
                className={cn("absolute overflow-hidden", photo && interactive && !lift && "pointer-events-auto cursor-pointer")}
                style={{
                  width: spec.w,
                  height: spec.h,
                  marginLeft: -spec.w / 2,
                  marginTop: -spec.h / 2,
                  borderRadius: radius,
                  // Placed (and shown) by the loop before it's painted.
                  visibility: "hidden",
                  background:
                    spec.kind === "tile"
                      ? `linear-gradient(135deg, ${tileColor}, ${withAlpha(tileColor, 0.55)})`
                      : spec.kind === "blank"
                        ? withAlpha(theme.colors.text, theme.dark ? 0.16 : 0.08)
                        : PRINT,
                }}
              >
                {photo && !photo.media.alpha && <span aria-hidden className="pointer-events-none absolute inset-0 z-[1]" style={{ borderRadius: radius, boxShadow: PRINT_EDGE }} />}
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element -- the stored copy, placed in 3D by the browser
                  <img
                    src={thumbOf(photo.media)}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="block h-full w-full select-none"
                    style={{
                      objectFit: card.style.fit === "fill" ? "cover" : "contain",
                      filter: dimmed && !isLifted ? "blur(3px)" : undefined,
                      opacity: dimmed && !isLifted ? 0.32 : 1,
                      transition: "filter 400ms ease, opacity 400ms ease",
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* The lifted photo at the front, flat and sharp, with its name and place. */}
        {front && rect && frontSources && (
          <div
            className="absolute inset-0"
            style={{ zIndex: 5, opacity: lift?.phase === "open" ? 1 : 0, transition: `opacity ${SWAP_MS}ms ease` }}
            onClick={close}
          >
            <div
              role={zoomable ? "button" : undefined}
              aria-label={zoomable ? "Open the photo full screen" : undefined}
              onClick={(event) => {
                event.stopPropagation();
                if (zoomable) openZoom(photos.map(({ media, caption }) => ({ media, caption })), shown);
                else close();
              }}
              className={cn("absolute overflow-hidden", zoomable ? "cursor-zoom-in" : "cursor-pointer")}
              style={{
                left: rect.left,
                top: rect.top,
                width: rect.w,
                height: rect.h,
                borderRadius: radius * (rect.w / 300),
                background: PRINT,
                boxShadow: "0 30px 70px -30px rgba(0, 0, 0, 0.4)",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- the photo itself, large */}
              <img
                key={front.media.url}
                src={frontSources.src}
                srcSet={frontSources.srcSet}
                sizes={frontSources.srcSet ? `${Math.round(rect.w)}px` : undefined}
                alt={front.media.alt || front.caption || ""}
                draggable={false}
                className="block h-full w-full select-none"
                style={{ objectFit: card.style.fit === "fill" ? "cover" : "contain" }}
              />
            </div>
            <div
              className="absolute inset-x-0 flex flex-col items-center gap-1 px-4 text-center"
              style={{ top: rect.top + rect.h + 14 }}
              onClick={(event) => event.stopPropagation()}
            >
              <Txt
                value={front.caption}
                path={["items", front.id, "caption"]}
                placeholder="Name of this photo"
                as="p"
                className="text-[0.95rem] font-semibold leading-snug"
                style={{ color: "var(--lb-h)" }}
              />
              {photos.length > 1 && (
                <p className="lb-ui text-[0.72rem] tabular-nums tracking-[0.12em]" style={{ color: "var(--lb-m)" }}>
                  {pad2(shown + 1)} / {pad2(photos.length)}
                </p>
              )}
            </div>
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={(event) => {
                    event.stopPropagation();
                    step(-1);
                  }}
                  className="lb-ui absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full transition-opacity hover:opacity-90"
                  style={chrome}
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={(event) => {
                    event.stopPropagation();
                    step(1);
                  }}
                  className="lb-ui absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full transition-opacity hover:opacity-90"
                  style={chrome}
                >
                  <ChevronRight size={18} />
                </button>
              </>
            )}
          </div>
        )}

        {interactive && !engaged && !lift && photos.length > 0 && (
          <p
            className="lb-ui pointer-events-none absolute bottom-3 left-1/2 max-w-[calc(100%-7rem)] -translate-x-1/2 truncate rounded-full px-3 py-1.5 text-[11.5px] font-medium"
            style={{ ...chrome, zIndex: 4 }}
          >
            {mode === "edit" && !selected ? "Click the card, then scroll to walk through it" : "Scroll to walk · click a photo"}
          </p>
        )}

        {editable && !lift && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              addPhotos();
            }}
            className={cn(
              "lb-ui absolute flex items-center gap-1.5 rounded-full font-medium transition-opacity hover:opacity-90",
              photos.length ? "bottom-3 left-3 px-3 py-1.5 text-[11.5px]" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-4 py-2.5 text-[13px]"
            )}
            style={{ ...chrome, zIndex: 4 }}
          >
            <ImagePlus size={photos.length ? 13 : 16} />
            Add photos
          </button>
        )}

        {gliding && photos.length > 0 && !lift && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setPaused((value) => !value);
            }}
            aria-label={paused ? "Glide on" : "Stop gliding"}
            title={paused ? "Glide" : "Stop"}
            className="lb-ui absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-90"
            style={{ ...chrome, zIndex: 4 }}
          >
            {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
          </button>
        )}
      </div>
    </CardFrame>
  );
}
