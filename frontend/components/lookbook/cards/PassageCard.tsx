"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { responsiveSources, safeColor, thumbOf, withAlpha } from "@/lib/lookbook/media";
import { rand, seedOf, smoothstep } from "@/lib/lookbook/random";
import type { DriftAmount, Media, PassageCard as PassageCardType } from "@/lib/lookbook/types";
import { cn } from "@/lib/utils";
import { useEditable, useIsSelected, useRender } from "../context";
import { frameGap, isHandheld } from "../motion";
import { Txt } from "../EditableText";
import { AddPhotosButton, CHROME, CardFrame, CardHeading, WORLD_HEIGHTS, cardRadius, onControl, pad2, pointOf, usePickPhoto } from "../parts";

/**
 * The passage is a grid: rings of cells along its length, one cell deep each. Photos hang in the first
 * TILE_SEGMENTS rings, which repeat out of sight in the haze; the grid's lines run on for LINE_SEGMENTS,
 * to the vanishing point.
 */
const TILE_SEGMENTS = 20;
const LINE_SEGMENTS = 32;
/** The same on a narrow screen (a phone), which has less to paint with. */
const TILE_SEGMENTS_NARROW = 14;
const LINE_SEGMENTS_NARROW = 22;
/** On a narrow screen this share of the cells that would be filled are. */
const NARROW_DENSITY = 0.85;
/**
 * Lanes: columns of cells across the floor and the ceiling (fewer on a narrow screen). The cells are
 * square, so the walls get as many rows as fit the height; round a tube, cells of the same size.
 */
const FLOOR_COLS = 5;
const FLOOR_COLS_NARROW = 3;
const TUBE_CELLS = 12;
/** The view's vertical field of view: wide, as a passage is seen, which is what makes the cells converge and look stretched. */
const FOV_DEG = 72;
/** A photo sits inside its cell with this much space all round, as a share of the cell (a gap of 10% between neighbours). */
const CELL_INSET = 0.05;
/** Cells per second it walks on by itself: a calm stroll. */
const WALK = { off: 0, slow: 0.4, medium: 0.7, fast: 1.1 } as const;
/** The chance a cell holds something, by how full the passage is. Empty cells keep their lines. */
const PRESENCE = { few: 0.26, some: 0.42, many: 0.62 } as const;
/** How far the view leans towards the mouse: the vanishing point moves this share of the width and height. */
const LEAN_X = 0.02;
const LEAN_Y = 0.015;
/** The head turns with the mouse: at the edge of the passage the view has turned this many degrees, so the wall on that side comes into view. */
const YAW_MAX = 17;
const PITCH_MAX = 9;
/** Of the places that hold something, the share hung with a panel of colour instead of a photo. */
const TILE_SHARE = 0.16;
/** How long a photo takes to lift off the wall to the front, and to go back, in ms. */
const FLY_MS = 450;
/** The flat, sharp copy of a lifted photo fades in over (and out from) its 3D self this fast, in ms. */
const SWAP_MS = 160;
/** A lifted photo fills up to this share of the passage (a phone gets more of its narrow width). */
const OPEN_FILL = 0.6;
const OPEN_FILL_NARROW = 0.86;
/** Pixels of travel per pixel of wheel, and per pixel dragged. */
const WHEEL_TRAVEL = 1.1;
const DRAG_TRAVEL = 1.6;
/** Holding the pointer down for this long (ms) starts the speed-up, which reaches HOLD_SPEED cells a second. */
const HOLD_AFTER_MS = 200;
const HOLD_SPEED = 4;
/** Under the mouse, a photo slows the glide to this share of its speed, so it can be caught. */
const HOVER_SPEED = 0.7;
/** The wheel moves through the passage only once this much of it is on screen; until then it scrolls the page. */
const WHEEL_FROM = 0.6;
const EASE_OUT = "cubic-bezier(0.22, 0.8, 0.24, 1)";
/** Behind each photo: a white print with a hairline edge, so a product shot on white still reads as a photo hung on the wall. */
const PRINT = "#ffffff";
const PRINT_EDGE_OUTER = "0 0 0 1px rgba(17, 17, 17, 0.08)";
/** The haze where the passage runs away to: a soft wash of the page's colour, in place of a fade on every photo. */
const HAZE =
  "radial-gradient(closest-side, var(--lb-bg) 0%, color-mix(in srgb, var(--lb-bg) 78%, transparent) 28%, color-mix(in srgb, var(--lb-bg) 30%, transparent) 62%, transparent 100%)";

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
  /** Columns across the floor and ceiling, and a cell's width there; rows up each wall, and a wall cell's height; a tube cell's width. */
  cols: number;
  rows: number;
  cellAcross: number;
  cellUp: number;
  chord: number;
  /** How far in front of the screen a ring is when it passes out of sight behind the eye, and starts again far off. */
  reach: number;
  halfW: number;
  halfH: number;
  /** A narrow screen (a phone): fewer rings of cells and lines, and fewer cells filled. */
  narrow: boolean;
  segments: number;
  lineSegments: number;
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
  // The eye's distance for the chosen vertical field of view (CSS perspective: the distance to the screen).
  const perspective = height / 2 / Math.tan((FOV_DEG * Math.PI) / 360);
  const cols = width < 560 ? FLOOR_COLS_NARROW : FLOOR_COLS;
  const cellAcross = width / cols;
  // As many wall rows as fit, so a wall cell is about as tall as a floor cell is wide.
  const rows = Math.max(2, Math.round(height / cellAcross));
  const cellUp = height / rows;
  // A ring is one cell deep: square cells, which the wide view then foreshortens and stretches.
  const depth = cellAcross;
  const radius = Math.min(width, height) / 2;
  // A phone or a tablet has less to paint with: fewer rings of cells and a shorter run of lines, and fewer cells filled (layoutOf).
  const narrow = width < 560 || isHandheld();
  const segments = narrow ? TILE_SEGMENTS_NARROW : TILE_SEGMENTS;
  const lineSegments = narrow ? LINE_SEGMENTS_NARROW : LINE_SEGMENTS;
  return {
    width,
    height,
    perspective,
    depth,
    narrow,
    segments,
    lineSegments,
    length: segments * depth,
    lineLength: lineSegments * depth,
    cols,
    rows,
    cellAcross,
    cellUp,
    chord: 2 * radius * Math.sin(Math.PI / TUBE_CELLS),
    // The walls run on past the screen, beside and behind the eye, until they are out of sight even
    // with the view turned fully to one side (half the field of view plus the turn): so turning to a
    // wall always finds it there, never bare, and the walk never shows an edge.
    reach: Math.max(depth * 1.05, perspective * 0.52 + depth * 0.5),
    halfW: width / 2,
    halfH: height / 2,
    radius,
  };
}

const mod = (value: number, by: number) => ((value % by) + by) % by;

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
  const presence = (PRESENCE[amount] ?? PRESENCE.some) * (g.narrow ? NARROW_DENSITY : 1);
  const keep = 1 - 2 * CELL_INSET;
  const wallCells = g.rows * 2;
  const cells = tube ? TUBE_CELLS : wallCells + g.cols * 2;
  let next = 0;
  for (let segment = 0; segment < g.segments; segment += 1) {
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
      } else if (cell < wallCells) {
        // A side wall: a cell's width runs along the passage (one ring), its height up the wall.
        const left = cell < g.rows;
        const y = -g.halfH + g.cellUp * ((cell % g.rows) + 0.5);
        w = g.depth * keep;
        h = g.cellUp * keep;
        along = w;
        base = left
          ? `translate3d(${(-g.halfW).toFixed(1)}px, ${y.toFixed(1)}px, 0px) rotateY(90deg)`
          : `translate3d(${g.halfW.toFixed(1)}px, ${y.toFixed(1)}px, 0px) rotateY(-90deg)`;
      } else {
        // The floor or the ceiling: a cell's width runs across the passage, its length along it (one ring).
        const index = cell - wallCells;
        const floor = index < g.cols;
        const x = -g.halfW + g.cellAcross * ((index % g.cols) + 0.5);
        w = g.cellAcross * keep;
        h = g.depth * keep;
        along = h;
        base = floor
          ? `translate3d(${x.toFixed(1)}px, ${g.halfH.toFixed(1)}px, 0px) rotateX(90deg)`
          : `translate3d(${x.toFixed(1)}px, ${(-g.halfH).toFixed(1)}px, 0px) rotateX(-90deg)`;
      }
      // The tile under the pointer lifts off its wall by --lift, along its own normal (set on hover in the render).
      base += " translateZ(var(--lift, 0px)) scale(var(--zoom, 1))";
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
function frontOf(spec: Spec, g: Geometry, ratio: number) {
  const rect = openRect(ratio, g);
  const scale = rect.w / spec.w;
  const z = g.perspective * (1 - 1 / scale);
  const y = (rect.top + rect.h / 2 - g.height / 2) / scale;
  return `translate3d(0px, ${y.toFixed(2)}px, ${z.toFixed(2)}px)`;
}

/** The shape a photo is opened in: its own when it is known, else its cell's. A wall cell is cropped to; the opened photo is whole. */
const shapeOf = (media: { width?: number | null; height?: number | null }, fallback: number) =>
  media.width && media.height ? media.width / media.height : fallback;


/** "r, g, b" of a colour, for strokes whose opacity changes with depth. */
const rgbOf = (hex: string) => withAlpha(hex, 1).replace(/^rgba\((.*), 1\)$/, "$1");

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
  /** Puts an opened photo back on its wall (the wheel does, as it moves on). */
  close: () => void;
};

type Api = {
  kick: () => void;
  place: () => void;
  nudge: (by: number) => void;
  hover: (on: boolean) => void;
  /** The transform that hangs a photo back on its wall, within its ring. */
  wallOf: (spec: Spec) => string;
  /** How far the ring a photo hangs in is beyond the screen now (negative), in px. */
  ringZ: (spec: Spec) => number;
  /** Stops where it is, for a photo being lifted: the walk waits until it is back on its wall. */
  hold: () => void;
  wasHeld: () => boolean;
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
  const { mode, theme, reduceMotion, scrollRoot } = useRender();
  const editable = useEditable();
  const pickPhoto = usePickPhoto(card.id);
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
  const selected = useIsSelected(card.id);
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
  /** The cells grouped by ring: a ring is what moves along the passage, so it is one element with its cells inside. */
  const rings = useMemo(() => {
    const groups = new Map<number, Spec[]>();
    for (const spec of specs) groups.set(spec.segment, [...(groups.get(spec.segment) ?? []), spec]);
    return [...groups.entries()];
  }, [specs]);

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
    close: () => {},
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
      close: () => setLift((current) => (current && current.phase === "open" ? { ...current, phase: "closing" } : current)),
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
    const fog = stage?.querySelector<HTMLDivElement>("[data-passage-fog]");
    if (!stage || !canvas || !world) return;
    // The stage again, as the loop writes to it: its perspective origin follows the lean and the step.
    const host = world.parentElement as HTMLElement;
    const ctx = canvas.getContext("2d");
    const motion = travel.current;
    const gapMs = frameGap();
    let frame = 0;
    let last = 0;
    let visible = true;
    let seen = 1;
    let slow = 1;
    let hovered = false;
    let dpr = 1;
    let drag: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean; since: number } | null = null;
    /** How far the hold-to-speed-up has built, 0 to 1, and whether the press that ends now was a hold (so it isn't also a click). */
    let rush = 0;
    let wasHold = false;
    /** Where the mouse is (-1 to 1 from the centre), and how far the view leans towards it, eased. */
    const aim = { x: 0, y: 0 };
    const lean = { x: 0, y: 0 };

    /** The point the passage runs away to: the centre, leaned a little towards the mouse. No step bob: moving on is a smooth glide. */
    const originOf = (g: Geometry) => ({
      x: g.halfW + lean.x * g.width * LEAN_X,
      y: g.halfH + lean.y * g.height * LEAN_Y,
    });

    const drawLines = (g: Geometry, s: Live, origin: { x: number; y: number }) => {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.width, g.height);
      ctx.lineWidth = 1;
      const P = g.perspective;
      // As the browser does it: the passage turned about the eye (the same turn the photos get), then
      // each point scaled by its depth from the perspective origin. Returns the point on the screen and
      // how far in front of the eye it is (the third number: not drawn where that is small).
      const yaw = (lean.x * YAW_MAX * Math.PI) / 180;
      const pitch = (-lean.y * PITCH_MAX * Math.PI) / 180;
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
      const project = (x: number, y: number, z: number) => {
        const rz = z - P;
        const x1 = x * cy + rz * sy;
        const z1 = -x * sy + rz * cy;
        const y2 = y * cp - z1 * sp;
        const z2 = y * sp + z1 * cp;
        const k = P / Math.max(1, -z2);
        return [origin.x + (g.halfW + x1 - origin.x) * k, origin.y + (g.halfH + y2 - origin.y) * k, -z2] as const;
      };
      /** The nearest a line is drawn to the eye (px in front of it): nearer than this the picture is meaningless. */
      const CLOSE = 40;
      const first = mod(-motion.at, g.depth);
      /** Where each ring of cells starts, nearest first, on until the lines have faded out: how deep, and how strong a line is there. */
      const marks: { z: number; alpha: number }[] = [];
      for (let ring = 0; ring <= g.lineSegments; ring += 1) {
        const distance = first + ring * g.depth - g.reach;
        const alpha = 1 - smoothstep(0.3 * g.lineLength, 0.92 * g.lineLength, distance);
        if (alpha < 0.02) break;
        if (-distance < P * 0.9) marks.push({ z: -distance, alpha });
      }
      const shade = (alpha: number) => `rgba(${s.lineRgb}, ${alpha.toFixed(3)})`;
      // A frame round the passage at each.
      for (const { z, alpha } of marks) {
        ctx.strokeStyle = shade(alpha * 0.24);
        if (!yaw && !pitch) {
          // Seen straight on, as it always is without a mouse: a plain rectangle, or a circle round a tube.
          const [left, top, near] = project(-g.halfW, -g.halfH, z);
          const [right, bottom] = project(g.halfW, g.halfH, z);
          if (near < CLOSE) continue;
          if (s.tube) {
            ctx.beginPath();
            ctx.arc((left + right) / 2, (top + bottom) / 2, (g.radius * (right - left)) / g.width, 0, 2 * Math.PI);
            ctx.stroke();
          } else ctx.strokeRect(left, top, right - left, bottom - top);
          continue;
        }
        // The ring's outline, point by point: turned, it is a leaning four-sided shape, not an upright
        // rectangle, and (round a tube) an ellipse, so it is drawn from its own corners.
        const outline: [number, number][] = s.tube
          ? Array.from({ length: 32 }, (_, i): [number, number] => [g.radius * Math.sin((i * 2 * Math.PI) / 32), -g.radius * Math.cos((i * 2 * Math.PI) / 32)])
          : [[-g.halfW, -g.halfH], [g.halfW, -g.halfH], [g.halfW, g.halfH], [-g.halfW, g.halfH]];
        const points = outline.map(([x, y]) => project(x, y, z));
        if (points.some((point) => point[2] < CLOSE)) continue;
        ctx.beginPath();
        points.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
        ctx.stroke();
      }
      // The haze moves with the turn of the view. It is painted once and slid along: painted afresh for every
      // frame, it was most of the work a phone did here.
      if (fog) {
        const [vx, vy] = project(0, 0, g.reach - g.length);
        fog.style.transform = `translate(${(vx - g.halfW).toFixed(1)}px, ${(vy - g.halfH).toFixed(1)}px)`;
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
        for (let row = 1; row < g.rows; row += 1) {
          const y = -g.halfH + row * g.cellUp;
          rails.push([-g.halfW, y], [g.halfW, y]);
        }
      }
      // The four corners, where a wall meets the floor or the ceiling, are dashed; the grid's lines are solid.
      const isCorner = (x: number, y: number) => !s.tube && Math.abs(Math.abs(x) - g.halfW) < 0.5 && Math.abs(Math.abs(y) - g.halfH) < 0.5;
      const line = (from: readonly [number, number, number], to: readonly [number, number, number]) => {
        ctx.beginPath();
        ctx.moveTo(from[0], from[1]);
        ctx.lineTo(to[0], to[1]);
        ctx.stroke();
      };
      for (const [x, y] of rails) {
        const points = marks.map(({ z }) => project(x, y, z));
        // From the length that crosses the screen's edge. Nearer the eye the lines run on for thousands of pixels
        // beyond it, and working out every dash of that, unseen, was what held a tablet to 20 frames a second.
        const start = points.findIndex(([, , near], index) => {
          const far = points[index + 1];
          return near >= CLOSE && far && far[0] >= 0 && far[0] <= g.width && far[1] >= 0 && far[1] <= g.height;
        });
        if (start < 0) continue;
        if (isCorner(x, y)) {
          // A ring's length at a time, so the dashes move with the walls.
          ctx.setLineDash([5, 6]);
          for (let index = start; index < points.length - 1; index += 1) {
            ctx.strokeStyle = shade(marks[index].alpha * 0.4);
            line(points[index], points[index + 1]);
          }
          ctx.setLineDash([]);
          continue;
        }
        // One stroke, its strength set at every ring it passes, so it is as visible as the frames across the
        // passage at every distance (fading evenly from end to end left the part nearest the eye too faint).
        const [from, to] = [points[start], points[points.length - 1]];
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        if (length < 1) continue;
        const fade = ctx.createLinearGradient(from[0], from[1], to[0], to[1]);
        for (let index = start; index < points.length; index += 1) {
          const along = Math.hypot(points[index][0] - from[0], points[index][1] - from[1]) / length;
          fade.addColorStop(Math.min(1, along), shade(marks[index].alpha * 0.24));
        }
        ctx.strokeStyle = fade;
        line(from, to);
      }
    };

    /** Where a ring's cells hang now: their centre's place in depth (negative: beyond the screen). */
    const ringZ = (segment: number, g: Geometry) => g.reach - mod(segment * g.depth - motion.at, g.length) - g.depth / 2;
    /** A photo's place on its wall, within its ring: the ring is what moves along the passage, so this never changes. */
    const wallOf = (spec: Spec) => spec.base;

    const place = () => {
      const s = live.current;
      const g = s.geometry;
      if (!g) return;
      const origin = originOf(g);
      host.style.perspectiveOrigin = `${origin.x.toFixed(2)}px ${origin.y.toFixed(2)}px`;
      // The head turns: the whole passage swings about the eye (CSS z = the perspective distance), the
      // right way round: mouse to the right turns the view right, so the right wall comes into sight.
      world.style.transformOrigin = `0px 0px ${g.perspective.toFixed(0)}px`;
      // CSS rotateY(+) swings what is ahead to the left, which is the eye turning right; rotateX(+) is the eye looking up.
      world.style.transform = `rotateX(${(-lean.y * PITCH_MAX).toFixed(3)}deg) rotateY(${(lean.x * YAW_MAX).toFixed(3)}deg)`;
      // A ring of cells moves as one: a write for each ring, not each photo. Out of sight only once the
      // ring is at the eye or behind it: until then it slides out past the edges, and a turn of the head
      // can still bring it back into view.
      for (const child of world.children) {
        const ring = child as HTMLElement;
        const segment = Number(ring.dataset.ring);
        const z = ringZ(segment, g);
        ring.style.transform = `translateZ(${z.toFixed(1)}px)`;
        const seen = z - g.depth / 2 < g.perspective * 0.97 ? "visible" : "hidden";
        if (ring.style.visibility !== seen) ring.style.visibility = seen;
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
      if (last && now - last < gapMs) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      slow += ((hovered ? HOVER_SPEED : 1) - slow) * Math.min(1, dt * 4);
      const walking = !s.still && !s.paused && !s.lifted && s.glide > 0 && !drag?.moved;
      // Holding the pointer down (without dragging) speeds the walk up, building over a moment and easing off after.
      const holding = Boolean(drag && !drag.moved && now - drag.since > HOLD_AFTER_MS) && !s.still && !s.lifted;
      rush += ((holding ? 1 : 0) - rush) * Math.min(1, dt * 2.5);
      if (rush < 0.002) rush = 0;
      if (holding) wasHold = true;
      const cruise = walking ? s.glide * slow : 0;
      motion.goal += (cruise + rush * HOLD_SPEED) * s.geometry.depth * dt;
      motion.at = s.still ? motion.goal : motion.at + (motion.goal - motion.at) * (1 - Math.exp(-6 * dt));
      if (Math.abs(motion.goal - motion.at) < 0.05) motion.at = motion.goal;
      // A lifted photo is placed for a straight-on view: the lean straightens quickly while it flies.
      const target = s.lifted || s.still ? { x: 0, y: 0 } : aim;
      // 40% slower than before (rate 3 → 1.8), and by an exponential so it is the same at any frame rate.
      const leanRate = 1 - Math.exp(-dt * (s.lifted ? 6 : 1.8));
      lean.x += (target.x - lean.x) * leanRate;
      lean.y += (target.y - lean.y) * leanRate;
      place();
      const leaning = Math.abs(target.x - lean.x) + Math.abs(target.y - lean.y) > 0.001;
      if (walking || motion.at !== motion.goal || drag || rush > 0 || leaning) frame = requestAnimationFrame(tick);
      else last = 0;
    };

    const kick = () => {
      if (!frame && visible) frame = requestAnimationFrame(tick);
    };

    api.current = {
      kick,
      place,
      wallOf,
      ringZ: (spec) => {
        const g = live.current.geometry;
        return g ? ringZ(spec.segment, g) : 0;
      },
      hold: () => {
        motion.goal = motion.at;
      },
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
        drag = { id, x, y, startX: x, startY: y, moved: false, since: performance.now() };
        wasHold = false;
        kick();
      },
      /** Whether the press that has just ended was a hold or a drag, not a click: the click that follows it is then ignored. */
      wasHeld: () => {
        const held = wasHold;
        wasHold = false;
        return held;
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
        if (drag?.id === id) {
          if (drag.moved) wasHold = true;
          drag = null;
        }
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
      if (!s.wheel || !s.geometry || seen < WHEEL_FROM) return;
      event.preventDefault();
      // Scrolling while a photo is open puts it back, and carries on from there.
      if (s.lifted) s.close();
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
    // The tile changes shape on the way: from its wall cell to the photo's own, so the picture inside is
    // never swapped for a differently cropped copy at the end, and the growth is one smooth movement.
    const ratio = shapeOf(photos[lift.photo]?.media ?? {}, spec.w / spec.h);
    const openH = spec.w / ratio;
    const flight = reduceMotion ? "" : ["transform", "height", "margin-top"].map((property) => `${property} ${FLY_MS}ms ${EASE_OUT}`).join(", ");
    const shape = (height: number) => {
      element.style.height = `${height.toFixed(2)}px`;
      element.style.marginTop = `${(-height / 2).toFixed(2)}px`;
    };
    if (lift.phase === "flying") {
      element.style.visibility = "visible";
      element.style.opacity = "1";
      // The hover look (whitish) is dropped at once, so the photo comes forward clear and true to colour.
      element.style.filter = "none";
      element.style.transition = flight;
      // Its place on the wall is the flight's start: committed before the front is set. The photo hangs
      // inside its ring, which sits at the ring's depth, so the front is reached by undoing that depth.
      void element.offsetWidth;
      shape(openH);
      element.style.transform = `translateZ(${(-(api.current?.ringZ(spec) ?? 0)).toFixed(1)}px) ${frontOf(spec, geometry, ratio)}`;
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
          element.style.filter = "";
          setLift(null);
        };
        // The photo still at the front is the one lifted: it flies back to its wall. Another one
        // (stepped to with the arrows) has no wall here, so it just fades and the passage carries on.
        if (shown === lift.photo && !reduceMotion) {
          element.style.transition = flight;
          element.style.transform = api.current?.wallOf(spec) ?? element.style.transform;
          shape(spec.h);
          later(finish, FLY_MS);
        } else {
          element.style.transition = "";
          element.style.transform = api.current?.wallOf(spec) ?? element.style.transform;
          shape(spec.h);
          finish();
        }
      }, SWAP_MS);
    }
  }, [lift, stage, geometry, byKey, reduceMotion, shown, photos]);

  if (mode === "public" && photos.length === 0) return null;

  const openTile = (spec: Spec) => {
    // The click that ends a hold or a drag is not a tap on the photo.
    if (api.current?.wasHeld()) return;
    if (!interactive || lift || spec.kind !== "photo") return;
    api.current?.hold();
    setShown(spec.photo);
    setLift({ key: spec.key, photo: spec.photo, phase: "flying" });
    setEngaged(true);
  };
  const close = () => setLift((current) => (current && current.phase === "open" ? { ...current, phase: "closing" } : current));
  const step = (by: 1 | -1) => {
    if (!photos.length) return;
    setShown((current) => mod(current + by, photos.length));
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

  const tall = WORLD_HEIGHTS[card.height] ?? WORLD_HEIGHTS.m;
  const front = lift && (lift.phase === "open" || lift.phase === "closing") ? photos[shown] ?? null : null;
  // The front keeps the lifted cell's shape (the flat copy takes the 3D one's place exactly), for
  // every photo the arrows step to, so nothing jumps; each photo sits in it by the card's Fit.
  const liftedSpec = lift ? byKey.get(lift.key) ?? null : null;
  const rect =
    front && geometry && liftedSpec && lift
      ? openRect(shapeOf(photos[lift.photo]?.media ?? {}, liftedSpec.w / liftedSpec.h), geometry)
      : null;
  const frontSources = front ? responsiveSources(front.media) : null;
  const dimmed = Boolean(lift);

  return (
    <CardFrame card={card}>
      <CardHeading card={card} placeholder="Passage title" className="mb-6 @2xl:mb-8" style={{ paddingInline: "var(--lb-edge)" }} />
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
          style={{ opacity: dimmed ? 0.3 : 1, transition: "opacity 450ms ease" }}
        />

        {/* The passage's world: everything hung in it, placed in 3D by the loop. */}
        <div data-passage-world="" className="pointer-events-none absolute left-1/2 top-1/2" style={{ transformStyle: "preserve-3d" }}>
          {rings.map(([segment, cells]) => (
            // A ring of cells at one depth, moved by the loop as one. Hidden until it has been placed.
            <div key={segment} data-ring={segment} className="absolute left-0 top-0" style={{ transformStyle: "preserve-3d", visibility: "hidden" }}>
          {cells.map((spec) => {
            const photo = spec.kind === "photo" ? photos[spec.photo] : null;
            const isLifted = lift?.key === spec.key;
            return (
              <div
                key={spec.key}
                data-tile={spec.key}
                onClick={photo ? () => openTile(spec) : undefined}
                onPointerEnter={photo ? (event) => event.pointerType === "mouse" && api.current?.hover(true) : undefined}
                onPointerLeave={photo ? (event) => event.pointerType === "mouse" && api.current?.hover(false) : undefined}
                className={cn(
                  "absolute transition-[transform,filter] duration-300 ease-out",
                  // The tile under the pointer brightens and lifts off its wall a little.
                  photo && interactive && !lift && "pointer-events-auto cursor-pointer hover:z-10 hover:brightness-[1.18] hover:contrast-[0.92] hover:saturate-[0.85] hover:[--zoom:1.15]"
                )}
                style={{
                  width: spec.w,
                  height: spec.h,
                  marginLeft: -spec.w / 2,
                  marginTop: -spec.h / 2,
                  borderRadius: radius,
                  // Its place on the wall within its ring (the lift flies it from here, and back).
                  transform: spec.base,
                  // The hairline edge is the tile's own shadow, and the rounded corners are the picture's own: no
                  // clipping, which would make each of these a layer with a mask of its own to repaint.
                  boxShadow: photo && !photo.media.alpha ? PRINT_EDGE_OUTER : undefined,
                  background:
                    spec.kind === "tile"
                      ? `linear-gradient(135deg, ${tileColor}, color-mix(in srgb, ${tileColor} 40%, #FF9FFC))`
                      : spec.kind === "blank"
                        ? withAlpha(theme.colors.text, theme.dark ? 0.16 : 0.08)
                        : PRINT,
                }}
              >
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element -- the stored copy, placed in 3D by the browser
                  <img
                    src={thumbOf(photo.media)}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="block h-full w-full select-none"
                    style={{
                      // A wall photo fills its cell, whatever its own shape, so the walls read as one tiled
                      // passage; a cutout (see-through) is kept whole, or its edges would be cut. The lifted
                      // photo at the front follows the card's Fit.
                      objectFit: photo.media.alpha ? "contain" : "cover",
                      borderRadius: radius,
                      // The others wash out to the page's colour while one is open. Opacity alone: a blur on every
                      // one of these 3D tiles stalled the first frames of the opening.
                      opacity: dimmed && !isLifted ? 0.2 : 1,
                      transition: "opacity 450ms ease",
                    }}
                  />
                )}
              </div>
            );
          })}
            </div>
          ))}
        </div>

        {/* The haze where the passage runs away to: moved by the loop as the view turns. */}
        <div
          data-passage-fog=""
          aria-hidden
          className="pointer-events-none absolute left-[20%] top-[14%] h-[72%] w-[60%]"
          style={{ zIndex: 1, background: HAZE, willChange: "transform", opacity: lift ? 0 : 1, transition: "opacity 250ms ease" }}
        />

        {/* The lifted photo at the front, flat and sharp, with its name and place. */}
        {front && rect && frontSources && (
          <div
            className="absolute inset-0"
            style={{ zIndex: 5, opacity: lift?.phase === "open" ? 1 : 0, transition: `opacity ${SWAP_MS}ms ease` }}
            onClick={close}
          >
            <div
              role="button"
              aria-label="Put the photo back"
              // A click on the opened photo puts it back, as a click anywhere else does; full screen has its own button.
              onClick={(event) => {
                event.stopPropagation();
                close();
              }}
              className="absolute cursor-pointer overflow-hidden"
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
                  style={CHROME}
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
                  style={CHROME}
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
            style={{ ...CHROME, zIndex: 4 }}
          >
            {mode === "edit" && !selected ? "Click the card, then scroll to walk through it" : "Scroll to walk · click a photo"}
          </p>
        )}

        {editable && !lift && (
          <AddPhotosButton
            large={!photos.length}
            className={cn("absolute", photos.length ? "bottom-3 left-3" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2")}
            style={{ zIndex: 4 }}
            onAdd={() => pickPhoto("passage:add")}
          />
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
            style={{ ...CHROME, zIndex: 4 }}
          >
            {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
          </button>
        )}
      </div>
    </CardFrame>
  );
}
