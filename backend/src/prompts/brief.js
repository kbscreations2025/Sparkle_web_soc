const { normalizeTerm } = require("../jewelryLexicon");

/**
 * What closes a first run in Text to Sketch and Text to Image: the description
 * once more, as a list to check off, with its trade terms explained.
 *
 * It used to open the prompt and be buried by what came after. A sketch's brief
 * was followed by a thousand words on drawing style, some of them against it
 * ("no identical gemstones", "some gemstones fade"), and a "modern" run by a
 * trend. So "18K rose gold" came out plain grey in three sketches of four,
 * "wire wrapped" was missing, and a cocktail ring was a thin solitaire
 * (Oct 2026). A model weighs the end of a prompt most.
 */

/** Words that name a cut only beside a stone: "radiant diamond", not "a radiant sunburst". */
const CUT = String.raw`(?=[\s-](?:cut|shaped?|side stones?|cent(?:er|re) stone|(?:\w+ )?(?:diamond|sapphire|emerald|ruby|moissanite|morganite|aquamarine|tanzanite|onyx)s?)\b)`;

/**
 * What a trade term looks like, in the words of a picture. First the ones that
 * hold another: "micro pavé" is not also explained as "pavé". Covers what the
 * Jewellery Builder writes (frontend/lib/jewelryConfigurator.ts) wherever its
 * name alone doesn't say what to draw.
 */
const TERMS = [
  // Rings
  [/\bcocktail\b/, "a big, bold ring whose raised top is much wider than its band"],
  [/\bstatement\b/, "oversized and dramatic"],
  [/\bsignet\b/, "a solid band that widens into one flat, smooth face on top"],
  [/\beternity\b/, "matching stones side by side all the way round the band"],
  // Not in "a 5-stone pendant to match the attached 3-stone one": that is the piece they already have.
  [/(?<!\b(?:attached|reference|existing|uploaded) )\b(?:three|3)[\s-]stone\b(?! (?:pendants?|necklaces?|bracelets?|earrings?)\b)/, "three stones in a row across the top, the middle one largest"],
  [/\bsolitaire\b/, "one main stone on its own, with no halo"],
  [/\bsplit shank\b/, "the band divides into two strands as it nears the stone"],
  [/\bknife[\s-]edge\b/, "a band that comes to a ridge along its middle"],
  // Around the stone
  [/\bdouble halo\b/, "two rings of small diamonds, one outside the other, around the main stone"],
  [/\bhidden halo\b/, "a line of small diamonds under the main stone, round its base, seen from the side"],
  [/\bhalo\b/, "one ring of small diamonds close around the main stone"],
  // Settings
  [/\bdouble claw\b(?:\s+prongs?)?/, "two thin claws side by side at each corner of the stone"],
  [/\bshared prongs?\b/, "neighbouring stones held by the same prongs, so they nearly touch"],
  [/\bprong setting\b/, "thin metal claws hold the stone, its sides open"],
  [/\bhalf bezel\b/, "a metal rim on two opposite sides of the stone only, the other two open"],
  [/\bbezel\b/, "a smooth metal rim all the way round the stone, with no prongs"],
  [/\bcathedral (?:setting|shoulders?|shank|band|ring)\b/, "the band rises in an arch on both sides to hold the stone up"],
  [/\btension[\s-](?:set|setting|ring)\b/, "the open ends of the band press on the stone's sides, so it seems to float, with no prongs"],
  [/\bbasket\b(?![\s-]?weave)/, "prongs joined by a rail under the stone, like a small open basket"],
  [/\btulip setting\b/, "prongs that open upwards and outwards like the petals of a tulip"],
  [/\bmicro[\s-]?pave\b/, "very tiny diamonds set so close that almost no metal shows between them"],
  [/\bpave\b/, "the surface covered in small round diamonds set close together"],
  [/\bchannel[\s-]set\b/, "stones in a row between two smooth metal walls, with no prongs between them"],
  [/\bbar[\s-]set\b/, "a thin upright metal bar between each stone and the next"],
  [/\billusion[\s-]set\b/, "a bright faceted metal plate round the stone makes it look bigger"],
  [/\b(?:flush|gypsy)[\s-]set(?:ting)?\b/, "each stone sunk into the metal, its top level with the surface"],
  [/\binvisible[\s-]set\b/, "stones edge to edge like tiles, with no metal showing between them"],
  [/\blink[\s-]set\b/, "each stone set in its own link, the links joined in a line"],
  [/\bwire[\s-]wrapp?ed\b/, "round metal wire wound and coiled about the frame or the stone, every turn of it plain to see"],
  [/\bcluster\b/, "several stones packed together so they read as one larger one"],
  // Details
  [/\bbail diamonds\b/, "small diamonds on the loop the pendant hangs from"],
  [/\bstation diamonds\b/, "single diamonds spaced evenly along the chain, plain chain between them"],
  [/\bdangle accents\b/, "small parts that hang and move below the main one"],
  [/\bcharm accents\b/, "small charms hanging from it"],
  [/\bdiamond-cut\b/, "bright flat facets cut into the metal itself"],
  [/\benamel\b/, "smooth glossy colour set into the metal"],
  [/\bengraved\b/, "a pattern cut into the metal"],
  [/\bmilgrain\b/, "an edge of tiny metal beads"],
  [/\bfiligree\b/, "lace-like openwork of fine wire"],
  [/\bhammered\b/, "small round hammer marks all over the metal"],
  [/\bbrushed\b/, "fine parallel lines and a soft sheen, not a mirror polish"],
  // Stone shapes
  [/\belongated hexagon\b/, "a long six-sided stone"],
  [/\bemerald[\s-]cut\b/, "a rectangle with cut corners and long straight facets like steps: a shape, not a green stone"],
  [/\basscher\b/, "a square with cut corners and straight facets like steps"],
  [new RegExp(String.raw`\belongated radiant\b|\bradiant${CUT}`), "a rectangle with cut corners and many small bright facets"],
  [/\btrillion\b/, "a triangle with slightly curved sides"],
  [/\btapered baguettes?\b/, "a long narrow stone, wider at one end than the other"],
  [/\bbaguettes?\b/, "a long narrow rectangle with straight facets"],
  [/\bhalf[\s-]moon\b/, "a half circle"],
  [new RegExp(String.raw`\bkite${CUT}`), "four-sided, one end longer than the other"],
  [new RegExp(String.raw`\bshield${CUT}`), "straight across the top and pointed at the bottom"],
  [/\btrapezoid\b/, "four-sided, one of the two level sides shorter"],
  // Metals
  [/\btwo[\s-]tone\b/, "both metals plain to see, each on parts of its own"],
  [/\btri[\s-]colou?r\b/, "yellow, white and rose gold, all three plain to see"],
  [/\brose gold\b/, "a warm pink-copper metal"],
  [/\byellow gold\b/, "a warm yellow metal"],
  [/\b(?:white gold|platinum|sterling silver)\b/, "a cool silver-white metal"],
  [/\bblack rhodium\b/, "a dark, nearly black metal"],
  [/\boxidi[sz]ed\b/, "darkened, nearly black in the recesses"],
  // Chains, necklaces, bracelets
  [/\btennis\b/, "one unbroken line of matching stones, each in its own setting"],
  [/\bcuban link\b/, "thick, flat, closely interlocked oval links"],
  [/\brope chain\b/, "small links twisted into a spiral like a rope"],
  [/\bfigaro\b/, "a repeating pattern of a few short round links, then one long oval one"],
  [/\bbox chain\b/, "small square links in a smooth square line"],
  [/\bfranco\b/, "tight V-shaped links in a smooth four-sided chain"],
  [/\bpaperclip\b/, "long, thin, open links with rounded ends"],
  [/\blariat\b/, "a long open necklace with no clasp in front, one end hanging down through the other"],
  [/\bchoker\b/, "short, close round the base of the neck"],
  [/\bcollar necklace\b/, "a stiff, wide band of metal lying round the neck"],
  [/\blayered (?:necklaces?|chains?)\b/, "two or more chains of different lengths"],
  [/\bbolo\b/, "a chain closed by a sliding bead, its two ends hanging down"],
  [/\bcuff (?:bangle|bracelet)\b/, "a stiff band with an open gap"],
  [/\bhinged\b/, "opens on a hinge, with a clasp on the other side"],
  [/\bkada\b/, "a thick, solid, round Indian bangle"],
  [/\bid bracelet\b/, "a chain with one flat, smooth plate"],
  [/\bdog tag\b/, "a flat plate with rounded ends on a chain"],
  // Earrings
  [/\bhuggies?\b/, "a small thick hoop that hugs the earlobe"],
  [/\bchandelier\b/, "tiers of drops hanging one below another"],
  [/\bear cuffs?\b/, "a band that grips the edge of the ear"],
  [/\bear climbers?\b/, "a curved line that runs up the edge of the ear from the lobe"],
  [/\bjhumk[ai]s?\b/, "a bell-shaped Indian drop earring with small beads or pearls round its rim"],
  [/\bchandbalis?\b/, "crescent-moon shaped Indian earrings"],
  // Indian craft
  [/\bkundan\b/, "uncut stones with smooth, flat tops, set in pure gold foil"],
  [/\bpolki\b/, "flat, uncut natural diamonds with a soft glow"],
  [/\bmeenakari\b/, "bright coloured enamel patterns on gold"],
  [/\bnavratna\b/, "nine different coloured stones together"],
  [/\btemple jewell?ery\b/, "antique gold with raised figures of gods and goddesses"],
];

const COUNTS = { two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
const COUNT = `\\d+|${Object.keys(COUNTS).join("|")}`;
const PRONGS_RE = new RegExp(`\\b(${COUNT})[\\s-](?:prong|claw)s?\\b(?:\\s+setting)?`);
const ROWS_RE = /\b(\d+)(\+?) rows\b/;

/** What the terms in one part of a description look like. `explained` holds those an earlier part had. */
function meaningsIn(part, explained) {
  let text = normalizeTerm(part);
  const meanings = [];
  const take = (pattern, meaning) => {
    const found = pattern.exec(text);
    if (!found) return;
    text = text.replace(found[0], " ");
    const says = typeof meaning === "function" ? meaning(found) : meaning;
    if (!explained.has(says)) meanings.push(says);
    explained.add(says);
  };
  take(PRONGS_RE, ([, count]) => `exactly ${COUNTS[count] ?? count} claws hold the main stone, every one of them visible`);
  take(ROWS_RE, ([, count, more]) => `${more ? "at least" : "exactly"} ${count} rows side by side`);
  for (const [pattern, meaning] of TERMS) take(pattern, meaning);
  return meanings;
}

const says = (part) => /[a-z0-9]/i.test(part);

/**
 * A description's parts. Several sentences or lines are taken one by one, since
 * a comma inside one only lists ("arrangements, sizes, proportions"). A single
 * one, as the builder writes it, is divided at its commas. "1.8mm" stays whole.
 */
function partsOf(description) {
  const sentences = description.split(/\s*(?:[;\n]|\.(?=\s|$))\s*/).map((part) => part.replace(/^[-•*]\s+/, "")).filter(says);
  return sentences.length > 1 ? sentences : description.split(/\s*(?:[,;\n]|\.(?=\s|$))\s*(?:and\s+)?/).filter(says);
}

/** Asks for more than one design. */
const SEVERAL_RE = /\b(?:variations?|variants?|versions|options|alternatives|designs)\b/i;

/** Longer than this and the list would say little the description doesn't: then only its terms are explained. */
const MAX_PARTS = 24;

/** A drawing with no colour wanted. */
const NO_COLOUR_RE = /\b(?:black (?:and|&) white|b&w|monochrome|gr[ae]y ?scale|no colou?rs?|without colou?rs?|uncolou?red)\b/i;

/**
 * @param description what the person typed or picked, "" when a photo is all there is
 * @param drawn       a sketch rather than a photograph
 * @param coloured    a medium that paints in colour anyway
 */
function briefNote(description, { drawn = false, coloured = false } = {}) {
  const brief = String(description || "").trim();
  if (!brief) return "";
  const explained = new Set();
  const parts = partsOf(brief).map((part) => [part, meaningsIn(part, explained)]);
  const whole = parts.length <= MAX_PARTS;
  const listed = whole ? parts : parts.filter(([, meanings]) => meanings.length);
  const list = listed.map(([part, meanings], index) => `${index + 1}. ${part}${meanings.length ? ` (${meanings.join("; ")})` : ""}`);

  return [
    `\n\nTHE DESCRIPTION DECIDES THE DESIGN, over everything above about style, trend or layout. ${whole ? "It asks for:" : `Follow it sentence by sentence.${list.length ? " Its terms mean:" : ""}`}`,
    ...list,
    "Everything it asks for must be plain to see in the picture. Leave nothing out, swap nothing and make nothing simpler than it says; choose only what it leaves open. Numbers are exact: count them.",
    SEVERAL_RE.test(brief) &&
      "Where it asks for several designs or versions, each is a separate, complete piece of its own: never mix what belongs to two of them in one piece.",
    drawn &&
      "Loose lines, soft edges, unfinished corners and small irregularities belong to the hand that draws, never to the design: stones and motifs that match in the description match in the drawing, and every part of it is drawn clearly in the main drawing.",
    drawn &&
      !coloured &&
      !NO_COLOUR_RE.test(brief) &&
      "A metal or a stone whose colour is named shows it, as a light tint laid by hand over the drawing on that part only; white metals stay as they are drawn.",
    "Before you finish, go through it once more, part by part, and check that each one is there.",
  ]
    .filter(Boolean)
    .join("\n");
}

module.exports = { briefNote };
