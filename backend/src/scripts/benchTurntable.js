/**
 * Bench: the studio 360° end to end on a set of photos — read, plan, draw
 * the studio frames, film the quarter-turns, join the loop — with the same
 * code the Image to Video job runs (video/keyframes.js, video/turntable.js),
 * but outside the queue and the history, so a turn can be judged and re-run.
 * Calls OpenRouter directly with the first tenant key it finds, like
 * benchCleaning.js; nothing is written to the database.
 *
 *   node src/scripts/benchTurntable.js <outDir> Front=<file> [Side=<file>] [Back=<file>] ["Other side=<file>"]
 *
 * Env: LOOP (seconds, default 8) · SPIN (right-to-left | left-to-right) · RES (720p | 1080p) · ASPECT (16:9 | 9:16) ·
 *      FILM=0 to stop once the frames are drawn (no video spend).
 *
 * Writes to <outDir>: reading.json and plan.json; drawn-<stop>.jpg (each
 * frame as the model drew it) and frame-<n>-<stop>.jpg (lined up, what the
 * turn is pinned to); segment-<n>.mp4; turntable.mp4; motion.csv (the turn's
 * speed, frame by frame) and sheet.jpg (twelve frames of the loop).
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const ffmpegPath = require("ffmpeg-static");
const { connectDb } = require("../db");
const Tenant = require("../models/tenant");
const { decryptSecret } = require("../secrets");
const openrouter = require("../providers/openrouter");
const { TURNTABLE, buildTurntableSegmentPrompt } = require("../prompts/video");
const { frameSize, filmSegments, assembleLoop, motionOf, withFiles } = require("../video/turntable");
const { readPiece, planStops, studioSegments, makeKeyframes, turnedWrongWay, STOP_LABELS } = require("../video/keyframes");

const run = promisify(execFile);
const TEXT_MODEL = TURNTABLE.readerModel;

async function main() {
  const [outDir, ...pairs] = process.argv.slice(2);
  if (!outDir || !pairs.length) throw new Error("usage: benchTurntable.js <outDir> Front=<file> [Side=<file>] ...");
  const loopSeconds = Number(process.env.LOOP) || TURNTABLE.defaultLength;
  const resolution = process.env.RES || "720p";
  const aspectRatio = process.env.ASPECT || "16:9";
  const shouldFilm = process.env.FILM !== "0";
  fs.mkdirSync(outDir, { recursive: true });
  const write = (name, data) => fs.writeFileSync(path.join(outDir, name), data);
  const started = Date.now();
  const stamp = (message) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s] ${message}`);

  // The Front first, as the job orders them.
  const given = pairs.map((pair) => {
    const [label, file] = pair.split("=");
    return {
      label,
      image: { mimeType: /\.png$/i.test(file) ? "image/png" : "image/jpeg", base64: fs.readFileSync(file).toString("base64") },
    };
  });
  given.sort((a, b) => (b.label === "Front") - (a.label === "Front"));
  const views = given.map((entry) => entry.image);
  const labels = given.map((entry) => entry.label);

  await connectDb();
  const tenant = (await Tenant.find()).find((t) => t.routableProviders().some((p) => p.provider === "openrouter"));
  if (!tenant) throw new Error("no tenant has an OpenRouter key");
  const entry = tenant.routableProviders().find((p) => p.provider === "openrouter");
  const apiKey = decryptSecret((await Tenant.loadProvider(tenant._id, entry._id)).credential, { provider: "openrouter" });

  const callText = async ({ prompt, images, responseSchema, maxOutputTokens }) =>
    (
      await openrouter.generateText({
        apiKey,
        modelId: TEXT_MODEL,
        prompt,
        images,
        responseSchema,
        thinkingBudget: 2048,
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      })
    ).text;
  let draws = 0;
  const callImage = async ({ prompt, images, aspectRatio: shape }) => {
    const t = Date.now();
    const out = await openrouter.generateImage({
      apiKey,
      modelId: TURNTABLE.keyframeModel,
      prompt,
      images,
      quality: TURNTABLE.keyframeQuality,
      aspectRatio: shape,
    });
    draws += 1;
    // Every draw as it lands, retries included — so a run that dies part-way still shows what it drew.
    write(`draw-${draws}.jpg`, Buffer.from(out.base64, "base64"));
    write(`draw-${draws}.txt`, prompt);
    stamp(`  drew frame ${draws} from ${images.length} image(s) (${Date.now() - t} ms)`);
    return out;
  };

  // REUSE=<dir> films the frames an earlier run drew, rather than reading and drawing again.
  const reuse = process.env.REUSE;
  const size = frameSize(resolution, aspectRatio);
  let reading;
  let plan;
  let frames;
  if (reuse) {
    reading = JSON.parse(fs.readFileSync(path.join(reuse, "reading.json"), "utf8"));
    plan = JSON.parse(fs.readFileSync(path.join(reuse, "plan.json"), "utf8"));
    frames = plan.stops.map((stop, n) => ({
      mimeType: "image/jpeg",
      base64: fs.readFileSync(path.join(reuse, `frame-${n}-${stop.id}.jpg`)).toString("base64"),
    }));
    stamp(`reusing ${frames.length} frames from ${reuse}`);
  } else {
    stamp(`reading ${views.length} photo(s): ${labels.join(", ")}`);
    reading = await readPiece({ views, labels, callText });
    write("reading.json", JSON.stringify(reading, null, 2));
    plan = planStops({ reading, views, labels });
  }
  stamp(
    `plan: ${plan.halfTurn ? "half turn" : "full turn"} — ${plan.stops
      .map((stop) => `${STOP_LABELS[stop.id]}${stop.mirror ? " (side mirrored)" : stop.source != null ? ` (photo ${stop.source}${stop.flip ? ", flipped" : ""})` : " (drawn)"}`)
      .join(" → ")}`
  );

  if (!reuse) {
    frames = await makeKeyframes({
      views,
      reading,
      plan,
      size,
      aspectRatio,
      callImage,
      callText,
      onDrawn: (id, image) => write(`drawn-${id}.jpg`, Buffer.from(image.base64, "base64")),
      log: (message) => stamp(`  ${message}`),
    });
    frames.forEach((frame, n) => write(`frame-${n}-${plan.stops[n].id}.jpg`, Buffer.from(frame.base64, "base64")));
    // After drawing: makeKeyframes finishes the plan.
    write("plan.json", JSON.stringify(plan, null, 2));
    stamp("frames drawn and lined up");
  }
  if (!shouldFilm) process.exit(0);

  const { segments, loop } = studioSegments(plan, loopSeconds);
  const designSpec = reading?.spec || null;
  const film = async (segment) => {
    const t = Date.now();
    const out = await openrouter.generateVideo({
      apiKey,
      modelId: TURNTABLE.model,
      prompt: buildTurntableSegmentPrompt({ ...segment, designSpec, studio: true }),
      frames: { first: frames[segment.fromPin], last: frames[segment.toPin] },
      generateAudio: false,
      aspectRatio,
      resolution,
      durationSeconds: segment.seconds,
    });
    stamp(`  filmed ${segment.from} → ${segment.to} (${segment.seconds}s, ${((Date.now() - t) / 1000).toFixed(0)} s)`);
    return { buffer: Buffer.from(out.base64, "base64") };
  };
  stamp(`filming ${segments.length} segment(s): ${segments.map((s) => `${s.from} → ${s.to} ${s.seconds}s`).join(", ")}`);
  const wentWrongWay = plan.halfTurn || reading?.sameFromBehind ? undefined : (buffer, segment) => turnedWrongWay({ buffer, segment, frames, callText });
  const { filmed } = await filmSegments({ segments, film, aspectRatio, white: true, wentWrongWay, log: (message) => stamp(`  ${message}`) });
  filmed.forEach((take, n) => write(`segment-${n}.mp4`, take.buffer));
  stamp(`snap ratios ${filmed.map((take) => take.jump.toFixed(1)).join(", ")}`);

  const clip = await assembleLoop(
    filmed.map((take) => take.buffer),
    { loop, degrees: loop.map(({ segment }) => segments[segment].degrees), leftToRight: process.env.SPIN === "left-to-right", loopSeconds, fps: TURNTABLE.fps, aspectRatio, white: true, ...size }
  );
  write("turntable.mp4", clip);

  // How even the finished turn is: its speed frame by frame, including the
  // step from the last frame back round to the first (the loop's seam).
  const motion = await withFiles([clip], async ([file]) => motionOf(file, aspectRatio, { white: true }));
  const twice = await withFiles([clip], async ([file], dir) => {
    const looped = path.join(dir, "twice.mp4");
    await run(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-stream_loop", "1", "-i", file, "-c", "copy", looped]);
    return motionOf(looped, aspectRatio, { white: true });
  });
  const seam = twice[motion.length] ?? NaN;
  const mean = motion.reduce((sum, step) => sum + step, 0) / motion.length;
  const spread = Math.sqrt(motion.reduce((sum, step) => sum + (step - mean) ** 2, 0) / motion.length);
  write("motion.csv", ["frame,step", ...Array.from(motion, (step, k) => `${k + 1},${step.toFixed(3)}`)].join("\n"));
  stamp(
    `loop: ${motion.length + 1} frames · speed mean ${mean.toFixed(2)} · spread ${((spread / mean) * 100).toFixed(0)}% · biggest step ${(Math.max(...motion) / mean).toFixed(2)}× · seam ${(seam / mean).toFixed(2)}×`
  );

  await withFiles([clip], async ([file]) => {
    await run(ffmpegPath, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      file,
      "-vf",
      `fps=${12 / loopSeconds},scale=480:-1,tile=4x3`,
      "-frames:v",
      "1",
      "-y",
      path.join(outDir, "sheet.jpg"),
    ]);
  });
  stamp(`done — ${path.join(outDir, "turntable.mp4")}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("FAILED", err.status || "", err.message, err.error?.message?.slice?.(0, 400) || "");
  process.exit(1);
});
