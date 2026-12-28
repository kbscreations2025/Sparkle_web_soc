/**
 * Corel / CAD to Render's counting: what is on the drawing, read before it is
 * rendered, and each photo checked against it afterwards.
 *
 * Told only to "copy the design exactly", the image model turned a halo of 16
 * into 13 and moved the prongs to the corners (Dec 2026). A number it is given
 * it can follow, but only a right number helps: Sketch to Image's old count
 * sheet read stones off the whole page, miscounted, and the render followed
 * the mistake. So the drawings are found first and counted on enlarged
 * cut-outs, and the jeweller sees the list and can correct it before the run.
 */
const sharp = require("sharp");

/** Sees small stones well enough to count them; also reads for the Studio 360°. */
const READER_MODEL = "google/gemini-4-argon";
/** What a drawing is enlarged to, so a small stone is more than a few pixels. */
const SHEET_SIDE = 2048;
const CROP_SIDE = 1280;

/** `callText({ prompt, images, responseSchema })` for one tenant, answering in parsed JSON. */
function readerFor(tenant) {
  // Required here: aiRouting pulls in every provider, which the tests don't need.
  const { routeTextCall } = require("../aiRouting");
  return async ({ prompt, images, responseSchema }) => {
    const { output } = await routeTextCall({
      tenant,
      provider: "openrouter",
      modelId: READER_MODEL,
      prompt,
      images,
      responseSchema,
      thinkingBudget: 4096,
      maxOutputTokens: 8192,
      temperature: 0,
    });
    return JSON.parse(output.text);
  };
}

const toImage = async (pipeline) => ({ mimeType: "image/png", base64: (await pipeline.png().toBuffer()).toString("base64") });

/** A small sheet enlarged for the models. A large one is left as it is. */
async function enlargeSheet(sheet) {
  const input = Buffer.from(sheet.base64, "base64");
  const { width, height } = await sharp(input).metadata();
  if (Math.max(width, height) >= SHEET_SIDE) return sheet;
  return toImage(sharp(input).flatten({ background: "#fff" }).resize(SHEET_SIDE, SHEET_SIDE, { fit: "inside", kernel: "lanczos3" }));
}

const VIEWS_SCHEMA = {
  type: "object",
  properties: {
    drawings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          side: { type: "string", enum: ["face", "underneath", "front", "side", "angled", "other"] },
          box_2d: { type: "array", items: { type: "integer" } },
        },
        required: ["side", "box_2d"],
      },
    },
  },
  required: ["drawings"],
};

const FIND_PROMPT = `This is a jeweller's CAD sheet: one piece of jewellery drawn from several sides, with measurements. Find each separate drawing of the piece.
For each, give its box as box_2d = [ymin, xmin, ymax, xmax], scaled 0-1000, tight around the piece itself without its measurements, and which side it shows:
- face: looking straight at the stones, so their full outline shows (a ring from above).
- underneath: the back of the setting.
- front: a ring as a full circle, seen through the finger.
- side: the narrow profile.
- angled: a perspective view.`;

/** The drawings that show the stones, cut out of the sheet and enlarged; the face-on one first. */
async function cutOuts(sheet, call) {
  const { drawings } = await call({ prompt: FIND_PROMPT, images: [sheet], responseSchema: VIEWS_SCHEMA });
  const input = Buffer.from(sheet.base64, "base64");
  const { width, height } = await sharp(input).metadata();
  const order = ["face", "side", "angled", "front"];
  const useful = drawings
    .filter(({ side, box_2d: box }) => order.includes(side) && box?.length === 4 && box[2] > box[0] && box[3] > box[1])
    .sort((a, b) => order.indexOf(a.side) - order.indexOf(b.side))
    .slice(0, 5);
  return Promise.all(
    useful.map(async ({ side, box_2d: [top, left, bottom, right] }) => {
      const pad = 12;
      const x = Math.max(0, Math.round(((left - pad) / 1000) * width));
      const y = Math.max(0, Math.round(((top - pad) / 1000) * height));
      const region = {
        left: x,
        top: y,
        width: Math.max(1, Math.min(width, Math.round(((right + pad) / 1000) * width)) - x),
        height: Math.max(1, Math.min(height, Math.round(((bottom + pad) / 1000) * height)) - y),
      };
      const image = await toImage(
        sharp(input).extract(region).flatten({ background: "#fff" }).resize(CROP_SIDE, CROP_SIDE, { fit: "inside", kernel: "lanczos3" })
      );
      return { side, image };
    })
  );
}

const DETAILS_SCHEMA = {
  type: "object",
  properties: {
    groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          place: { type: "string" },
          shape: { type: "string" },
          image: { type: "integer" },
          stones: {
            type: "array",
            items: { type: "object", properties: { point_2d: { type: "array", items: { type: "integer" } } }, required: ["point_2d"] },
          },
        },
        required: ["place", "shape", "image", "stones"],
      },
    },
    details: { type: "array", items: { type: "string" } },
  },
  required: ["groups", "details"],
};

const readPrompt = (sides) => `These are enlarged drawings of ONE piece of jewellery, cut from its CAD sheet: ${sides.map((side, i) => `image ${i + 1} is the ${side} view`).join(", ")}. The last image is the whole sheet with its notes.
Read what a photo of the finished piece must match exactly.

"groups": every group of stones, the centre stone or main stones first. For each:
- place: where it is, in a few plain words ("Centre stone", "Halo", "Left shoulder"). Two sides are two groups. Stones of different shapes are different groups.
- shape: round, baguette, emerald-cut, pear and so on.
- image: the number of the image where this group shows largest and most completely.
- stones: mark EVERY stone of the group in that image, one entry each, point_2d = [y, x] of its middle, scaled 0-1000. Round a halo go clockwise from 12 o'clock; along a row go from one end to the other, one by one, without skipping any: each separate stone between two dividing lines is one, the first and last included. Mark a stone partly hidden by a prong too. A side the drawings show only once, from the other side, has the same stones as its twin.

"details": one short line each, only what is there:
- the prongs of each main stone: number and where they sit when seen face-on: "Centre prongs: 4, at 12, 3, 6 and 9 o'clock" when they are at the top, right, bottom and left, "Centre prongs: 4, at the corners" when they are diagonal, and clock positions for any other number;
- features the notes name or the drawings show plainly, such as milgrain and where it is, a split shank, or a V under the stone.
No stones, counts of stones, measurements, colours, metals or opinions here. Leave out anything you cannot see clearly.`;

const STONES_SCHEMA = {
  type: "object",
  properties: {
    stones: {
      type: "array",
      items: { type: "object", properties: { box_2d: { type: "array", items: { type: "integer" } } }, required: ["box_2d"] },
    },
  },
  required: ["stones"],
};

const closeUpPrompt = ({ place, shape }) => `This close-up from a jeweller's CAD drawing shows this group of stones: ${place}, ${shape}. Mark every stone of the group, in order, one entry each: box_2d = [ymin, xmin, ymax, xmax], scaled 0-1000, tight around that single stone. Along a row go from one end to the other; round a halo go clockwise. Neighbouring stones are separated by a thin line or a gap: a pale strip between two such lines is one whole stone. Stones at the ends, and stones partly hidden by a prong, count too. Do not mark metal, beads, prongs or stones of another group.`;

/** Groups this small are never miscounted, so they are not looked at twice. */
const SURE_UP_TO = 4;

/** A group cut out tight and enlarged, with room for stones missed at its ends. */
async function closeUp({ image, stones }) {
  const input = Buffer.from(image.base64, "base64");
  const { width, height } = await sharp(input).metadata();
  const ys = stones.map(({ point_2d: [y] }) => (y / 1000) * height);
  const xs = stones.map(({ point_2d: [, x] }) => (x / 1000) * width);
  const [top, bottom, left, right] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
  const pad = 0.2 * Math.max(bottom - top, right - left, 40);
  const region = { left: Math.max(0, Math.floor(left - pad)), top: Math.max(0, Math.floor(top - pad)) };
  region.width = Math.max(1, Math.min(width, Math.ceil(right + pad)) - region.left);
  region.height = Math.max(1, Math.min(height, Math.ceil(bottom + pad)) - region.top);
  return toImage(sharp(input).extract(region).resize(1600, 1600, { fit: "inside", kernel: "lanczos3" }));
}

/** The count most readings agree on; the middle one when none do. `sure` only when all of them agree. */
function settleCount(counts) {
  const sorted = [...counts].sort((x, y) => x - y);
  const times = (n) => counts.filter((count) => count === n).length;
  const most = Math.max(...counts.map(times));
  return { count: most > 1 ? sorted.find((n) => times(n) === most) : sorted[Math.floor(sorted.length / 2)], sure: most === counts.length };
}

/**
 * One group counted: by the stones marked, never by a number the model gives,
 * and any larger group twice more from a close-up. A row of 12 baguettes read
 * as 10 or 11 off the enlarged drawing, and as 12 every time off the close-up.
 */
async function countGroup(group, call) {
  const first = group.stones.length;
  if (first <= SURE_UP_TO) return { ...group, count: first, sure: true };
  try {
    const image = await closeUp(group);
    const again = () => call({ prompt: closeUpPrompt(group), images: [image], responseSchema: STONES_SCHEMA });
    const looks = await Promise.all([again(), again()]);
    return { ...group, ...settleCount([first, ...looks.map(({ stones }) => stones.length)]) };
  } catch (err) {
    console.warn("[cadDetails] close-up failed, keeping the first count:", err.message);
    return { ...group, count: first, sure: false };
  }
}

const groupLine = ({ place, shape, count }) =>
  `${place.trim()}: ${count} ${shape.trim().replace(/\s+stones?$/i, "")}${count > 1 ? " stones" : " stone"}`;

/**
 * What a render of these sheets has to match, one line each, and which of the
 * lines the readings disagreed on.
 */
async function readDetails({ sheets, call }) {
  const large = await Promise.all(sheets.map(enlargeSheet));
  const cuts = (await Promise.all(large.map((sheet) => cutOuts(sheet, call)))).flat().slice(0, 8);
  const images = [...cuts.map((cut) => cut.image), ...large];
  const { groups, details } = await call({
    prompt: readPrompt(cuts.map((cut) => cut.side)),
    images,
    responseSchema: DETAILS_SCHEMA,
  });
  const marked = groups
    .map(({ place, shape, image, stones }) => ({
      place,
      shape,
      image: images[image - 1] ?? images[0],
      stones: (stones ?? []).filter(({ point_2d: point }) => point?.length === 2),
    }))
    .filter(({ place, shape, stones }) => place && shape && stones.length);
  const counted = await Promise.all(marked.map((group) => countGroup(group, call)));
  return {
    details: [...counted.map(groupLine), ...details.map((line) => line.trim()).filter(Boolean)],
    unsure: counted.filter(({ sure }) => !sure).map(groupLine),
  };
}

const CHECK_SCHEMA = {
  type: "object",
  properties: { working: { type: "string" }, wrong: { type: "array", items: { type: "string" } } },
  required: ["working", "wrong"],
};

const checkPrompt = ({ details, camera, notes }) => `This is a photo of a finished piece of jewellery. It must match this list, taken from its CAD drawing:
${details}
${camera ? `
The photo was asked to show only this: ${camera}
A line about a piece or a part this view leaves out is not wrong. For a pair, the counts are for one of the two.
` : ""}${notes ? `
The jeweller also asked for this, and it wins over the list: ${notes}
` : ""}
In "working", go through the list line by line. Count what the photo shows, stone by stone: round a halo, clockwise from 12 o'clock, giving each stone its clock position. Say where each prong sits.
Judge only the number, shape and place of stones, the number and place of prongs, and whether a named feature such as milgrain is there. Do not judge style words about the band or shoulders.
In "wrong", list only the lines the photo plainly breaks, each as what it shows and what it should show ("Halo has 13 stones, should have 16"). A line about a part this camera angle hides, or shows only partly, is not wrong: a clock position can only be judged when the stone faces the camera. Empty when nothing is wrong.`;

/** What a photo gets wrong about the list; empty when it matches. */
async function checkPhoto({ photo, details, camera, notes, call }) {
  const { wrong, working } = await call({ prompt: checkPrompt({ details, camera, notes }), images: [photo], responseSchema: CHECK_SCHEMA });
  return { wrong: wrong.map((line) => line.trim()).filter(Boolean), working };
}

module.exports = { readerFor, enlargeSheet, cutOuts, readDetails, checkPhoto, settleCount };
