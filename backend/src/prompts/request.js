/**
 * What closes a prompt so that what the person asked for wins.
 *
 * Every tool's prompt ends in what to keep ("the same design and proportions",
 * "all structural details"), and a model weighs the end of a prompt most. So a
 * request about one of those very things came back unchanged: a jeweller asked
 * eight times for a hoop in ten tube widths, 1.3 to 5 mm, and the widest came
 * out 1.3 times the narrowest instead of 3.8, even with the right widths drawn
 * on the picture (Dec 2026).
 */

const REQUEST_FIRST =
  "THE REQUEST COMES FIRST: make every change it asks for in full, plain to see beside the first image. Where it is about a size, width, thickness, length, shape, position, number, stone or colour, change that even if a line above says to keep the design, the proportions or the details: those lines are for whatever the request leaves alone. Before you finish, go through the request point by point and check that each one is there.";

const MARKS =
  "MARKS: lines, arrows, circles, boxes or writing drawn on a picture are the person's instructions, not part of the piece. They show where the change goes: make it there and leave the rest as it is. A line drawn across or along a part also shows how big that part must be: make it exactly as wide or long as its line, from end to end, each marked part by its own line. Take every mark out of the result and restore what was underneath.";

const COLOUR = "(?:red|green|blue|yellow|orange|purple)";
/** A message about marks on a picture: "the green marked lines", "where I circled". Not a hallmark, or "add a red line". */
const MARKS_RE = new RegExp(
  String.raw`\b(?:marked|circled|highlighted|annotated|select(?:ed|ion) (?:areas?|parts?|portions?|regions?)|arrows? (?:shows?|points?|pointing)|(?:my|the|these|those) (?:${COLOUR} (?:marks?|lines?|circles?|arrows?|box(?:es)?|pen)|marks|arrows))\b`,
  "i"
);

const NUMBER = String.raw`\d+(?:\.\d+)?`;
const MM = String.raw`(?:mm|millimet(?:er|re)s?)\b`;
/** One length after another, the unit on each or only on the last: "1.3mm, 1.5mm", "2, 3 and 4 mm". A ring size isn't one. */
const LENGTHS_RE = new RegExp(String.raw`(?<![\d.]|\bsize )${NUMBER}\s*(?:${MM})?(?:\s*(?:,\s*and|,|;|/|&|and)\s*${NUMBER}\s*(?:${MM})?)*`, "gi");

/** The different lengths a text gives in millimetres, in the order it gives them. */
function lengthsIn(text) {
  const runs = text.match(LENGTHS_RE) ?? [];
  const inMm = runs.filter((run) => new RegExp(MM, "i").test(run)).flatMap((run) => run.match(new RegExp(NUMBER, "g")).map(Number));
  return [...new Set(inMm)].filter((length) => length > 0);
}

/** Millimetres mean nothing to an image model, but "3.8 times as big" does. For a text that gives two lengths or more. */
function sizesNote(text) {
  const lengths = lengthsIn(text);
  if (lengths.length < 2) return "";
  const smallest = Math.min(...lengths);
  const times = (length) => `${Number((length / smallest).toFixed(1))} times the smallest`;
  return (
    `SIZES: the request gives ${lengths.length}, in this order: ${lengths.map((length) => (length === smallest ? `${length} mm, the smallest` : `${length} mm, ${times(length)}`)).join("; ")}. ` +
    "A picture has no ruler, so what shows is how they compare. Draw whatever they measure in exactly these proportions to one another, with every step between them plain to see, and let them overrule the proportions in any picture. Only what they measure gets bigger or smaller: everything else about the piece keeps its size."
  );
}

/**
 * @param text     what the person typed
 * @param edit     a change to a picture that is already there, not a first run
 * @param pictures whether the run has pictures at all; marks are only on one
 * @param marked   the person drew on the picture in the app
 */
function requestNote(text, { edit = false, pictures = edit, marked = false } = {}) {
  const request = String(text || "");
  return [edit && REQUEST_FIRST, pictures && (marked || MARKS_RE.test(request)) && MARKS, sizesNote(request)]
    .filter(Boolean)
    .map((note) => `\n\n${note}`)
    .join("");
}

/** A picture shape the message asks for, "resize this 1:1", among those every model takes. Null when it names none. */
const askedShape = (text) => String(text || "").match(/(?<![\d:.])(?:1:1|4:5|4:3|3:2|2:3|16:9|9:16)(?![\d:])/)?.[0] ?? null;

module.exports = { requestNote, askedShape };
