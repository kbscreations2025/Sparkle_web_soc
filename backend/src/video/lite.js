const fs = require("fs/promises");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const ffmpegPath = require("ffmpeg-static");
const { withFiles } = require("./turntable");

const run = promisify(execFile);

/**
 * The smaller copy kept beside every finished clip, for a viewer on a slow
 * connection: one step down from what was made. A 1080p clip keeps a 720p copy
 * and a 720p clip a 480p one. The numbers are the short side, so a 9:16 clip
 * shrinks to its matching shape and nothing is stretched.
 *
 * Made from the saved file, not by asking the model again, so it costs a few
 * seconds of ffmpeg and no credits. The original is never touched.
 */
const LITE_SHORT_SIDE = { "1080p": 720, "720p": 480 };

/** The size label of the smaller copy for a clip made at `quality`, or null when there is no step down. */
function liteLabelFor(quality) {
  const side = LITE_SHORT_SIDE[quality];
  return side ? `${side}p` : null;
}

/**
 * Re-encodes `buffer` (an mp4) one step below `quality`. Returns the new mp4
 * as a Buffer, or null when this quality has no smaller copy.
 */
async function makeLiteCopy(buffer, quality) {
  const side = LITE_SHORT_SIDE[quality];
  if (!side) return null;

  return withFiles([buffer], async (files, dir) => {
    const input = files[0];
    const out = path.join(dir, "lite.mp4");
    await run(
      ffmpegPath,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        input,
        // The short side down to `side` (never up), the long side following, both even.
        "-vf",
        `scale=w='if(gt(iw,ih),-2,min(${side},iw))':h='if(gt(iw,ih),min(${side},ih),-2)'`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-pix_fmt",
        "yuv420p",
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        // The header up front, so it starts playing before it has all downloaded.
        "-movflags",
        "+faststart",
        out,
      ],
      { maxBuffer: 1 << 24 }
    );
    return fs.readFile(out);
  });
}

module.exports = { makeLiteCopy, liteLabelFor, LITE_SHORT_SIDE };
