import type { SkillRow } from "./chatSkills";

/**
 * What people can type, offered over the message and description boxes in the
 * same list as the chat's skills (components/studio/SuggestingTextarea.tsx).
 *
 * `text` goes into the box as it stands, and `hint` says in everyday words
 * what it gives. The server knows these by their words (backend
 * prompts/intent.js), so its ideas.test.js runs every one of them through it.
 *
 * `also` is other ways to ask for the same thing. They share its line, and
 * typing any of them finds it.
 */
export type Idea = { text: string; hint: string; also?: readonly string[] };

export type IdeaGroup = { name: string; hint: string; ideas: readonly Idea[] };

/** What one box offers: groups to open and, for a piece described from nothing, what to suggest next. */
export type Ideas = { groups: readonly IdeaGroup[]; next?: IdeaGroup };

/** One side of the piece. These also work as the end of a description: "a gold ring, top view". */
const SIDES: readonly Idea[] = [
  { text: "top view", hint: "See it from above", also: ["top side view", "top down view", "bird's eye view"] },
  { text: "bottom view", hint: "See it from underneath", also: ["bottom side view", "underside view"] },
  { text: "front view", hint: "See it straight on", also: ["front side view"] },
  { text: "back view", hint: "See it from behind", also: ["back side view", "rear view"] },
  { text: "side view", hint: "See it from the side", also: ["profile view"] },
  { text: "left side view", hint: "See its left side" },
  { text: "right side view", hint: "See its right side" },
  { text: "perspective view", hint: "See it at an angle", also: ["isometric view", "three quarter view", "45 degree view"] },
];
/** Said of a picture that is there already, so only in a chat. */
const ALSO_IN_CHAT: Record<string, readonly string[]> = {
  "top view": ["view from above"],
  "bottom view": ["view from below"],
  "front view": ["view from front"],
  "back view": ["view from behind", "show me the back"],
  "side view": ["view from side"],
  "perspective view": ["3/4 view"],
};
const SIDES_IN_CHAT: readonly Idea[] = SIDES.map((side) => ({ ...side, also: [...(side.also ?? []), ...(ALSO_IN_CHAT[side.text] ?? [])] }));

const VIEWS: IdeaGroup = {
  name: "Views",
  hint: "See it from another side",
  ideas: [
    ...SIDES_IN_CHAT,
    {
      text: "all views",
      hint: "Four sides in one picture",
      also: ["all sides", "all angles", "4 views", "360 view", "more views", "different views"],
    },
    { text: "front and side view", hint: "Two sides in one picture" },
    { text: "top and bottom view", hint: "Two sides in one picture" },
    { text: "front, side, top view", hint: "Three sides in one picture" },
    { text: "top view in rose gold", hint: "From above, in pink gold" },
    { text: "top view with white background", hint: "From above, on plain white" },
    { text: "side view with thin lines", hint: "For sketches, finely drawn" },
  ],
};
/** For a scene, which stays as it is while the camera moves: several sides can't share one. */
const CAMERA_VIEWS: IdeaGroup = { ...VIEWS, ideas: SIDES_IN_CHAT };
const VIEWS_IN_WORDS: IdeaGroup = { ...VIEWS, ideas: SIDES };

const METAL: IdeaGroup = {
  name: "Metal",
  hint: "Change the gold or silver",
  ideas: [
    { text: "in yellow gold", hint: "Classic warm gold" },
    { text: "in rose gold", hint: "Soft pink gold" },
    { text: "in white gold", hint: "Bright, silvery gold" },
    { text: "in platinum", hint: "Cool white metal" },
    { text: "in silver", hint: "Bright silver" },
    { text: "in black rhodium", hint: "Dark, almost black metal" },
  ],
};

const STONES: IdeaGroup = {
  name: "Stones",
  hint: "Change the stones",
  ideas: [
    { text: "replace the diamonds with rubies", hint: "Red stones instead of diamonds" },
    { text: "oval cut centre stone", hint: "A long, rounded main stone" },
    { text: "make the centre stone 2 carat", hint: "Sets the size of the main stone" },
  ],
};

const FINISH: IdeaGroup = {
  name: "Finish",
  hint: "Shiny, matte or textured",
  ideas: [
    { text: "matte finish", hint: "Soft, not shiny" },
    { text: "brushed finish", hint: "Fine lines and a soft shine" },
    { text: "hammered finish", hint: "Tiny dents, a handmade look" },
    { text: "high polish", hint: "Shiny like a mirror" },
    { text: "engraving on the band", hint: "A pattern cut into the metal" },
  ],
};

const NEW_DESIGNS: IdeaGroup = {
  name: "New designs",
  hint: "3 new pictures like this one",
  ideas: [
    { text: "show me 3 more designs", hint: "3 new pictures like this one" },
    { text: "more options", hint: "Also 3 new pictures" },
    { text: "variations", hint: "Also 3 new pictures" },
  ],
};

const ANOTHER_TYPE: IdeaGroup = {
  name: "Another type",
  hint: "A pendant, earrings or a bangle",
  ideas: [
    { text: "make it a pendant", hint: "Same design, worn on a chain" },
    { text: "turn it into earrings", hint: "Same design, as a pair" },
    { text: "convert to bangle", hint: "Same design, worn on the wrist" },
  ],
};

const BACKGROUND: IdeaGroup = {
  name: "Background",
  hint: "Change what is behind it, or the light",
  ideas: [
    { text: "white background", hint: "Plain and clean behind it" },
    { text: "black velvet background", hint: "Dark, soft cloth behind it" },
    { text: "brighter lighting", hint: "More light on it" },
  ],
};

const CLOSER: IdeaGroup = {
  name: "Closer or turned",
  hint: "Zoom in, or turn it",
  ideas: [
    { text: "close up", hint: "See the small details" },
    { text: "zoom in", hint: "Move closer to it" },
    { text: "rotate it", hint: "Turn it a little" },
    { text: "different angle", hint: "See it from another angle" },
  ],
};

const quickChanges = (ideas: readonly Idea[]): IdeaGroup => ({ name: "Quick changes", hint: "Small changes people often ask for", ideas });

/** Tools whose picture is a design, free to become another one. In the rest it is a real piece (backend prompts/intent.js TOOL_PROFILES). */
const DESIGN_TOOLS = ["text_to_image", "sketch_to_image", "chat_to_edit", "text_to_sketch", "image_to_sketch"];
const SCENE_TOOLS = ["life_style", "marketing_kit"];

/** What can be asked of the picture in a tool's chat. `quick` is the page's own small changes. */
export function chatIdeas(tool: string, quick: readonly string[] = []): Ideas {
  return {
    groups: [
      ...(quick.length ? [quickChanges(quick.map((text) => ({ text: text[0].toLowerCase() + text.slice(1), hint: "" })))] : []),
      SCENE_TOOLS.includes(tool) ? CAMERA_VIEWS : VIEWS,
      METAL,
      STONES,
      FINISH,
      ...(DESIGN_TOOLS.includes(tool) ? [NEW_DESIGNS, ANOTHER_TYPE] : []),
      BACKGROUND,
      CLOSER,
    ],
  };
}

/** For the notes beside a sketch. */
export const SKETCH_NOTE_IDEAS: Ideas = { groups: [VIEWS_IN_WORDS, METAL, STONES, FINISH] };

/** For the notes beside a CAD drawing, whose views are picked rather than typed. */
export const CAD_NOTE_IDEAS: Ideas = { groups: [METAL, STONES, FINISH] };

const PHOTO_IDEAS: Ideas = {
  groups: [
    quickChanges([
      { text: "same design in rose gold", hint: "Only the metal changes" },
      { text: "same design with an oval centre stone", hint: "Only the main stone changes" },
      { text: "add a halo", hint: "Small diamonds around the main stone" },
    ]),
    VIEWS_IN_WORDS,
    METAL,
    STONES,
    FINISH,
    ANOTHER_TYPE,
  ],
};

const START: IdeaGroup = {
  name: "Suggestions, or write your own",
  hint: "",
  ideas: [
    { text: "a gold ring with an oval diamond", hint: "A simple ring to start from" },
    { text: "a floral pendant with rubies", hint: "Flowers and red stones" },
    { text: "pearl drop earrings", hint: "Soft and classic" },
  ],
};

/** What a description is offered, in turn, until it says something about each. Only suggestions, and worded so: nobody has to pick one. */
const STEPS: readonly (IdeaGroup & { answered: RegExp })[] = [
  { name: "Suggestions for the metal", hint: "", answered: /gold|platinum|silver|rhodium|steel/i, ideas: METAL.ideas },
  {
    name: "Suggestions for the stones",
    hint: "",
    answered: /diamond|rub(?:y|ies)|emerald|sapphire|pearl|stone|halo|solitaire|moissanite|polki|kundan/i,
    ideas: [
      { text: "with an oval diamond", hint: "One long, rounded diamond" },
      { text: "with a halo", hint: "Small diamonds around the main stone" },
      { text: "with rubies", hint: "Red stones" },
      { text: "with emeralds", hint: "Green stones" },
      { text: "with sapphires", hint: "Blue stones" },
      { text: "with pearls", hint: "Soft white pearls" },
    ],
  },
  {
    name: "Suggestions for a special touch",
    hint: "",
    answered: /finish|polish|matte|brushed|hammered|textured|engrav|twist|floral|filigree|milgrain/i,
    ideas: [...FINISH.ideas, { text: "twisted band", hint: "Looks like a rope" }, { text: "floral motif", hint: "Flowers and leaves" }],
  },
  { name: "Suggestions for the view", hint: "", answered: /\bviews?\b|perspective/i, ideas: VIEWS_IN_WORDS.ideas },
];

/**
 * What a design's description can say next. `said` is all of it so far, the
 * Jewellery Builder's picks included, so nothing is offered twice. With a photo
 * the piece is there already, and the ideas are changes to it.
 */
export function descriptionIdeas(said: string, hasPhoto: boolean): Ideas {
  if (hasPhoto) return PHOTO_IDEAS;
  return { groups: [START, ...STEPS], next: said.trim() ? STEPS.find(({ answered }) => !answered.test(said)) : START };
}

/** One line of the list. `opens` is the group it opens, or null for the way back to all of them. */
export type IdeaRow = SkillRow & { opens?: string | null; also?: readonly string[] };

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The ideas that finish the words being typed, "make the band thinner, top v", and what comes before those words. */
function finishing(value: string, groups: readonly IdeaGroup[]): { before: string; ideas: Idea[] } | null {
  const typed = value.toLowerCase();
  // The longest run of words that fits is the one meant.
  const starts = [0, ...[...typed.matchAll(/[\s,.;]+/g)].map((gap) => gap.index + gap[0].length)];
  for (const start of starts) {
    const words = typed.slice(start);
    // Two letters fit too much of an ordinary message ("make the ba…"), except where one begins.
    if (words.trim().length < (start === 0 ? 2 : 3)) continue;
    const fits = (text: string) =>
      text.length > words.length &&
      (text.startsWith(words) || (start === 0 && text.split(" ").some((word) => word.length > words.length && word.startsWith(words))));
    // Whichever way of saying it is being typed becomes the line, "bird's eye view", with the rest beside it.
    const ideas = groups
      .flatMap((group) => group.ideas)
      .flatMap((idea) => {
        const ways = [idea.text, ...(idea.also ?? [])];
        const text = ways.find(fits);
        return text ? [{ ...idea, text, also: ways.filter((way) => way !== text) }] : [];
      });
    if (ideas.length) return { before: value.slice(0, start), ideas };
  }
  return null;
}

/**
 * The lines that fit the text so far: what finishes the words being typed,
 * else what a description can say next, else the groups or the one `open`ed. Picking a line
 * adds to the text and never sends it.
 */
export function ideaRows(value: string, ideas: Ideas | undefined, open: string | null): { title?: string; rows: IdeaRow[]; finishes?: boolean } {
  if (!ideas) return { rows: [] };
  const line = ({ text, hint, also }: Idea, before: string): IdeaRow => {
    const label = before.trim() ? text : sentence(text);
    return { label, hint, also, text: `${before}${label} `, more: false };
  };

  const said = value.trim().replace(/[,.]$/, "");
  const found = said ? finishing(value, ideas.groups) : null;
  if (found) return { rows: found.ideas.map((idea) => line(idea, found.before)), finishes: true };
  if (ideas.next) {
    const { name, ideas: answers } = ideas.next;
    return { title: name, rows: answers.map((idea) => line(idea, said && said + (/^(?:in|with) /.test(idea.text) ? " " : ", "))) };
  }
  if (said) return { rows: [] };

  const group = ideas.groups.find(({ name }) => name === open);
  if (!group) return { rows: ideas.groups.map(({ name, hint }) => ({ label: name, hint, text: "", more: true, opens: name })) };
  return { rows: [{ label: group.name, hint: "Back to all ideas", text: "", more: false, opens: null }, ...group.ideas.map((idea) => line(idea, ""))] };
}
