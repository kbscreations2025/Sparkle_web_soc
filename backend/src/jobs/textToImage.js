const { registerJobHandler } = require("./registry");
const { runGenerationJob, designVariationShots } = require("./generationRunner");
const { buildTextToImagePrompt, buildTextToImageRefinePrompt } = require("../prompts");
const { buildTextToImageVariationPrompt } = require("../prompts/textToImage");
const { briefNote } = require("../prompts/brief");

const TEXT_TO_IMAGE_JOB = "textToImage.generate";

/**
 * Text to Image: a written brief rendered as a photograph, optionally from a
 * reference photo. With one, it travels in `sourceImages` and the shared
 * runner sends it alongside the prompt; without, the prompt goes alone.
 */
registerJobHandler(TEXT_TO_IMAGE_JOB, (context) =>
  runGenerationJob({
    ...context,
    tool: "text_to_image",
    buildPrompt: ({ data, count }) =>
      buildTextToImagePrompt({
        description: data.prompt,
        style: data.style,
        aspect: data.aspect,
        count,
        hasReference: data.sourceImages?.length ?? 0,
      }),
    // "Design variations" on a reference photo: each image a different design
    // option grown out of it, rather than the same piece repeated.
    ...designVariationShots(context.data, buildTextToImageVariationPrompt),
    closeWith: ({ prompt }) => briefNote(prompt),
    buildRefinePrompt: buildTextToImageRefinePrompt,
  })
);

module.exports = { TEXT_TO_IMAGE_JOB };
