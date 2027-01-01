/**
 * Bench: Chat to Edit turns on real photos, with the exact prompts and images
 * the job sends (jobs/chatToEdit.js buildTurn) — the studio finish included —
 * across one or more models, so a change to the prompt can be judged side by
 * side. Calls OpenRouter directly with the first tenant key it finds, like
 * benchCleaning.js; nothing is written to the database. Each result is saved
 * the way the app saves it: background made exactly white, colour pulled back
 * to the base only where the job would.
 *
 *   node src/scripts/benchChatToEdit.js <outDir> <models> "<photo>=<instruction>" ...
 *
 * `models` is a comma list of OpenRouter ids, e.g.
 * google/gemini-3-pro-image,google/gemini-nano-banana-2.1. Env: QUALITY
 * (default 2K).
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { openrouterKey, readPhoto } = require("./benchShared");
const openrouter = require("../providers/openrouter");
const { buildTurn } = require("../jobs/chatToEdit");
const { matchColour } = require("../services/colorMatch");
const { purifyWhiteBackground } = require("../storage/whiteBackground");

async function main() {
  const [outDir, modelList, ...cases] = process.argv.slice(2);
  if (!outDir || !modelList || !cases.length) throw new Error('usage: benchChatToEdit.js <outDir> <models> "<photo>=<instruction>" ...');
  const models = modelList.split(",");
  fs.mkdirSync(outDir, { recursive: true });

  const apiKey = await openrouterKey();

  const jobs = models.flatMap((modelId) =>
    cases.map((spec, index) => {
      const at = spec.indexOf("=");
      return { modelId, index, file: spec.slice(0, at), instruction: spec.slice(at + 1) };
    })
  );

  await Promise.all(
    jobs.map(async ({ modelId, index, file, instruction }) => {
      const base = readPhoto(file);
      const { prompts, images, colourAnchors } = buildTurn({ instruction, base });
      const name = `${index + 1}__${modelId.replace(/[/.]/g, "_")}`;
      const started = Date.now();
      try {
        const raw = await openrouter.generateImage({
          apiKey,
          modelId,
          prompt: prompts[0],
          images,
          quality: openrouter.qualityFor(modelId, process.env.QUALITY || "2K"),
        });
        const matched = await matchColour(raw, colourAnchors, instruction);
        const buffer = Buffer.from(matched.base64, "base64");
        const white = await purifyWhiteBackground(buffer, matched.mimeType).catch(() => null);
        fs.writeFileSync(path.join(outDir, `${name}.jpg`), white ? white.buffer : buffer);
        console.log("ok  ", name, `${Date.now() - started} ms`, `"${instruction}"`);
      } catch (err) {
        console.log("FAIL", name, String(err?.error?.message || err.message).slice(0, 300));
      }
    })
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
