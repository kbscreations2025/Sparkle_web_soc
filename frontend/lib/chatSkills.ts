import { chatEdit, cleanImage, imageToSketch, productBackground, sketchToImage, type ChatLook } from "./api";
import { SKETCH_STYLES } from "./jewelryConfigurator";

/**
 * The tools a person can run without leaving Chat to Edit, by typing "/".
 *
 * Each runs on the picture in view through its own route, on the model and
 * quality picked under the message box and otherwise with the settings its own
 * page starts on. A choice joins the name, "/render-cad"; what is typed after
 * that goes along in the person's own words, "/render-cad in rose gold". The
 * run joins the chat as a turn (backend routes/queueGeneration.js readChatTurn).
 */
export type ChatSkill = {
  name: string;
  hint: string;
  /** Its tool's own grant: without it the skill isn't offered. */
  permission: string;
  /** The choices that can join its name, "/sketch-ink", listed once it is picked. */
  options?: readonly { name: string; hint: string }[];
  /** Its choice can also be the person's own words: "/view-inside". */
  anyChoice?: true;
  /** Attached pictures it can use besides the photo in view. Any more are refused rather than dropped. */
  maxAttached?: number;
  /** What to say when it is sent with nothing after its name, for one that can't run without. */
  needs?: string;
  run: (ask: {
    image: string;
    /** The one of its `options` that was picked. */
    option?: string;
    words: string;
    attached: string[];
    /** For a skill that is an edit of the chat's own: what the picture is, and the turn it came from. */
    edit: { look?: ChatLook | null; parentGenerationId: string | null };
    /** The same for every tool: what is picked in the chat, the chat this joins, the message as typed, the queue's thumbnail. */
    turn: { model: string; quality: string; conversationId: string | null; chatMessage: string; preview: string | null };
  }) => ReturnType<typeof cleanImage>;
};

/** Product Background's choices, by the names its server reads (prompts/productBackground.js backgroundFromWords). */
const BACKGROUNDS = [
  { name: "transparent", hint: "Cut out, nothing behind it" },
  { name: "white", hint: "Plain white" },
  { name: "marble", hint: "White Carrara, soft daylight" },
  { name: "velvet", hint: "Deep jewel-tone velvet" },
  { name: "silk", hint: "Draped champagne satin" },
  { name: "podium", hint: "Minimal display plinth" },
  { name: "wood", hint: "Warm walnut, window light" },
  { name: "slate", hint: "Dark stone, editorial" },
  { name: "mirror", hint: "Black glass reflection" },
  { name: "botanical", hint: "Leaves and linen" },
  { name: "bridal", hint: "Ivory petals and lace" },
  { name: "festive", hint: "Golden bokeh, marigolds" },
  { name: "beach", hint: "Sand, sun and sea" },
  { name: "studio", hint: "Seamless soft gradient" },
];

export const CHAT_SKILLS: readonly ChatSkill[] = [
  {
    name: "clean",
    hint: "Clean the photo",
    permission: "tool.cleaning.run",
    run: ({ image, words, turn }) => cleanImage({ ...turn, image, variant: "studio", removeMarkings: true, extraNotes: words }),
  },
  {
    name: "shank",
    hint: "Retouch the ring band",
    permission: "tool.cleaning.run",
    run: ({ image, words, turn }) => cleanImage({ ...turn, image, variant: "shank", removeMarkings: true, extraNotes: words }),
  },
  {
    name: "sketch",
    hint: "Pencil, ink, charcoal or gouache",
    permission: "tool.image_to_sketch.run",
    options: SKETCH_STYLES.map(({ id, hint }) => ({ name: id, hint })),
    run: ({ image, option, words, turn }) =>
      imageToSketch({
        ...turn,
        image,
        style: option ?? SKETCH_STYLES.find(({ id }) => new RegExp(`\\b${id}\\b`, "i").test(words))?.id ?? "pencil",
        notes: words,
        count: 1,
      }),
  },
  {
    name: "view",
    hint: "Every side of the design, or one",
    permission: "tool.chat_to_edit.run",
    // What each one shows is in the backend's prompts/intent.js VIEWS.
    options: [
      { name: "all", hint: "Four views on one sheet" },
      { name: "front", hint: "Straight on, a ring stands up" },
      { name: "side", hint: "Turned 90°, to see its depth" },
      { name: "top", hint: "From above, the stone facing you" },
      { name: "bottom", hint: "From underneath" },
      { name: "back", hint: "From behind" },
      { name: "perspective", hint: "At an angle, three sides at once" },
    ],
    anyChoice: true,
    run: ({ image, option, words, edit, turn }) =>
      chatEdit({ ...turn, ...edit, image, instruction: turn.chatMessage, view: { side: option, words } }),
  },
  {
    name: "render",
    hint: "Make a sketch or CAD look real",
    permission: "tool.sketch_to_image.run",
    options: [
      { name: "sketch", hint: "Hand drawing, made into one photo" },
      { name: "cad", hint: "Technical sheet, every view kept" },
    ],
    // More views of the same piece: six in all, as on the tool's own page.
    maxAttached: 5,
    run: ({ image, option, words, attached, turn }) =>
      sketchToImage({
        ...turn,
        images: [image, ...attached],
        drawingType: /\bcad\b/i.test(option ?? words) ? "cad" : "sketch",
        description: words,
        count: 1,
      }),
  },
  {
    name: "background",
    hint: "Pick one, or type your own scene",
    permission: "tool.product_background.run",
    options: BACKGROUNDS,
    maxAttached: 1,
    needs: "Say what goes behind the piece, like /background-marble, or attach a photo of it.",
    run: ({ image, option = "", words, attached, turn }) =>
      productBackground({
        ...turn,
        image,
        background: { kind: "words", text: `${option} ${words}`.trim() },
        backdropImage: attached[0],
      }),
  },
];

/** One line of the list above the message box: a skill, or an option of the one just named. */
export type SkillRow = {
  label: string;
  hint: string;
  /** The message once this line is picked. */
  text: string;
  /** Picking it lists its own options next. */
  more: boolean;
};

/**
 * The lines that fit what is typed so far: skills while one is being named,
 * then that skill's options. A picture attached for one that `needs` words
 * takes their place, so none are listed: the scene behind a /background.
 */
export function skillRows(message: string, skills: readonly ChatSkill[], hasPicture: boolean): SkillRow[] {
  const [, name, choice] = /^\/([^\s-]*)(?:[\s-]+([\s\S]*))?$/.exec(message.trimStart().toLowerCase()) ?? [];
  if (name === undefined) return [];
  const optionsOf = (skill?: ChatSkill) => (hasPicture && skill?.needs ? [] : (skill?.options ?? []));
  if (choice === undefined) {
    return skills
      .filter((skill) => skill.name.startsWith(name))
      .map((skill) => {
        const more = optionsOf(skill).length > 0;
        return { label: `/${skill.name}`, hint: skill.hint, text: `/${skill.name}${more ? "-" : " "}`, more };
      });
  }
  return optionsOf(skills.find((skill) => skill.name === name))
    .filter((option) => option.name.startsWith(choice))
    .map((option) => ({ label: `/${name}-${option.name}`, hint: option.hint, text: `/${name}-${option.name} `, more: false }));
}

/** The name a message opens with, "/render-sketch", if it is a skill's or can still become one. The chat shows it in blue. */
export function skillName(message: string, skills: readonly ChatSkill[] = CHAT_SKILLS): string {
  const [typed = ""] = /^\/\S*/.exec(message) ?? [];
  const names = skills.flatMap((skill) => [skill.name, ...(skill.options ?? []).map((option) => `${skill.name}-${option.name}`)]);
  const listed = names.some((name) => `/${name}`.startsWith(typed.toLowerCase()));
  // One that takes the person's own words runs on a choice that isn't listed too: "/view-inside".
  const own = skills.some((skill) => (skill.needs || skill.anyChoice) && typed.toLowerCase().startsWith(`/${skill.name}-`));
  return listed || own ? typed : "";
}

/**
 * Reads a message as a skill: the one it names, the option picked and the words
 * after them, or `problem`, in words for the person, when it can't be run as it
 * stands. Null for an ordinary message.
 */
export function readSkill(
  message: string,
  skills: readonly ChatSkill[],
  { attached, marked }: { attached: number; marked: boolean }
): { skill: ChatSkill; option?: string; words: string } | { problem: string } | null {
  const [, name, dash, rest] = /^\/([^\s-]*)(-?)\s*([\s\S]*)$/.exec(message.trim()) ?? [];
  if (name === undefined) return null;

  const skill = skills.find((entry) => entry.name === name.toLowerCase());
  if (!skill || (dash && !skill.options)) {
    return { problem: `There is no ${message.trim().split(/\s/)[0]} skill. Type / to see the ones you can use.` };
  }
  // The option comes off the words: /render sends those as notes that overrule its prompt, and "sketch" there could ask for a drawing back.
  const [picked = "", first = ""] = /^([a-z]+)\b[\s,:]*/i.exec(rest) ?? [];
  const option = skill.options?.find((entry) => entry.name === first.toLowerCase())?.name;
  // One that `needs` words takes any; for the others a wrong choice is caught before it costs anything.
  if (dash && !option && !skill.needs && !(skill.anyChoice && rest)) {
    return { problem: `Pick one after /${skill.name}-, like /${skill.name}-${skill.options?.[0].name}.` };
  }
  if (marked) {
    return { problem: `/${skill.name} can’t follow marks drawn on the photo. Remove the marked copy, or describe the change in words.` };
  }
  const { maxAttached = 0 } = skill;
  if (attached > maxAttached) {
    return {
      problem: maxAttached
        ? `/${skill.name} can use ${maxAttached} attached picture${maxAttached > 1 ? "s" : ""} at most. Remove the others first.`
        : `/${skill.name} works on the photo in view only. Remove the attached picture first.`,
    };
  }
  if (skill.needs && !rest && !attached) return { problem: skill.needs };
  return { skill, option, words: option ? rest.slice(picked.length) : rest };
}
