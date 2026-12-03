const { STUDIO_CLEANING_PROMPT } = require("./studioCleaning");

/**
 * The instruction sheet behind the "Shank Retouch" mode.
 *
 * This mode exists to clean the ring's shank (band): black lines and spots,
 * dark streaks, scratches, dust specks, smudges and stray coloured reflections
 * on the metal. So that job leads the prompt and is checked again at its end,
 * the two places a model weighs an instruction most. Between them sits the
 * studio retouch in full (white background, soft contact shadow, polished
 * metal in fixed tones, brilliant natural diamonds, no painted-on sparkle), so
 * the result also matches the other studio results.
 *
 * With the band brief only appended after the studio prompt, results came back
 * with a polished ring but a band that still had a dark seam line, specks along
 * its edge and a tinted smudge on the inside: the model treated the band as an
 * afterthought.
 *
 * Safe to edit directly: nothing here is interpolated, and it reaches the
 * model exactly as written. The studio part is shared: change it in
 * studioCleaning.js.
 */
const SHANK_FIRST = `
THIS MODE'S MAIN JOB: CLEAN THE RING'S SHANK (THE BAND) PERFECTLY
This is a ring, and the most important part of this retouch is its shank. Before anything else, zoom in on the whole visible band, inside and out, and find every defect on it. The band must come out spotless; a clean ring with a dirty band is a failed result.

Remove every one of these from the shank:
- black lines, dark streaks and dark seams, including thin dark lines running along the inner circumference or along the edges;
- black spots, dark patches, muddy or dirty-looking reflections and blotchy, uneven discoloration;
- scratches, scuffs, nicks, dents and pits;
- dust, specks, lint, grainy or speckled clusters, fingerprints, smudges and water marks;
- coloured stains or tinted patches on the metal, including pink, blue, green or brown colour reflected onto the band from a stone, a stand or the surroundings: the band shows only its own metal colour;
- reflections of the camera, phone, photographer, stand or studio equipment.

Check all of it: the inner surface and inner circumference, the bottom of the band, the inner and outer edges, the outer surface, the shoulders where the band meets the setting, and the underside of the setting where it joins the band.

How each fixed area must look:
- Replace the defect with clean, polished metal: a smooth, continuous gradient of the band's own metal tone that follows the curve of the band, with soft natural studio highlights, blended into the surrounding metal so no retouching boundary, patch or smear shows.
- The inner shank is bright, smooth and evenly polished, with a soft white-to-metallic studio reflection following the curve of the inner circumference, like a ring lit in a professional jewellery lightbox. It is a reflection on real metal, not white paint: never turn the inner band pure white or flat grey.
- Keep the band's realistic depth: the natural shading that shows its roundness stays, as soft gradients. Only defects go, never the form.
- Tell defects from design: a line that is part of the ring (an engraved groove, a channel, milgrain, the crisp edge between two surfaces, a two-tone boundary, a hallmark) stays exactly as it is and stays crisp. A streak, smear, spot or stain that is dirt, damage or a bad reflection goes.
- The shank's geometry stays exactly as photographed: its shape, thickness, width, cross-section, curvature, inner circumference and where it meets the setting. Never thin, widen, straighten, reshape or redraw it.

Then retouch the rest of the photograph to the studio standard below.
`;

const SHANK_CHECK = `

FINAL CHECK — THE SHANK, ZOOMED IN
Before you finish, look at the band again at full zoom, inside and out. All of these must be true; if any is not, fix it:
- no black line, dark streak, dark seam, black spot or dark patch anywhere on the band;
- no scratch, scuff, dust speck, grainy cluster, fingerprint or smudge;
- no coloured stain or tinted reflection on the metal: the band is its own metal colour all the way round;
- the inner circumference bright, smooth and naturally reflective, never flat white;
- every design line, groove and edge still crisp, and the band's shape and thickness unchanged;
- the rest of the ring identical to the input, on the pure white background with one soft contact shadow.
`;

const SHANK_CLEANING_PROMPT = `${SHANK_FIRST}\n${STUDIO_CLEANING_PROMPT.trim()}${SHANK_CHECK}`;

module.exports = { SHANK_CLEANING_PROMPT };
