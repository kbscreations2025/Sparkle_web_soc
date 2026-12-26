const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const sharp = require("sharp");
const { studioSegments, facesWrongWay, showsFrom, alignKeyframes, pieceBox } = require("./video/keyframes");
const { assembleLoop, filmSegments } = require("./video/turntable");
const { FACINGS } = require("./prompts/video");

const DEGREES = { Front: 0, Side: 90, Back: 180, "Other side": 270 };

test("every studio plan plays one whole turn, one way, with no gap", () => {
  for (const plan of [{ halfTurn: true }, { mirrorHalves: true }, {}]) {
    const { segments, loop } = studioSegments(plan, 8);
    assert.equal(loop.length, 4);
    loop.forEach(({ segment, reverse, flip }, k) => {
      const filmed = segments[segment];
      // Never from a side: that is where the model goes the long way round.
      assert.ok(["Front", "Back"].includes(filmed.from));
      // Mirrored, a view at one angle is the view as far round the other way.
      const seen = (label) => (flip ? 360 - DEGREES[label] : DEGREES[label]) % 360;
      const [start, end] = (reverse ? [filmed.to, filmed.from] : [filmed.from, filmed.to]).map(seen);
      // A piece alike from behind looks the same half a turn on.
      const round = plan.halfTurn ? 180 : 360;
      assert.equal(start % round, (k * 90) % round);
      assert.equal(end % round, ((k + 1) * 90) % round);
    });
  }
});

test("a take that went the long way round is caught, a true one is not", () => {
  const at = (...degrees) => degrees.map((d) => FACINGS[d / 45]);
  // As read from a real clip: Side → Back swung back past the front, Front → Side turned true.
  assert.equal(facesWrongWay(at(90, 45, 0, 315, 270, 225), 135), true);
  assert.equal(facesWrongWay(at(0, 45, 45, 45, 45, 90), 45), false);
  assert.equal(facesWrongWay(at(0, 0, 315, 315, 270, 270), 315), false);
  // Back → Other side ran on to the front, then jumped back to its last frame.
  assert.equal(facesWrongWay(at(180, 225, 270, 270, 315, 315), 225), true);
  // One misread still is not enough.
  assert.equal(facesWrongWay(at(180, 225, 45, 225, 270, 270), 225), false);
});

test("the back is lined up as wide as the front, whatever stands up behind", async () => {
  const drawing = async (shapes) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#fff"/><g fill="#742">${shapes}</g></svg>`;
    return { mimeType: "image/png", base64: (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64") };
  };
  const frames = await alignKeyframes(
    {
      front: await drawing('<ellipse cx="640" cy="360" rx="400" ry="140"/>'),
      // Drawn smaller, its clasp standing up at the far side.
      back: await drawing('<ellipse cx="640" cy="400" rx="300" ry="105"/><rect x="560" y="200" width="160" height="120"/>'),
    },
    { width: 1280, height: 720 },
    20
  );
  const [front, back] = await Promise.all([frames.front, frames.back].map((frame) => pieceBox(Buffer.from(frame.base64, "base64"))));
  assert.ok(Math.abs(back.width / front.width - 1) < 0.02, `${back.width} against ${front.width}`);
});

test("a photo's view comes from where the front points and how high the camera was", () => {
  // The back of a ring lying down, which the reader names "bottom".
  assert.equal(showsFrom({ facing: "away from the camera", cameraHeight: 25, shows: "bottom" }), "back");
  assert.equal(showsFrom({ facing: "away from the camera", cameraHeight: 88, shows: "back" }), "top");
  assert.equal(showsFrom({ facing: "left", cameraHeight: 10, shows: "three-quarter" }), "side-front-left");
  assert.equal(showsFrom({ facing: "toward the camera and left", cameraHeight: 10, shows: "front" }), "three-quarter");
  assert.equal(showsFrom({ facing: "left", cameraHeight: 10, shows: "detail" }), "detail");
  assert.equal(showsFrom({ shows: "back" }), "back");
  assert.equal(showsFrom(), "unclear");
});

// A quick clip: each frame a flat grey, getting lighter, so its order can be read back.
const clip = execFileSync(ffmpegPath, ["-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=160x90:r=30:d=1,geq=lum='20+N*6':cb=128:cr=128",
  "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "-"]);
const greys = (mp4) => {
  const raw = execFileSync(ffmpegPath, ["-loglevel", "error", "-i", "-", "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"], { input: mp4 });
  return [...raw];
};
const rises = (list) => list.every((value, i) => i === 0 || value > list[i - 1]);

test("the loop plays forwards, backwards and the other way round", async () => {
  const base = { degrees: [360], loopSeconds: 0.5, fps: 24, aspectRatio: "16:9", width: 160, height: 90 };
  const [forwards, backwards, turnedRound] = await Promise.all([
    assembleLoop([clip], { ...base, loop: [{ segment: 0 }] }),
    assembleLoop([clip], { ...base, loop: [{ segment: 0, reverse: true }] }),
    assembleLoop([clip], { ...base, loop: [{ segment: 0 }], leftToRight: true }),
  ]).then((clips) => clips.map(greys));
  assert.equal(forwards.length, 12);
  assert.ok(rises(forwards));
  assert.ok(rises(backwards.toReversed()));
  // Still opens on the front, then runs from the end back.
  assert.equal(turnedRound[0], Math.min(...turnedRound));
  assert.ok(rises(turnedRound.slice(1).reverse()));
});

test("a quarter that goes the wrong way is filmed again, and never handed over", async () => {
  let takes = 0;
  const film = async () => ({ buffer: clip, take: ++takes });
  const options = { segments: [{ from: "Front", to: "Side" }], film, aspectRatio: "16:9", log: () => {} };
  const { filmed } = await filmSegments({ ...options, wentWrongWay: async () => takes < 2 });
  assert.equal(filmed[0].take, 2);
  await assert.rejects(filmSegments({ ...options, wentWrongWay: async () => true }), { expose: true, noRetry: true });
});

test("a quarter that keeps jumping is never handed over", async () => {
  // Still for a second, then one jump.
  const jumpy = execFileSync(ffmpegPath, ["-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=160x90:r=30:d=1,geq=lum='if(gt(N,27),200,20)':cb=128:cr=128",
    "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "-"]);
  let takes = 0;
  const film = async () => ({ buffer: takes++ < 2 ? jumpy : clip });
  const options = { segments: [{ from: "Back", to: "Other side" }], aspectRatio: "16:9", wentWrongWay: async () => false, log: () => {} };
  assert.equal((await filmSegments({ ...options, film })).filmed[0].buffer, clip);
  await assert.rejects(filmSegments({ ...options, film: async () => ({ buffer: jumpy }) }), { expose: true, noRetry: true });
});
