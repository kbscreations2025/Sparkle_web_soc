const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { promisify } = require("util");
const sharp = require("sharp");
const ffmpegPath = require("ffmpeg-static");
const { TURNTABLE } = require("../prompts/video");

const run = promisify(execFile);

/**
 * The pinned turntable's own media work: lining the person's photos up as
 * frames before the model sees them, and turning the segments it films into
 * one loop that turns at an even speed.
 *
 * Why the speed needs evening out at all: a model asked to move from one
 * pinned frame to another eases out of the first — Wan 3.0 spends its opening
 * tenth almost still (measured: a sixth of its average motion) and then
 * hurries. Played back to back, four such quarter-turns stall at every join.
 * So each segment is filmed somewhat longer than its share of the loop, the
 * motion between its frames is measured, and frames are picked at equal
 * steps of that motion — the still opening is skipped through, the rest kept
 * — which is a constant apparent speed without inventing a single frame.
 */

/** Pixel size of the finished clip. */
function frameSize(resolution, aspectRatio) {
  const long = resolution === "1080p" ? 1920 : 1280;
  const short = resolution === "1080p" ? 1080 : 720;
  return aspectRatio === "9:16" ? { width: short, height: long } : { width: long, height: short };
}

/** The colour round a photo's edge — what its letterbox bars are filled with, so they read as more backdrop. */
async function edgeColour(buffer) {
  const side = 64;
  const { data, info } = await sharp(buffer, { failOn: "none" })
    .flatten({ background: "#ffffff" })
    .resize(side, side, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = [[], [], []];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x > 1 && x < side - 2 && y > 1 && y < side - 2) continue;
      const i = (y * side + x) * info.channels;
      for (let c = 0; c < 3; c++) channels[c].push(data[i + c]);
    }
  }
  const [r, g, b] = channels.map((values) => values.sort((p, q) => p - q)[values.length >> 1]);
  return { r, g, b };
}

/**
 * Every pinned photo as a frame of exactly the clip's size and shape: the
 * photo whole and centred, on bars of its own backdrop colour. Each segment
 * opens on one of these and lands on the next, so they must agree in size —
 * otherwise the piece jumps at every join.
 */
async function framePhotos(images, { width, height }) {
  return Promise.all(
    images.map(async (image) => {
      const buffer = Buffer.from(image.base64, "base64");
      const background = await edgeColour(buffer);
      const framed = await sharp(buffer, { failOn: "none" })
        .rotate()
        .flatten({ background })
        .resize(width, height, { fit: "contain", background })
        .jpeg({ quality: 92 })
        .toBuffer();
      return { mimeType: "image/jpeg", base64: framed.toString("base64") };
    })
  );
}

/**
 * Which segments to film, and the order they play in, from what the photos
 * show rather than which slots they sit in.
 *
 * `pinned` are the labelled angles present, in turn order, each with the
 * index of its photo in `images` (parsed `{ base64 }`) and its `degrees`.
 * The same photo in Front and Back says the piece looks the same from behind:
 * the second half of a turn is then the first half again, so only Front →
 * Side → Back is filmed, and played twice. Filming the whole turn between
 * repeated photos is what made it swing back — between identical frames a
 * model can't tell which way to keep turning.
 *
 * Returns `{ segments, loop, halfTurn, distinct }`, or `{ error }`.
 */
function planTurntable({ pinned, images, loopSeconds }) {
  const same = (a, b) => Boolean(a && b) && images[a.index].base64 === images[b.index].base64;
  const at = (label) => pinned.find((angle) => angle.label === label);
  const front = at("Front");
  const back = at("Back");
  const side = at("Side") || at("Other side");
  const otherSide = at("Side") ? at("Other side") : null;

  const distinct = pinned.filter((angle, i) => pinned.findIndex((other) => same(other, angle)) === i).length;
  if (distinct < 2) {
    return { error: "These photos all show the same angle — add the Side photo so the piece has somewhere to turn to." };
  }

  // Looks the same from behind (and, when both sides were given, from either
  // side). With no Back photo at all it is taken to, as most jewellery does —
  // far better than one long segment from the side all the way round to the
  // front, which a model takes the short way back.
  const halfTurn = Boolean(side && (!back || same(front, back)) && (!otherSide || same(side, otherSide)));
  const position = (angle) => pinned.indexOf(angle);
  const segments = halfTurn
    ? [
        { fromPin: position(front), toPin: position(side), degrees: 90 },
        { fromPin: position(side), toPin: position(back || front), degrees: 90 },
      ]
    : pinned.map((angle, i) => {
        const next = pinned[(i + 1) % pinned.length];
        return { fromPin: i, toPin: (i + 1) % pinned.length, degrees: (next.degrees - angle.degrees + 360) % 360 || 360 };
      });

  const seconds = segmentSeconds({
    loopSeconds,
    degrees: segments.map((segment) => segment.degrees),
    min: TURNTABLE.minSegmentSeconds,
    max: TURNTABLE.maxSegmentSeconds,
  });
  segments.forEach((segment, i) => {
    segment.seconds = seconds[i];
    segment.from = pinned[segment.fromPin].label;
    // A half turn ends on the back, whichever photo stands in for it.
    segment.to = halfTurn && i === 1 ? "Back" : pinned[segment.toPin].label;
  });

  // The order the filmed segments play in: a half turn twice over.
  return { segments, loop: halfTurn ? [0, 1, 0, 1] : segments.map((_, i) => i), halfTurn, distinct };
}

/** Filmed this much longer than its share: enough that even the fastest stretch needs no frame shown twice. */
const SPARE = 1.4;

/**
 * How long to film each segment: its share of the loop (by the angle it
 * turns through), and some more, so there are frames to spare when the
 * still opening is skipped — within what the model accepts.
 */
function segmentSeconds({ loopSeconds, degrees, min, max }) {
  return degrees.map((angle) => Math.max(min, Math.min(max, Math.ceil(((loopSeconds * angle) / 360) * SPARE))));
}

/** Small grey copy the motion is measured on. */
const MOTION_LONG_SIDE = 192;

/**
 * Near-white lifted to white, for a clip filmed on a white backdrop. A video
 * model lets a white backdrop breathe a few levels up and down as it goes; on
 * a measuring copy that breathing reads as motion where there is none, and in
 * the finished clip it shows as the background pulsing at every join. Only
 * the top of the range moves — unchanged up to `low`, white from `high`, a
 * straight ramp between — so the piece, darker than that almost everywhere,
 * is left alone.
 */
const WHITE_LIFT = { low: 222, high: 238 };

function liftExpression(white, { low, high } = WHITE_LIFT) {
  return `if(lt(val,${low}),val,if(gt(val,${high}),${white},val+(${white}-val)*(val-${low})/${high - low}))`;
}

/**
 * Every frame of a clip as a small grey image — what motion and retracing are
 * measured on. `white` lifts a white backdrop first (see WHITE_LIFT); `flip`
 * mirrors every frame left to right.
 */
async function greyFrames(file, aspectRatio, { white = false, flip = false } = {}) {
  const width = aspectRatio === "9:16" ? 108 : MOTION_LONG_SIDE;
  const height = aspectRatio === "9:16" ? MOTION_LONG_SIDE : 108;
  const lift = white ? `,lut=c0='${liftExpression(255)}'` : "";
  const mirror = flip ? ",hflip" : "";
  const { stdout } = await run(
    ffmpegPath,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      file,
      "-vf",
      `scale=${width}:${height},format=gray${lift}${mirror}`,
      "-fps_mode",
      "passthrough",
      "-f",
      "rawvideo",
      "-",
    ],
    { encoding: "buffer", maxBuffer: 1 << 28 }
  );
  const size = width * height;
  return Array.from({ length: Math.floor(stdout.length / size) }, (_, f) => stdout.subarray(f * size, (f + 1) * size));
}

function meanDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/** How much each frame differs from the one before — the speed of the turn, frame by frame. */
async function motionOf(file, aspectRatio, options) {
  const frames = await greyFrames(file, aspectRatio, options);
  const motion = new Float64Array(Math.max(0, frames.length - 1));
  for (let f = 1; f < frames.length; f++) motion[f - 1] = meanDifference(frames[f], frames[f - 1]);
  return motion;
}

/** Runs `fn(files, dir)` with each buffer written to a temporary file in `dir`, removed afterwards. */
async function withFiles(buffers, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "turn-"));
  try {
    const files = await Promise.all(
      buffers.map(async (buffer, index) => {
        const file = path.join(dir, `clip-${index}.mp4`);
        await fs.writeFile(file, buffer);
        return file;
      })
    );
    return await fn(files, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Whether a segment carried on turning or went back the way the one before it
 * came: its frames against the previous segment's, matched in the same order
 * and in reverse. A segment that retraces looks like the previous one played
 * backwards, so the reversed match is far closer — measured on our clips, a
 * retraced quarter scored 0.29–0.40, quarters that kept turning 0.78–1.0.
 *
 * Returns reversed ÷ same-order: lower means more of a retrace.
 *
 * Mirror-aware. On a piece whose two halves mirror each other, a segment that
 * carries on turning shows the previous one mirrored and reversed — which,
 * for such a piece, looks just like the previous one reversed. Measured on a
 * one-photo ring: its continuing quarter scored 0.49 here, three takes in a
 * row, and each was a retake for nothing. So a segment only counts as turned
 * back when it is clearly closer to the plain reverse than to the mirrored
 * one; where the two can't be told apart, neither can anyone watching.
 */
const RETRACE_RATIO = 0.6;
/** How much closer than the mirrored reverse the plain reverse must be to call a segment turned back. */
const MIRROR_MARGIN = 0.85;

async function retraceScore(segment, previous, aspectRatio, { white = false } = {}) {
  return withFiles([segment, previous], async ([segmentFile, previousFile]) => {
    const [now, before, mirrored] = await Promise.all([
      greyFrames(segmentFile, aspectRatio, { white }),
      greyFrames(previousFile, aspectRatio, { white }),
      greyFrames(previousFile, aspectRatio, { white, flip: true }),
    ]);
    if (now.length < 2 || before.length < 2) return 1;
    const samples = 9;
    let sameOrder = 0;
    let reversed = 0;
    let mirroredReversed = 0;
    for (let s = 1; s < samples; s++) {
      const t = s / samples;
      const frame = now[Math.floor(t * (now.length - 1))];
      const back = Math.floor((1 - t) * (before.length - 1));
      sameOrder += meanDifference(frame, before[Math.floor(t * (before.length - 1))]);
      reversed += meanDifference(frame, before[back]);
      mirroredReversed += meanDifference(frame, mirrored[back]);
    }
    if (!(reversed < mirroredReversed * MIRROR_MARGIN)) return 1;
    return sameOrder > 0 ? reversed / sameOrder : 1;
  });
}

/** Whether a segment went back the way it came — see RETRACE_RATIO. */
function retraced(score) {
  return score < RETRACE_RATIO;
}

/**
 * A segment's biggest single step against its average one. The model
 * sometimes fails a turn by holding near the first frame and then snapping to
 * the last in a frame or two — no evening out can fix that, because the
 * frames in between were never made. Measured on our own clips: smooth turns
 * stay at or below 2.4, a snapped one was 7.4.
 */
const SNAP_RATIO = 4;

async function turnJump(buffer, aspectRatio, options) {
  return withFiles([buffer], async ([file]) => {
    const motion = await motionOf(file, aspectRatio, options);
    if (!motion.length) return Infinity;
    const mean = motion.reduce((sum, step) => sum + step, 0) / motion.length;
    return mean > 0 ? Math.max(...motion) / mean : Infinity;
  });
}

/** Whether a segment snapped rather than turned — see SNAP_RATIO. */
function snapped(jump) {
  return jump > SNAP_RATIO;
}

/** `count` stills of a clip, evenly spread and leaving out its two ends, as JPEGs. */
async function stillsOf(buffer, { seconds, count }) {
  return withFiles([buffer], async ([file], dir) => {
    await run(ffmpegPath, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      file,
      "-vf",
      `fps=${(count + 1) / seconds},scale=640:-2`,
      "-q:v",
      "4",
      path.join(dir, "still-%02d.jpg"),
    ]);
    // The first still is the opening frame.
    const names = (await fs.readdir(dir)).filter((name) => name.startsWith("still-")).sort().slice(1, count + 1);
    return Promise.all(names.map(async (name) => ({ mimeType: "image/jpeg", base64: (await fs.readFile(path.join(dir, name))).toString("base64") })));
  });
}

/** How many times a segment that went wrong is filmed again, keeping the best take: one more is far cheaper than losing the whole turn. */
const MAX_RETAKES = 3;

/**
 * Films every segment at once, then checks each and films it again — up to
 * MAX_RETAKES times, keeping the best take — when it:
 *  - snapped: held still, then jumped to its last frame (turnJump). A snap
 *    is a visible jump no evening-out can mend, so it gets the same retakes
 *    as a turn that went backwards: one retake was not always enough;
 *  - went the wrong way: `wentWrongWay(take, segment)` says so, from what its
 *    frames show (a studio turn, see turnedWrongWay in keyframes.js).
 *    One that still does either after every retake fails the call — a turn that
 *    jumps or swings backwards is not worth handing over, and a failed run is
 *    refunded;
 *  - turned back, when no such check is given: played the segment before it
 *    in reverse (retraceScore).
 * One segment that fails fails the whole call: a turn with a missing quarter
 * is not a turntable.
 *
 * `film(segment)` makes one take and resolves to `{ buffer, ...anything }`;
 * `onFilmed(segment)` is told as each first take lands (for a progress bar).
 *
 * @returns `{ filmed, scores }` — the kept take per segment, in order, and how
 *   well each carried on from the one before (1 = fully; below 0.6 it turned back).
 */
async function filmSegments({ segments, film, aspectRatio, white = false, wentWrongWay, onFilmed, log = console.warn }) {
  const shoot = async (segment) => {
    const take = await film(segment);
    const [jump, wrongWay] = await Promise.all([turnJump(take.buffer, aspectRatio, { white }), wentWrongWay?.(take.buffer, segment) ?? false]);
    return { ...take, jump, wrongWay };
  };
  const better = (a, b) => (a.wrongWay === b.wrongWay ? a.jump < b.jump : !a.wrongWay);

  const filmed = await Promise.all(
    segments.map(async (segment) => {
      let take = await shoot(segment);
      for (let retake = 0; retake < MAX_RETAKES && (take.wrongWay || snapped(take.jump)); retake++) {
        log(`${segment.from} → ${segment.to} ${take.wrongWay ? "went the wrong way" : `snapped (${take.jump.toFixed(1)}×)`}, filming it again`);
        const again = await shoot(segment);
        if (better(again, take)) take = again;
      }
      if (take.wrongWay || snapped(take.jump)) {
        const err = new Error("The 360° didn't turn smoothly after several tries, so it was stopped and not charged. Please try again — a photo of each side helps.");
        err.expose = true;
        err.noRetry = true;
        throw err;
      }
      await onFilmed?.(segment);
      return take;
    })
  );

  if (wentWrongWay) return { filmed, scores: filmed.map(() => 1) };

  // Each segment against the one before it: refilm any that turned back. The
  // scores are taken afresh every round, since a retake changes what the
  // segment after it is measured against.
  const scoreAll = () =>
    Promise.all(filmed.map((take, k) => (k === 0 ? 1 : retraceScore(take.buffer, filmed[k - 1].buffer, aspectRatio, { white }))));
  let scores = await scoreAll();
  for (let round = 0; round < MAX_RETAKES; round++) {
    const turnedBack = scores.map((score, k) => (k > 0 && retraced(score) ? k : -1)).filter((k) => k > 0);
    if (!turnedBack.length) break;
    log(`${turnedBack.map((k) => `${segments[k].from} → ${segments[k].to} (${scores[k].toFixed(2)})`).join(", ")} turned back, filming again`);
    await Promise.all(
      turnedBack.map(async (k) => {
        const retake = await shoot(segments[k]);
        const score = await retraceScore(retake.buffer, filmed[k - 1].buffer, aspectRatio, { white });
        if (score > scores[k] && !snapped(retake.jump)) filmed[k] = retake;
      })
    );
    scores = await scoreAll();
  }
  return { filmed, scores };
}

/**
 * Which of a segment's frames to keep, so its turn plays at one speed:
 * `count` frames at equal steps of the measured motion, always increasing,
 * starting on the first frame (the pinned photo) and never including the
 * last — the next segment opens on that same photo.
 */
function evenFrames(motion, count) {
  const frames = motion.length + 1;
  const usable = frames - 1;
  if (count >= usable) {
    return Array.from({ length: count }, (_, k) => Math.min(usable - 1, Math.floor((k * usable) / count)));
  }
  const cumulative = new Float64Array(frames);
  for (let i = 1; i < frames; i++) cumulative[i] = cumulative[i - 1] + motion[i - 1];
  const total = cumulative[usable];

  const picks = [];
  let previous = -1;
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = total > 0 ? (total * k) / count : (usable * k) / count;
    const at = (i) => (total > 0 ? cumulative[i] : i);
    while (j < usable && at(j + 1) <= target) j++;
    let pick = j + 1 < usable && target - at(j) > at(j + 1) - target ? j + 1 : j;
    // Strictly after the last pick, and leaving room for every pick still to come.
    pick = Math.min(Math.max(pick, previous + 1), usable - (count - k));
    picks.push(pick);
    previous = pick;
  }
  return picks;
}

/** evenFrames for a segment played backwards: from its last frame (the pinned one) down, never reaching its first. */
function evenFramesReversed(motion, count) {
  return evenFrames(motion.slice().reverse(), count).map((pick) => motion.length - pick);
}

/**
 * The finished loop from the segments the model filmed.
 *
 * `loop` is what plays, in order: `{ segment, reverse, flip }`, a segment
 * played forwards or backwards, as filmed or mirrored left to right — how a
 * whole turn is made of the quarters worth filming (see studioSegments). Each
 * gets frames in proportion to the angle it turns through, picked for an even
 * speed, then everything is joined at one frame rate. The last one ends on the
 * front photo, which is where the clip begins, so that frame is left out and
 * the clip loops without a repeated frame.
 *
 * `leftToRight` turns the piece the other way: the same frames, still opening
 * on the front, then the rest from last to first.
 *
 * `white` says the turn was filmed on a white backdrop (a studio 360°): the
 * speed is then measured with that backdrop lifted to white, and the finished
 * clip's backdrop is lifted the same way, so it stays one white from the first
 * frame to the last instead of breathing at the joins (see WHITE_LIFT).
 *
 * The frames go through a file each as raw video, so they can be played in any
 * order without holding a clip in memory or compressing it twice.
 * shortcut: up to 1.1 GB of temporary disk for 15s at 1080p, make it a
 * lossless codec if the server's disk runs short.
 *
 * @param segments  MP4 buffers, in the order `loop` numbers them
 * @param degrees   the angle each entry of `loop` turns through
 * @returns the MP4 bytes
 */
async function assembleLoop(segments, { loop, degrees, loopSeconds, fps, aspectRatio, width, height, white = false, leftToRight = false }) {
  return withFiles(segments, async (files, dir) => {
    // The loop's frames, shared out by angle — every frame of it is one step of the same turn.
    const total = Math.round(loopSeconds * fps);
    const turned = degrees.reduce((sum, angle) => sum + angle, 0);
    const counts = degrees.map((angle) => Math.floor((total * angle) / turned));
    const left = total - counts.reduce((sum, n) => sum + n, 0);
    for (let k = 0; k < left; k++) counts[k % counts.length] += 1;

    const motions = await Promise.all(files.map((file) => motionOf(file, aspectRatio, { white })));
    const frameBytes = (width * height * 3) / 2;

    // One at a time: each writes a raw file, and Render's disk and processor are shared with other jobs.
    const frames = [];
    for (const [index, { segment, reverse = false, flip = false }] of loop.entries()) {
      const picks = (reverse ? evenFramesReversed : evenFrames)(motions[segment], counts[index]);
      const wanted = [...new Set(picks)].sort((a, b) => a - b);
      const raw = path.join(dir, `part-${index}.yuv`);
      await run(ffmpegPath, [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        files[segment],
        "-vf",
        // Inside the quotes the commas are the expression's, not the filter graph's.
        `select='${wanted.map((n) => `eq(n,${n})`).join("+")}',` +
          // Studio range on the way in, so the lift below knows where white is (235).
          `scale=${width}:${height}:force_original_aspect_ratio=decrease:out_range=tv,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2${white ? ":color=white" : ""},setsar=1${flip ? ",hflip" : ""},format=yuv420p`,
        "-fps_mode",
        "passthrough",
        "-f",
        "rawvideo",
        raw,
      ]);
      frames.push(...picks.map((n) => ({ raw, at: wanted.indexOf(n) * frameBytes })));
    }
    if (leftToRight) frames.push(...frames.splice(1).reverse());

    // Luma only: a round trip through RGB would re-convert every colour, and
    // the stones' and metal's colours are exactly what must not move.
    const lift = white ? ["-vf", `lutyuv=y='${liftExpression(235, { low: 206, high: 222 })}'`] : [];
    const out = path.join(dir, "turntable.mp4");
    await encodeFrames(frames, frameBytes, [
      "-f",
      "rawvideo",
      "-pix_fmt",
      "yuv420p",
      "-video_size",
      `${width}x${height}`,
      "-framerate",
      String(fps),
      "-i",
      "pipe:0",
      ...lift,
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "17",
      "-movflags",
      "+faststart",
      "-an",
      out,
    ]);
    return fs.readFile(out);
  });
}

/** Runs ffmpeg with `frames` (`{ raw, at }`: a raw file and where in it) fed to its input one by one. */
async function encodeFrames(frames, frameBytes, args) {
  const handles = new Map();
  try {
    for (const { raw } of frames) if (!handles.has(raw)) handles.set(raw, await fs.open(raw));
    const child = spawn(ffmpegPath, ["-hide_banner", "-loglevel", "error", ...args], { stdio: ["pipe", "ignore", "pipe"] });
    let problem = "";
    child.stderr.on("data", (chunk) => (problem += chunk));
    const finished = new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg could not join the turn: ${problem.slice(0, 400)}`))));
    });
    const read = async function* () {
      for (const { raw, at } of frames) {
        const { buffer, bytesRead } = await handles.get(raw).read(Buffer.alloc(frameBytes), 0, frameBytes, at);
        if (bytesRead !== frameBytes) throw new Error("a frame of the turn is missing");
        yield buffer;
      }
    };
    // ffmpeg's own error says more than the broken pipe it leaves behind.
    const [fed, encoded] = await Promise.allSettled([pipeline(Readable.from(read()), child.stdin), finished]);
    if (encoded.status === "rejected") throw encoded.reason;
    if (fed.status === "rejected") throw fed.reason;
  } finally {
    await Promise.all([...handles.values()].map((handle) => handle.close()));
  }
}

module.exports = {
  frameSize,
  framePhotos,
  planTurntable,
  segmentSeconds,
  turnJump,
  snapped,
  retraceScore,
  retraced,
  filmSegments,
  stillsOf,
  motionOf,
  withFiles,
  assembleLoop,
};
