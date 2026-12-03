const sharp = require("sharp");
const { purifyWhiteBackground } = require("../storage/whiteBackground");
const {
  TURNTABLE,
  PHOTO_SHOWS,
  buildPieceReadingPrompt,
  PIECE_READING_SCHEMA,
  buildFrontKeyframePrompt,
  buildDrawnFrontKeyframePrompt,
  buildTurnedKeyframePrompt,
  buildKeyframeCheckPrompt,
  KEYFRAME_CHECK_SCHEMA,
} = require("../prompts/video");
const { segmentSeconds } = require("./turntable");

/**
 * The studio 360°'s preparation: the person's photos, whatever they are,
 * turned into one matching set of frames for the turn to be filmed between.
 *
 * Why: a quarter-turn pinned between two photos that disagree — one shot from
 * above and one level with the piece, one close and one far, each on its own
 * backdrop — has to bend one into the other. The piece grows, tilts and
 * re-lights mid-turn, and the joins jump. Filmed between frames that already
 * agree, the model only has to turn the piece.
 *
 * Built to carry the design from as little as two photos, of any angles:
 *
 *  1. Read (readPiece): one vision call studies every photo together — what
 *     each really shows, whatever slot it sits in; whether the two sides
 *     mirror each other and whether the back looks like the front; how high
 *     the camera was; the spec, with every count; and how the piece looks from
 *     each stop of the turn, worked out from all the photos and its symmetry.
 *     That last part is what an angle nobody photographed is drawn from.
 *  2. Plan (planStops): which angles the turn stops on — half a turn for a
 *     piece that looks alike from behind, else all four — and which photo, if
 *     any, each is drawn from. No Front photo is fine: the front is drawn too.
 *  3. Draw (makeKeyframes): the front — the Front photo retouched onto pure
 *     white, or drawn from the other photos — then each other stop at the
 *     front's camera height, distance and light, from its own photo when
 *     there is one and from the reading when there isn't. A symmetrical
 *     piece's far side is its near side mirrored, so the two always match.
 *     Every frame is checked against the person's photos as soon as it is
 *     drawn, and redrawn with exactly what was wrong until it passes.
 *  4. Line up (alignKeyframes): image models don't hold scale — in testing
 *     the back of a bracelet came out a third bigger than its front — so each
 *     frame is measured and scaled by what a turn keeps constant, then
 *     centred on one white canvas of the clip's size.
 */

/** The stops a turn can land on, in turn order. Their index is the frame index the segments pin. */
const STOP_ORDER = ["front", "side", "back", "other-side"];
const STOP_LABELS = { front: "Front", side: "Side", back: "Back", "other-side": "Other side" };
/** Where each stop's description sits in the reading's `angles`. */
const ANGLE_KEYS = { front: "front", side: "side", back: "back", "other-side": "otherSide" };

/** Used when the reading gave no camera height: a typical product shot, looking slightly down. */
const DEFAULT_ELEVATION = 15;

/** Other photos sent along when a stop is drawn — every view helps, but past three they only repeat. */
const MAX_REFERENCES = 3;

/**
 * How many times a frame that fails its check is drawn again, each time told
 * what the last attempt got wrong. Two: the first redraw fixes most of what a
 * check names; a frame still wrong after the second is filmed as it stands.
 */
const MAX_REDRAWS = 2;

/** JSON from a text model, tolerating a fenced code block around it. */
function parseJson(text) {
  if (!text) return null;
  const body = String(text)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "");
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/**
 * What the photos show — see buildPieceReadingPrompt. When `labels[0]` is
 * "Front" that photo is the front by definition; otherwise the reading decides
 * where the piece's front is. Null when the answer is unreadable; planStops
 * then falls back to the slot names.
 *
 * The defaults lean the way most jewellery does: symmetrical, and alike from
 * behind — the same assumption the turntable made before it could read.
 */
async function readPiece({ views, labels = [], callText }) {
  const hasFront = labels[0] === "Front";
  const text = await callText({
    prompt: buildPieceReadingPrompt(views.length, labels, { hasFront }),
    images: views,
    responseSchema: PIECE_READING_SCHEMA(),
    // The four angle descriptions on top of the spec — room for all of them after the model's reasoning.
    maxOutputTokens: 8192,
  });
  const raw = parseJson(text);
  if (!raw || typeof raw !== "object") return null;

  const photos = views.map((_, i) => {
    const entry = Array.isArray(raw.photos) ? raw.photos[i] : null;
    return { shows: PHOTO_SHOWS.includes(entry?.shows) ? entry.shows : "unclear", whole: entry?.whole !== false };
  });
  // A Front photo is the front by definition: it is what every other view is judged against.
  if (hasFront) photos[0] = { ...photos[0], shows: "front" };
  const elevation = Number(raw.frontElevation);
  const angle = (key) => (typeof raw.angles?.[key] === "string" ? raw.angles[key].trim() : "");

  return {
    hasFront,
    spec: typeof raw.spec === "string" ? raw.spec.trim() : "",
    symmetric: raw.symmetric !== false,
    sameFromBehind: raw.sameFromBehind !== false,
    frontElevation: Number.isFinite(elevation) ? Math.max(0, Math.min(80, elevation)) : DEFAULT_ELEVATION,
    angles: { front: angle("front"), side: angle("side"), back: angle("back"), otherSide: angle("otherSide") },
    photos,
  };
}

/**
 * Which stops the turn lands on, and what each is drawn from.
 *
 * Returns `{ halfTurn, symmetric, stops }`, the stops in turn order, each
 * `{ id, source, flip, mirror }`: `source` is the index of the photo it is
 * drawn from (null: drawn from the other frames and the reading alone), `flip`
 * mirrors that photo first (a symmetrical piece photographed from its other
 * side), and `mirror` makes the stop the side frame flipped rather than a
 * drawing. The front's source is the photo retouched into the opening frame;
 * with none, the opening frame is drawn.
 *
 * A half turn — Front → Side, then Side → the front frame standing in for the
 * back, played twice — when the piece looks alike from behind and its sides
 * mirror each other, and no Back photo says otherwise: half the filming, and
 * no back to invent.
 */
function planStops({ reading, views, labels = [] }) {
  let symmetric;
  let sameFromBehind;
  let front = null;
  let side = null;
  let otherSide = null;
  let back = null;

  if (reading) {
    ({ symmetric, sameFromBehind } = reading);
    const usable = (i, kind) => reading.photos[i]?.whole && reading.photos[i]?.shows === kind;
    const frontAt = reading.hasFront ? 0 : reading.photos.findIndex((_, i) => usable(i, "front"));
    if (frontAt >= 0) front = { source: frontAt, flip: false };
    // The same photo dropped into two slots is one view, not two.
    const isFront = (i) => front != null && views[i]?.base64 === views[front.source]?.base64;
    const find = (kind) => reading.photos.findIndex((_, i) => i !== front?.source && usable(i, kind) && !isFront(i));
    const left = find("side-front-left");
    const right = find("side-front-right");
    const behind = find("back");
    if (left >= 0) side = { source: left, flip: false };
    else if (right >= 0 && symmetric) side = { source: right, flip: true };
    if (!symmetric && right >= 0) otherSide = { source: right, flip: false };
    if (behind >= 0) back = { source: behind, flip: false };
  } else {
    // No reading: trust the slots, as the turntable always did.
    const at = (label) => labels.indexOf(label);
    const frontAt = at("Front");
    const sideAt = at("Side");
    const otherAt = at("Other side");
    const backAt = at("Back");
    if (frontAt >= 0) front = { source: frontAt, flip: false };
    const isFront = (i) => front != null && views[i]?.base64 === views[front.source]?.base64;
    symmetric = !(otherAt >= 0 && sideAt >= 0 && views[otherAt].base64 !== views[sideAt].base64);
    if (sideAt >= 0) side = { source: sideAt, flip: false };
    else if (otherAt >= 0) side = { source: otherAt, flip: true };
    if (!symmetric) otherSide = { source: otherAt, flip: false };
    if (backAt >= 0 && !isFront(backAt)) back = { source: backAt, flip: false };
    sameFromBehind = !back;
  }

  const halfTurn = !back && sameFromBehind && symmetric;
  const stop = (id, from = null, extra = {}) => ({ id, source: from?.source ?? null, flip: Boolean(from?.flip), mirror: false, ...extra });
  const stops = halfTurn
    ? [stop("front", front), stop("side", side)]
    : [
        stop("front", front),
        stop("side", side),
        stop("back", back),
        symmetric ? stop("other-side", null, { mirror: true }) : stop("other-side", otherSide),
      ];
  return { halfTurn, symmetric, stops };
}

/**
 * The segments to film between the planned stops, and the order they play in
 * — the same shape planTurntable returns for photos pinned as they are.
 * Every stop is a quarter-turn from the next.
 */
function studioSegments(plan, loopSeconds) {
  const quarters = plan.halfTurn
    ? [
        { fromPin: 0, toPin: 1, from: "Front", to: "Side" },
        // The front frame stands in for the back: alike from behind.
        { fromPin: 1, toPin: 0, from: "Side", to: "Back" },
      ]
    : plan.stops.map((stop, i) => {
        const next = (i + 1) % plan.stops.length;
        return { fromPin: i, toPin: next, from: STOP_LABELS[stop.id], to: STOP_LABELS[plan.stops[next].id] };
      });
  const seconds = segmentSeconds({
    loopSeconds,
    degrees: quarters.map(() => 90),
    min: TURNTABLE.minSegmentSeconds,
    max: TURNTABLE.maxSegmentSeconds,
  });
  const segments = quarters.map((quarter, i) => ({ ...quarter, degrees: 90, seconds: seconds[i] }));
  return { segments, loop: plan.halfTurn ? [0, 1, 0, 1] : segments.map((_, i) => i) };
}

/**
 * The size an image is sent at when it is context for drawing or checking
 * another frame rather than the picture being retouched: plenty to read a
 * design from, and a fraction of the request. Drawn frames come back at
 * 2752px; five of them in one request is the kind that drops mid-upload.
 */
const CONTEXT_LONG_SIDE = 1536;

async function asContext(image) {
  const buffer = Buffer.from(image.base64, "base64");
  const meta = await sharp(buffer, { failOn: "none" }).metadata();
  if (Math.max(meta.width || 0, meta.height || 0) <= CONTEXT_LONG_SIDE) return image;
  const out = await sharp(buffer, { failOn: "none" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(CONTEXT_LONG_SIDE, CONTEXT_LONG_SIDE, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { mimeType: "image/jpeg", base64: out.toString("base64") };
}

/** An image mirrored left to right, in its own format. */
async function flipImage(image) {
  const flipped = await sharp(Buffer.from(image.base64, "base64"), { failOn: "none" })
    .flop()
    .toFormat(/png/i.test(image.mimeType) ? "png" : "jpeg", { quality: 95 })
    .toBuffer();
  return { mimeType: /png/i.test(image.mimeType) ? "image/png" : "image/jpeg", base64: flipped.toString("base64") };
}

/**
 * Draws every planned stop and returns the finished frames, in plan order,
 * each `{ mimeType, base64 }` at exactly `size`.
 *
 * `callImage({ prompt, images, aspectRatio })` resolves to an image and
 * `callText({ prompt, images, responseSchema })` to the model's text — the job
 * routes both through the tenant's keys, the bench script calls OpenRouter
 * directly. `onStop(id)` is told as each stop's frame is drawn, and
 * `onDrawn(id, image)` is handed each frame as finally drawn, before it is
 * lined up (the bench saves them).
 *
 * The stops are drawn one after another, in turn order, so each sees the
 * frames before it: the back is drawn knowing what the side became.
 */
async function makeKeyframes({ views, reading, plan, size, aspectRatio, callImage, callText, onStop, onDrawn, log = console.warn }) {
  const symmetric = plan.symmetric;
  const spec = reading?.spec || "";
  const elevation = reading?.frontElevation ?? DEFAULT_ELEVATION;
  const guideFor = (id) => reading?.angles?.[ANGLE_KEYS[id]] || "";
  const showsOf = (i) => reading?.photos[i]?.shows ?? "unclear";
  const frontSource = plan.stops[0].source;
  const drawn = {};

  // Each photo once, whichever slots it was dropped into — the evidence a frame is checked against.
  const distinct = views.map((view, i) => ({ view, i })).filter(({ view, i }) => views.findIndex((other) => other.base64 === view.base64) === i);

  const references = (exclude) =>
    distinct
      .filter(({ i }) => i !== frontSource && !exclude.includes(i))
      .slice(0, MAX_REFERENCES)
      .map(({ view, i }) => ({ image: view, input: { kind: "reference", shows: showsOf(i) } }));

  const drawFront = async (corrections) => {
    if (frontSource != null) {
      // A retouch of the person's own Front photo: the camera stays where it was.
      return callImage({ prompt: buildFrontKeyframePrompt(), images: [views[frontSource]], aspectRatio });
    }
    const photos = distinct.slice(0, MAX_REFERENCES + 1);
    return callImage({
      prompt: buildDrawnFrontKeyframePrompt({ photos: photos.map(({ i }) => showsOf(i)), guide: guideFor("front"), spec, elevation, corrections }),
      images: await Promise.all(photos.map(({ view }) => asContext(view))),
      aspectRatio,
    });
  };

  const drawStop = async (stop, corrections) => {
    if (stop.id === "front") return drawFront(corrections);
    const order = STOP_ORDER.indexOf(stop.id);
    const parts = STOP_ORDER.slice(1, order)
      .filter((earlier) => drawn[earlier])
      .map((earlier) => ({ image: drawn[earlier], input: { kind: "frame", stop: earlier } }));
    if (stop.source != null) {
      parts.push({ image: stop.flip ? await flipImage(views[stop.source]) : views[stop.source], input: { kind: "photo" } });
    }
    parts.push(...references(stop.source != null ? [stop.source] : []));
    return callImage({
      prompt: buildTurnedKeyframePrompt({
        stop: stop.id,
        inputs: parts.map((part) => part.input),
        symmetric,
        elevation,
        guide: guideFor(stop.id),
        spec,
        corrections,
      }),
      images: await Promise.all([drawn.front, ...parts.map((part) => part.image)].map(asContext)),
      aspectRatio,
    });
  };

  /*
   * The check, against the person's own photos. Best-effort: a frame whose
   * check fails to run is filmed as drawn. Resolves to the verdict, or null.
   */
  const checkStop = async (stop) => {
    if (!callText) return null;
    const evidence = distinct.slice(0, MAX_REFERENCES + 1);
    try {
      const raw = parseJson(
        await callText({
          prompt: buildKeyframeCheckPrompt({ stop: stop.id, photos: evidence.map(({ i }) => showsOf(i)) }),
          images: await Promise.all(
            [...(stop.id === "front" ? [] : [drawn.front]), drawn[stop.id], ...evidence.map(({ view }) => view)].map(asContext)
          ),
          responseSchema: KEYFRAME_CHECK_SCHEMA(),
        })
      );
      return raw && typeof raw === "object" ? raw : null;
    } catch (err) {
      log(`${STOP_LABELS[stop.id]} frame check failed, filming it unchecked: ${err.message}`);
      return null;
    }
  };

  /*
   * Draw, check, put right — each frame before the next is drawn from it.
   * Checked all together at the end, a back that was redrawn left the far
   * side drawn from the back it replaced: two frames that no longer agreed,
   * which Wan filmed as a jump rather than a turn.
   *
   * A retouched Front photo is not checked: it is the photograph. A front
   * drawn from other photos is, like every other drawn frame.
   */
  const settle = async (stop) => {
    if (stop.id === "front" && frontSource != null) return;
    for (let redraw = 0; redraw <= MAX_REDRAWS; redraw++) {
      const verdict = await checkStop(stop);
      if (!verdict) return;
      // From behind, "mirrored" has no sides to swap — only the side frames can face the wrong way.
      const sideways = stop.id === "side" || stop.id === "other-side";
      const facesWrongWay = sideways ? verdict.orientation !== "correct" : verdict.orientation === "wrong";
      if (verdict.orientation === "mirrored" && symmetric && sideways && verdict.samePiece !== false) {
        // Facing the wrong way, but the piece is symmetrical: its mirror image is the right frame.
        log(`${STOP_LABELS[stop.id]} frame faced the wrong way — mirrored it`);
        drawn[stop.id] = await flipImage(drawn[stop.id]);
        return;
      }
      const passed = verdict.samePiece !== false && !facesWrongWay && verdict.whole !== false;
      if (passed) return;
      if (redraw === MAX_REDRAWS) {
        log(`${STOP_LABELS[stop.id]} frame still failing its check after ${MAX_REDRAWS} redraws — filming it as drawn`);
        return;
      }
      const corrections =
        String(verdict.problems || "").trim() ||
        [
          verdict.samePiece === false ? "it does not match the piece in the photographs" : "",
          facesWrongWay ? "it shows the wrong angle" : "",
          verdict.whole === false ? "the piece must be whole, uncropped, on plain white" : "",
        ]
          .filter(Boolean)
          .join("; ");
      log(`${STOP_LABELS[stop.id]} frame failed its check (${corrections}) — drawing it again`);
      drawn[stop.id] = await drawStop(stop, corrections);
    }
  };

  const toDraw = plan.stops.filter((stop) => !stop.mirror);
  for (const stop of toDraw) {
    drawn[stop.id] = await drawStop(stop);
    await settle(stop);
    await onStop?.(stop.id);
  }

  for (const [id, image] of Object.entries(drawn)) await onDrawn?.(id, image);
  const aligned = await alignKeyframes(drawn, size, elevation);
  if (plan.stops.some((stop) => stop.mirror)) aligned["other-side"] = await flipImage(aligned.side);
  return plan.stops.map((stop) => aligned[stop.id]);
}

/*
 * ── Lining the frames up ──
 */

/**
 * Where the piece is in a frame: the box round every pixel dark or coloured
 * enough to be jewellery rather than backdrop. The contact shadow is left
 * out — it is light and colourless, and drawn a little differently in every
 * frame, so counting it would shift each frame's box by a different amount.
 * Rows and columns with only a speck or two in them are ignored.
 */
const BOX = { long: 768, dark: 72, chroma: 28, share: 0.004 };

async function pieceBox(buffer) {
  const meta = await sharp(buffer, { failOn: "none" }).metadata();
  const { data, info } = await sharp(buffer, { failOn: "none" })
    .flatten({ background: "#ffffff" })
    .resize(BOX.long, BOX.long, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * channels;
      const low = Math.min(data[i], data[i + 1], data[i + 2]);
      const high = Math.max(data[i], data[i + 1], data[i + 2]);
      if (255 - low >= BOX.dark || high - low >= BOX.chroma) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  const rowMin = Math.max(2, Math.round(w * BOX.share));
  const colMin = Math.max(2, Math.round(h * BOX.share));
  const top = rows.findIndex((count) => count >= rowMin);
  const bottom = rows.findLastIndex((count) => count >= rowMin);
  const left = cols.findIndex((count) => count >= colMin);
  const right = cols.findLastIndex((count) => count >= colMin);
  if (top < 0 || left < 0 || bottom <= top || right <= left) return null;

  const scale = meta.width / w;
  return { left: left * scale, top: top * scale, width: (right - left + 1) * scale, height: (bottom - top + 1) * scale };
}

/** How much of the clip's frame the piece may take at its widest and tallest — room for the angles in between. */
const FILL = { width: 0.8, height: 0.7 };
/** The most one frame is rescaled against the front — beyond this the box itself is more likely wrong. */
const MAX_RESCALE = 1.5;

/**
 * Every drawn frame scaled and centred onto one white canvas of the clip's size.
 *
 * Scale: a turn about the vertical axis keeps `height + width × sin(camera
 * height)` the same at every quarter. Seen level, the piece's height never
 * changes as it turns; seen from above, part of what looks like height is
 * the piece's depth, and a quarter-turn swaps its depth for its width. So
 * each frame is scaled until that measure matches the front's, which puts the
 * back at exactly the front's size and the sides at theirs, wherever the
 * model drew them. Then one scale for all of them, so the largest still fits.
 *
 * Position: each frame's piece is centred on the canvas — the turn's axis.
 */
async function alignKeyframes(drawn, { width, height }, elevation = DEFAULT_ELEVATION) {
  const lean = Math.sin((elevation * Math.PI) / 180);
  const entries = await Promise.all(
    Object.entries(drawn).map(async ([id, image]) => {
      let buffer = Buffer.from(image.base64, "base64");
      // Models answer with a backdrop of ~250, not 255: made exactly white so it meets the canvas without a seam.
      const purified = await purifyWhiteBackground(buffer, image.mimeType).catch(() => null);
      if (purified) buffer = purified.buffer;
      const meta = await sharp(buffer, { failOn: "none" }).metadata();
      return { id, buffer, meta, box: await pieceBox(buffer) };
    })
  );

  const front = entries.find((entry) => entry.id === "front");
  const measure = (box) => box.height + box.width * lean;
  const relative = entries.map((entry) =>
    front?.box && entry.box ? Math.min(MAX_RESCALE, Math.max(1 / MAX_RESCALE, measure(front.box) / measure(entry.box))) : 1
  );
  const extent = (entry) => entry.box ?? { width: entry.meta.width, height: entry.meta.height };
  const fit = Math.min(
    ...entries.map((entry, k) => (FILL.width * width) / (extent(entry).width * relative[k])),
    ...entries.map((entry, k) => (FILL.height * height) / (extent(entry).height * relative[k]))
  );

  const placed = await Promise.all(
    entries.map(async (entry, k) => [entry.id, await placeOnCanvas(entry, fit * relative[k], { width, height })])
  );
  return Object.fromEntries(placed);
}

/** One frame scaled by `scale` and cropped or padded with white so its piece sits at the canvas centre. */
async function placeOnCanvas({ buffer, meta, box }, scale, { width, height }) {
  const scaledWidth = Math.max(1, Math.round(meta.width * scale));
  const scaledHeight = Math.max(1, Math.round(meta.height * scale));
  const centreX = (box ? box.left + box.width / 2 : meta.width / 2) * scale;
  const centreY = (box ? box.top + box.height / 2 : meta.height / 2) * scale;
  const left = Math.round(centreX - width / 2);
  const top = Math.round(centreY - height / 2);
  const pad = {
    left: Math.max(0, -left),
    top: Math.max(0, -top),
    right: Math.max(0, left + width - scaledWidth),
    bottom: Math.max(0, top + height - scaledHeight),
  };

  // Two passes, raw in between, so the frame is compressed once — at the end.
  const { data, info } = await sharp(buffer, { failOn: "none" })
    .flatten({ background: "#ffffff" })
    .resize(scaledWidth, scaledHeight, { kernel: "lanczos3" })
    .extend({ ...pad, background: "#ffffff" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const framed = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .extract({ left: left + pad.left, top: top + pad.top, width, height })
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
    .toBuffer();
  return { mimeType: "image/jpeg", base64: framed.toString("base64") };
}

module.exports = {
  STOP_LABELS,
  readPiece,
  planStops,
  studioSegments,
  makeKeyframes,
  alignKeyframes,
  pieceBox,
};
