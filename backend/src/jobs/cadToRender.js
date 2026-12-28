const { registerJobHandler } = require("./registry");
const { runGenerationJob } = require("./generationRunner");
const { loadJobActor } = require("./actor");
const { CAD_CATEGORIES, buildCadViewPrompt, buildCadRefinePrompt, correctionNote } = require("../prompts/cadToRender");
const { readerFor, enlargeSheet, checkPhoto } = require("../services/cadDetails");
const Generation = require("../models/generation");

const CAD_TO_RENDER_JOB = "cadToRender.generate";

/**
 * Checks a finished photo against the jeweller's list and makes it once more
 * if it is wrong, keeping whichever has fewer mistakes. What is still wrong
 * goes on the shot, for the chat to say. A check that fails lets the photo
 * through: it is never lost over this.
 *
 * shortcut: the second try is paid for by the organization's AI key and not
 * charged in coins; price it in if redos turn out to be common.
 */
async function finishExactly({ output, shot, regenerate, details, notes, call }) {
  const mistakes = async (photo) => {
    try {
      return (await checkPhoto({ photo, details, camera: shot.camera, notes, call })).wrong;
    } catch (err) {
      console.warn("[cadToRender] could not check a photo:", err.message);
      return null;
    }
  };

  const wrong = await mistakes(output);
  if (!wrong?.length) return output;
  shot.wrong = wrong;
  console.log(`[cadToRender] ${shot.viewId} made again: ${wrong.join("; ")}`);
  try {
    const second = await regenerate(correctionNote(wrong));
    const still = await mistakes(second);
    if (!still || still.length >= wrong.length) return output;
    shot.wrong = still;
    return second;
  } catch (err) {
    console.warn("[cadToRender] the second try failed, keeping the first:", err.message);
    return output;
  }
}

/** Corel / CAD to Render: one photograph per view picked, each made from the whole sheet. */
registerJobHandler(CAD_TO_RENDER_JOB, async (context) => {
  const { job, data } = context;
  if (data.isRefinement) return runGenerationJob({ ...context, tool: "cad_to_render", buildRefinePrompt: buildCadRefinePrompt });

  const { details = "", category } = data;
  const { tenant } = await loadJobActor(job);
  const call = readerFor(tenant);
  // Enlarged for the model only: History keeps the sheet as it was uploaded.
  const images = await Promise.all(data.sourceImages.map(enlargeSheet));

  return runGenerationJob({
    ...context,
    tool: "cad_to_render",
    params: { category, views: data.views, details },
    buildShots: () =>
      data.views.map((viewId) => ({
        viewId,
        camera: CAD_CATEGORIES[category].views.find((view) => view.id === viewId).camera,
        images,
        prompt: buildCadViewPrompt({ category, viewId, sheetCount: images.length, notes: data.notes, details }),
      })),
    finishImage: details ? (result) => finishExactly({ ...result, details, notes: data.notes, call }) : undefined,
    // A failed view drops out of the results, so the chat names only the ones that came back, in order.
    persist: async ({ saved, delivered }) => {
      const outputViews = delivered.map((shot) => shot.viewId);
      await Generation.updateOne({ _id: saved.generationId }, { $set: { "request.params.outputViews": outputViews } });
      const labelOf = (id) => CAD_CATEGORIES[category].views.find((view) => view.id === id).label;
      const doubts = delivered.filter((shot) => shot.wrong?.length).map((shot) => `${labelOf(shot.viewId)}: ${shot.wrong.join("; ")}`);
      return {
        intentLabel: [outputViews.map(labelOf).join(" · "), doubts.length && `Please check. ${doubts.join(". ")}`].filter(Boolean).join(". "),
      };
    },
  });
});

module.exports = { CAD_TO_RENDER_JOB, finishExactly };
