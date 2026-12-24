const sharp = require("sharp");
const { encodeOutput } = require("../storage/outputEncoding");

/**
 * Takes out the pink an image model adds to a picture it edits.
 *
 * An edit is a full redraw, not a patch, and every redraw comes back a little
 * pinker, whatever the prompt says. In a real chat (Dec 2026) each pass added
 * about 6 levels of red to skin, hair and cloth and took away 2 of green;
 * after four edits the skin was plainly pink. So it is measured and taken out
 * after the fact, on every edit, before the next one starts from it.
 *
 * Colour by colour, because the model doesn't tint everything: in that chat
 * gold, silver and diamonds came back true every time, and taking the skin's
 * pink out of them too turned the diamonds green. So each colour is put back
 * by what the parts in that colour did where the edit left them alone, and
 * only if they fill enough of the picture to tell. A small piece stays as it
 * was drawn, and so does the whole picture when too little of it was left
 * alone to compare (another angle, another design).
 */

/** Both pictures are compared at this size: quick, and plenty to see a tint. */
const SIZE = 256;
/** Pixels brighter than this are plain white, which stays white. */
const WHITE = 248;
/** How far a pixel's brightness (0–255) may move and still count as left alone. */
const SAME_LIGHT = 9;
/** No pass tints a colour further than this: a bigger shift is what the edit was for. */
const MAX_TINT = 16;
/** With another light asked for, only how pink a colour got counts, and no pass adds more than this. */
const MAX_PINK = 10;
/** More than this share shifted that far, and the edit recoloured something large. */
const MAX_RECOLOURED = 0.05;
/** The outermost pixels: skin and backdrops run out of the frame there, a piece doesn't. */
const RIM = 8;
/** Less of the picture left alone than this, and it isn't the same picture. Low, as a new background can leave little but the person. */
const MIN_KEPT = 0.2;
/** How far apart in brightness, and in colour, two parts stop counting as the same colour. */
const LIKE_LIGHT = 120;
const LIKE_COLOUR = 21;
/** A colour has to fill this much of the picture for its shift to be trusted in full. */
const MIN_SHARE = 0.02;
/** Less than a level is nothing to save the picture again for. */
const MIN_TINT = 0.75;

// ── What the message asks for ───────────────────────────────────────────────

const LIGHT = String.raw`(?:colou?r|tone|tint|warm|cool|bright|dark|light|saturat|contrast|exposure|grad(?:e|ing)|hue|sepia|black and white|b&w|monochrome|vibrant|moody|golden hour|sunset|night|evening|background)\w*`;
const LIGHT_REQUEST = new RegExp(String.raw`\b${LIGHT}`, "i");
/** "Keep the lighting identical", "don't change the background": the words of a change, asking for none. */
const KEPT = new RegExp(
  String.raw`\b(?:keep|retain|preserve|maintain|leave|same|(?:don'?t|do not|without) \w+)\s+(?:(?:the|its|my|same|original|exact)\s+)*(?:\w+\s+)?${LIGHT}|\b${LIGHT}\s+(?:\w+\s+)?(?:identical|unchanged|the same|as it is)`,
  "gi"
);
const PINK = String.raw`\b(?:pink(?:er|ish)?|rose(?!\s+gold)|blush|magenta|red(?:dish|der)?|peach|coral)\b`;
const SCENE = String.raw`\b(?:light(?:ing)?|tone|tint|hue|glow|mood|filter|cast|shade|background|backdrop|wall|surface)\b`;
const PINK_REQUEST = new RegExp(`${PINK}.{0,20}${SCENE}|${SCENE}.{0,20}${PINK}`, "i");
const AGAINST_IT = /\b(?:remove|reduce|less|no|not|without|fix|correct|don'?t|avoid|too|rid|has|have|is|are|was|looks|became|getting|got|turned|skin)\b/i;

const withoutKept = (text) => text.replace(KEPT, " ");
const asksForLight = (text) => LIGHT_REQUEST.test(withoutKept(text));
/** Clause by clause: "soft pink background, do not change the ring" asks for pink, "the skin has a pink tone" complains of it. */
const asksForPink = (text) =>
  withoutKept(text)
    .split(/[.,;!?\n]|\bbut\b|\band (?=(?:do|don'?t|not?|fix|remove)\b)/i)
    .some((clause) => PINK_REQUEST.test(clause) && !AGAINST_IT.test(clause));

// ── Measuring ───────────────────────────────────────────────────────────────

const brightness = (data, i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
const isWhite = (data, i) => Math.min(data[i], data[i + 1], data[i + 2]) > WHITE;

const small = (buffer) =>
  sharp(buffer).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb").resize(SIZE, SIZE, { fit: "fill" }).raw().toBuffer();

/** The mean of the middle half: steady like a median, but finer than whole levels, which would add up edit by edit. */
function middle(values) {
  values.sort((a, b) => a - b);
  const from = values.length >> 2;
  const half = values.slice(from, Math.max(from + 1, values.length - from));
  return half.reduce((sum, value) => sum + value, 0) / half.length;
}

/** How much pinker a colour came out, given what it needs added to be as it was: red and blue up against green. */
const pinkness = ([red, green, blue]) => green - (red + blue) / 2;

/**
 * How much of a colour's shift to take back, given what it needs added to be
 * as it was: all of it where it came out redder and pinker against its green,
 * the model's doing, and nothing where it went any other way. With `onlyPink`
 * just the pink, at the same brightness: the rest is the light asked for.
 */
function tintIn(add, onlyPink) {
  const pinker = pinkness(add);
  if (onlyPink) return [-0.587, 0.413, -0.587].map((share) => share * Math.max(0, pinker));
  const redder = add[1] - add[0];
  return add.map((value) => value * Math.max(0, Math.min(1, redder, pinker)));
}

/** How much of the picture `ref` was left alone in `out`, and every colour there with how much of it that is and what to add to it. */
function compare(out, ref, onlyPink) {
  const colours = new Map();
  let seen = 0;
  let sameLight = 0;
  let recoloured = 0;
  for (let i = 0; i < out.length; i += 3) {
    if (isWhite(out, i) && isWhite(ref, i)) continue;
    seen++;
    if (isWhite(out, i) || Math.abs(brightness(out, i) - brightness(ref, i)) >= SAME_LIGHT) continue;
    sameLight++;
    const add = [0, 1, 2].map((channel) => ref[i + channel] - out[i + channel]);
    if (onlyPink ? Math.abs(pinkness(add)) > MAX_PINK : add.some((value) => Math.abs(value) > MAX_TINT)) {
      recoloured++;
      continue;
    }
    const x = (i / 3) % SIZE;
    const y = Math.floor(i / 3 / SIZE);
    const onRim = Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y) < RIM;
    const key = ((out[i] >> 4) << 8) | ((out[i + 1] >> 4) << 4) | (out[i + 2] >> 4);
    if (!colours.has(key)) colours.set(key, []);
    colours.get(key).push([out[i], out[i + 1], out[i + 2], ...add, Number(onRim)]);
  }

  const shifts = [...colours.values()].map((pixels) => {
    const [red, green, blue, ...add] = [0, 1, 2, 3, 4, 5].map((n) => middle(pixels.map((pixel) => pixel[n])));
    // Yellow gold made rose shifts its highlights no more than a tint would. So then only the scene is put back.
    const onRim = pixels.filter((pixel) => pixel[6]).length;
    const asDrawn = recoloured > sameLight * MAX_RECOLOURED && onRim < pixels.length * 0.05;
    return {
      light: brightness([red, green, blue], 0),
      red: red - green,
      blue: blue - green,
      share: pixels.length / seen,
      add: asDrawn ? [0, 0, 0] : tintIn(add, onlyPink),
    };
  });
  return { kept: sameLight / (seen || 1), shifts };
}

// ── Correcting ──────────────────────────────────────────────────────────────

/** What to add to one colour: what the parts like it need, as far as they fill enough of the picture to tell. */
function neededBy(red, green, blue, shifts) {
  const light = brightness([red, green, blue], 0);
  const sum = [0, 0, 0];
  let share = 0;
  for (const shift of shifts) {
    const apart =
      ((light - shift.light) / LIKE_LIGHT) ** 2 + ((red - green - shift.red) / LIKE_COLOUR) ** 2 + ((blue - green - shift.blue) / LIKE_COLOUR) ** 2;
    if (apart >= 1) continue;
    const weight = shift.share * (1 - apart) ** 2;
    share += weight;
    shift.add.forEach((value, channel) => (sum[channel] += weight * value));
  }
  return sum.map((value) => value / Math.max(share, MIN_SHARE));
}

/** `buffer` with its colours put back and its transparency kept, as a sharp image ready to save, or null when none needs it. */
async function putBack(buffer, shifts) {
  const { data, info } = await sharp(buffer).rotate().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  // Rounds, and stays within 0–255, by itself.
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  // Worked out once for each colour that comes up, to the nearest 4 levels.
  const known = new Float32Array(3 << 18).fill(NaN);
  let changed = false;
  for (let i = 0; i < pixels.length; i += info.channels) {
    if (isWhite(pixels, i)) continue;
    const key = 3 * (((pixels[i] >> 2) << 12) | ((pixels[i + 1] >> 2) << 6) | (pixels[i + 2] >> 2));
    if (Number.isNaN(known[key])) {
      const add = neededBy(pixels[i], pixels[i + 1], pixels[i + 2], shifts);
      known.set(add, key);
      changed ||= add.some((value) => Math.abs(value) >= MIN_TINT);
    }
    pixels[i] += known[key];
    pixels[i + 1] += known[key + 1];
    pixels[i + 2] += known[key + 2];
  }
  return changed ? sharp(data, { raw: info }) : null;
}

async function correct(output, references, instruction) {
  const asked = String(instruction || "");
  if (asksForPink(asked)) return output;
  try {
    const [buffer, ...edited] = [output, references].flat().map(({ base64 }) => Buffer.from(base64, "base64"));
    const [out, ...refs] = await Promise.all([buffer, ...edited].map(small));
    const [{ kept, shifts }] = refs.map((ref) => compare(out, ref, asksForLight(asked))).sort((a, b) => b.kept - a.kept);
    const image = kept < MIN_KEPT ? null : await putBack(buffer, shifts);
    if (!image) return output;
    // The next edit sends this file to a model again, and a request has a size limit: a JPEG stays as big as it came.
    const { chromaSubsampling } = await sharp(buffer).metadata();
    const corrected = await encodeOutput(image, output.mimeType, chromaSubsampling === "4:2:0" ? chromaSubsampling : undefined);
    return { ...output, mimeType: corrected.mimeType, base64: corrected.buffer.toString("base64") };
  } catch (err) {
    // An image the edit already produced is never lost to its colour fix.
    console.error("[color-match] could not match colour:", err.message);
  }
  return output;
}

/** One picture at a time: a 4K one takes some 200 MB while it is open, and several runs can finish at once. */
let queue = Promise.resolve();

/**
 * @param output      `{ mimeType, base64 }` the model returned
 * @param references  the picture that was edited, or several it may have been:
 *                    the one the output is most like counts
 * @param instruction what was asked. Another light is theirs to have, so then
 *                    only the pink comes out of it, and pink light stays pink
 * @returns the corrected output, or `output` itself when there is no pink to
 *          take out or no telling
 */
function matchColour(output, references, instruction) {
  queue = queue.then(() => correct(output, references, instruction));
  return queue;
}

module.exports = { matchColour };
